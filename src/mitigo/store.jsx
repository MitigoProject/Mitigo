import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { api, uploadAttachment, STORAGE_FULL_ADVICE } from "./api.js";
import { PERMS, PERM_LABELS, ROLE_PERMS, BUILTIN_ROLES, ROLE_DESCS } from "./roles.js";
import { addBusinessDays, businessDaysBetween } from "./tracker-data.js";
import {
  getGuestSession,
  createGuestSession,
  resumeGuestSession,
  clearGuestSession,
  eraseGuestData,
  listGuestAccounts,
  normalizeGuestId,
} from "./guest.js";
import { DEFAULT_ACCESS } from "./access.js";
import {
  applyAppearance,
  readStoredAppearance,
  storeAppearance,
  normalizeAppearance,
  DEFAULT_APPEARANCE,
} from "./appearance.js";

const C = createContext(null);
const lsGet = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};
export const useApp = () => useContext(C);

export { PERMS, PERM_LABELS, ROLE_PERMS, BUILTIN_ROLES, ROLE_DESCS };
export const FLOW = [
  "Draft",
  "Reported",
  "Triaged",
  "Assigned",
  "In Progress",
  "Fixed",
  "Revalidation Requested",
  "Closure Requested",
  "Closed",
];
export const SEVS = ["Critical", "High", "Medium", "Low", "Info"];
const CLOSED_SET = ["Closed", "Risk Accepted", "Duplicate", "False Positive"];

const defaultRules = {
  sla: { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 0 },
  required: [],
  scheme: "CVSS 4.0",
  whoCanReport: "Pentesters",
  autoAssign: "Asset owner",
  retestMandatory: true,
  commitRequired: true,
  evidenceRequired: true,
  escalateOverdue: true,
  notifyStatus: true,
  approveBy: "Project Manager",
  revalWho: "Any member",
  revalCooldownDays: 2,
  slaWarn: true,
  slaWarnDays: 2,
  maxFileSizeMb: 25,
  maxFilesPerReport: 10,
  storageQuotaMb: 0,
  allowApiKeys: true,
  allowWebhooks: true,
  retentionDays: 0,
  businessDaysSla: false,
  requireAssigneeBeforeFix: false,
  preventSelfApprove: false,
  allowDrafts: true,
  notifyOnComment: true,
  severityFromCvss: false,
  staleFixedWarnDays: 0,
  customFields: [],
  templates: [],
  admin: { archived: false, code: "", timezone: "", defaultAssigneeId: "" },
  access: { ...DEFAULT_ACCESS },
};

const applyPrefsEffects = (prefs) => {
  if (typeof document === "undefined") return;
  document.body.dataset.density = prefs?.density === "compact" ? "compact" : "";
  try {
    if (prefs?.dateFormat) localStorage.setItem("mitigo-date-format", prefs.dateFormat);
  } catch {}
  if (prefs?.appearance) applyAppearance(prefs.appearance);
};

// Apply the appearance saved on this device before the account loads, so the
// page does not flash the default accent / font on every navigation.
export const applyStoredAppearance = () => {
  const stored = readStoredAppearance();
  if (stored) applyAppearance(stored);
  return stored;
};
export const fmtAgo = (iso) => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 6e4),
    hrs = Math.round(mins / 60),
    days = Math.round(hrs / 24);
  if (mins < 1) return "just now";
  if (mins < 60) return mins + " min";
  if (hrs < 24) return hrs + " hour" + (hrs > 1 ? "s" : "");
  if (days < 30) return days + " day" + (days > 1 ? "s" : "");
  return Math.round(days / 30) + " month" + (days >= 60 ? "s" : "") + " ago";
};
export const fmtDate = (iso) => {
  if (!iso) return "-";
  const d = new Date(iso);
  let fmt = "";
  try {
    fmt = localStorage.getItem("mitigo-date-format") || "";
  } catch {}
  if (fmt === "iso") return d.toISOString().slice(0, 10);
  if (fmt === "us")
    return d.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
export const slaDaysLeft = (r, rules, nowMs = Date.now()) => {
  const sla = (rules && rules.sla && rules.sla[r.severity]) || 30;
  const created = new Date(r.createdAt || r.created_at).getTime();
  if (rules?.businessDaysSla) {
    const due = addBusinessDays(created, sla);
    const left = businessDaysBetween(nowMs, due);
    return { sla, left, overdue: left < 0 && !CLOSED_SET.includes(r.status) };
  }
  const due = new Date(created + sla * 864e5);
  const left = Math.ceil((due.getTime() - nowMs) / 864e5);
  return { sla, left, overdue: left < 0 && !CLOSED_SET.includes(r.status) };
};

export default function StoreProvider({ children }) {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const route = useMemo(() => {
    const [page, param] = pathname.replace(/^\/+/, "").split("/");
    return { page: page || "landing", param: param ? decodeURIComponent(param) : "" };
  }, [pathname]);
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [backupConnections, setBackupConnections] = useState([]);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState("");
  const [period, setPeriod] = useState("Month");
  const [theme, setThemeState] = useState("Dark");
  const [themeResolved, setThemeResolved] = useState("dark");
  // Which guest workspace id is active. Guest workspaces live in this browser
  // under their own storage key, so two accounts can be exercised in one tab.
  const [guestId, setGuestId] = useState(() => {
    try {
      return getGuestSession()?.guestId || "";
    } catch {
      return "";
    }
  });
  const [systemDark, setSystemDark] = useState(true);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const userIdRef = useRef(null);
  const searchRef = useRef("");

  const refreshConnections = () =>
    api
      .get("/api/me/connections")
      .then((r) => {
        if (userIdRef.current) setBackupConnections(r.connections || []);
      })
      .catch(() => {});
  const refetch = async () => {
    const st = await api.get("/api/state");
    if (userIdRef.current) setData(st);
    refreshConnections();
    return st;
  };
  const clear = () => {
    userIdRef.current = null;
    setUser(null);
    setData(null);
    setBackupConnections([]);
  };
  const boot = async () => {
    setBootError("");
    try {
      let authSession = null;
      try {
        authSession =
          (
            await Promise.race([
              supabase.auth.getSession(),
              new Promise((res) => setTimeout(() => res(null), 3000)),
            ])
          )?.data?.session || null;
      } catch {}
      const s = { session: authSession };
      const guest = getGuestSession();
      if (!s.session && !guest) {
        clear();
        setReady(true);
        return;
      }
      if (s.session) clearGuestSession();
      userIdRef.current = s.session ? s.session.user.id : guest.guestId;
      setGuestId(s.session ? "" : guest.guestId);
      const me = await api.get("/api/me");
      const st = await api.get("/api/state");
      setData(st);
      setUser(me.user);
      applyPrefsEffects(me.user.prefs);
      if (me.user.prefs?.appearance) {
        storeAppearance(me.user.prefs.appearance);
        // Mirror the account look into this browser's preference cookie so the
        // next page load paints in the right colours before the account loads.
        try {
          document.cookie = `mitigo_appearance=${encodeURIComponent(JSON.stringify(me.user.prefs.appearance))}; Max-Age=31536000; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
        } catch {}
      }
      refreshConnections();
      if (me.user.theme && !lsGet("mitigo-theme")) {
        setThemeState(me.user.theme);
        lsSet("mitigo-theme", me.user.theme);
      }
    } catch (e) {
      clear();
      setGuestId(getGuestSession()?.guestId || "");
      setBootError(e.message || "Could not load your account");
    }
    setReady(true);
  };

  useEffect(() => {
    setPeriod(lsGet("mitigo-period") || "Month");
    setThemeState(lsGet("mitigo-theme") || "Dark");
    applyStoredAppearance();
    boot();
    let mq = null;
    const onScheme = (e) => setSystemDark(e.matches);
    try {
      mq = window.matchMedia("(prefers-color-scheme: dark)");
      setSystemDark(mq.matches);
      if (mq.addEventListener) mq.addEventListener("change", onScheme);
    } catch {}
    let sub = { subscription: { unsubscribe() {} } };
    try {
      sub = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
          clear();
          return;
        }

        if (event === "SIGNED_IN" && session && session.user.id !== userIdRef.current) {
          userIdRef.current = session.user.id;
          setReady(false);
          setTimeout(boot, 0);
        }
      }).data;
    } catch {}
    return () => {
      try {
        sub.subscription.unsubscribe();
      } catch {}
      try {
        if (mq && mq.removeEventListener) mq.removeEventListener("change", onScheme);
      } catch {}
    };
  }, []);

  // Resolve Dark / Light / System to the theme CSS reads.
  useEffect(() => {
    setThemeResolved(
      theme === "Light" ? "light" : theme === "System" ? (systemDark ? "dark" : "light") : "dark",
    );
  }, [theme, systemDark]);

  useEffect(() => {
    if (!user?.id) return;
    let debounce;
    const refresh = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => refetch().catch(() => {}), 250);
    };
    const tick = () => {
      if (document.visibilityState === "visible") refresh();
    };
    let joined = false;
    const channel = supabase
      .channel(`user:${user.id}`, { config: { private: true } })
      .on("broadcast", { event: "refresh" }, refresh)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (joined) refresh();
        joined = true;
      });
    const timer = setInterval(tick, 60000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(debounce);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const changePeriod = (p) => {
    setPeriod(p);
    lsSet("mitigo-period", p);
  };

  const nav = (to) => {
    router.navigate({ to: to === "landing" ? "/" : "/" + to });
  };
  // A toast used to vanish after 3 seconds, which is shorter than it takes to
  // read a refusal that explains a limit and the way forward. The timer now
  // follows the length of the message: a short confirmation still fades
  // quickly, an error stays until it has been read.
  const say = (msg, err = false) => {
    clearTimeout(toastTimer.current);
    const text = String(msg ?? "");
    setToast({ msg: text, err });
    const ms = Math.min(14000, Math.max(err ? 6500 : 3200, text.length * 45));
    toastTimer.current = setTimeout(() => setToast(null), ms);
  };
  const run = async (fn, okMsg) => {
    try {
      const out = await fn(api);
      await refetch();
      if (okMsg) say(okMsg);
      return out;
    } catch (e) {
      say(e.message || "Something went wrong", true);
      return null;
    }
  };

  const users = data?.users || {};
  const userByName = (id) => users[id] || { id, name: "Unknown", email: "" };
  const projectOf = (pid) => data?.projects.find((p) => p.id === pid);
  const memberOf = (pid, userId = user?.id) =>
    data?.members.find((m) => m.projectId === pid && m.userId === userId && m.status === "active");
  const rolePermsFor = (pid, userId = user?.id) => {
    if (!pid || !userId || !data) return [];
    const m = memberOf(pid, userId);
    if (!m) return [];
    let perms =
      m.role === "custom"
        ? (data.roles[pid] || []).find((r) => r.name === m.customRole)?.perms || []
        : ROLE_PERMS[m.role] || [];
    // Mirror the server: the project creator (projects.ownerId) keeps the
    // Owner-only delete right even when their seat is a lower role.
    const proj = (data.projects || []).find((p) => p.id === pid);
    if (!perms.includes("delete_report") && proj && proj.ownerId === userId)
      perms = [...perms, "delete_report"];
    return perms;
  };
  const can = (perm, pid, userId = user?.id) => rolePermsFor(pid, userId).includes(perm);
  const isProjectOwner = (pid, userId = user?.id) => {
    const proj = (data?.projects || []).find((p) => p.id === pid);
    return !!proj && (proj.ownerId === userId || memberOf(pid, userId)?.role === "Owner");
  };
  const reportsIn = (pid) => (data?.reports || []).filter((r) => r.projectId === pid);

  // The row id is unique; a reference (MTG-0001) is only unique inside one
  // project, and two projects default to the same prefix and numbering. A
  // reference that matches more than one visible report is treated as not
  // found rather than opening whichever report happens to sort first - the
  // server refuses ambiguous references with the same rule.
  const reportByRef = (key) => {
    const byId = (data?.reports || []).find((r) => r.id === key);
    if (byId) return byId;
    const byRef = (data?.reports || []).filter((r) => r.refId === key);
    return byRef.length === 1 ? byRef[0] : null;
  };
  const assetsIn = (pid) => (data?.assets || []).filter((a) => a.projectId === pid);
  const rulesFor = (pid) => (data?.rules && data.rules[pid]) || defaultRules;
  const unread = (data?.notifications || []).filter((n) => n.userId === user?.id && !n.read).length;
  const assetName = (aid) => data?.assets.find((x) => x.id === aid)?.name || "-";
  const projectMembers = (pid) =>
    (data?.members || []).filter((m) => m.projectId === pid && m.status === "active");

  const actions = {
    signOut() {
      if (getGuestSession()) {
        clearGuestSession();
        clear();
        setGuestId("");
        nav("login");
        say("Signed out of guest workspace - data kept in this browser under your guest ID");
        return Promise.resolve();
      }
      return supabase.auth.signOut().then(({ error }) => {
        if (error) return say(error.message, true);
        clear();
        nav("login");
      });
    },
    signOutEverywhere() {
      if (getGuestSession()) {
        clearGuestSession();
        clear();
        nav("login");
        say("Guest session ended - data kept in this browser");
        return Promise.resolve();
      }
      return api
        .post("/api/auth/signout-everywhere")
        .then(async () => {
          await supabase.auth.signOut({ scope: "local" });
          clear();
          nav("login");
          say("Signed out everywhere");
        })
        .catch((e) => say(e.message, true));
    },
    guestAccounts() {
      try {
        return listGuestAccounts();
      } catch {
        return [];
      }
    },
    guestSwitch(id) {
      if (user) return Promise.resolve(null);
      const want = normalizeGuestId(id);
      if (!want) {
        say("Pick a guest account first", true);
        return Promise.resolve(null);
      }
      let sess;
      try {
        sess = resumeGuestSession(want);
      } catch (e) {
        say(e.message, true);
        return Promise.resolve(null);
      }
      userIdRef.current = sess.guestId;
      setGuestId(sess.guestId);
      return boot().then(() => {
        say(`Switched to ${sess.guestId}`);
        return sess.guestId;
      });
    },
    guestSignUp(name) {
      if (user) return Promise.resolve(null);
      let sess;
      try {
        sess = createGuestSession(name);
      } catch (e) {
        say(e.message, true);
        return Promise.resolve(null);
      }
      userIdRef.current = sess.guestId;
      setGuestId(sess.guestId);
      return boot().then(() => {
        say(
          `Guest workspace ready - your guest ID is ${sess.guestId}. Save it to resume in this browser.`,
        );
        return sess.guestId;
      });
    },
    guestResume(id, name) {
      if (user) return Promise.resolve(null);
      let sess;
      try {
        sess = resumeGuestSession(id, name);
      } catch (e) {
        say(e.message, true);
        return Promise.resolve(null);
      }
      userIdRef.current = sess.guestId;
      setGuestId(sess.guestId);
      return boot().then(() => {
        say(
          sess.resumed
            ? `Guest workspace resumed (${sess.guestId})`
            : `Guest workspace created (${sess.guestId}) - it lives in this browser only`,
        );
        return sess.guestId;
      });
    },
    eraseGuestData() {
      eraseGuestData();
      clear();
      setGuestId("");
      nav("login");
      say("Guest data erased from this browser");
    },
    completeOnboarding(profile, { to = "dashboard" } = {}) {
      return run((a) => a.patch("/api/me", { ...profile, onboarded: true }), "Profile saved").then(
        (out) => {
          if (out?.user) {
            setUser(out.user);
            nav(to);
          }
        },
      );
    },
    updateProfile(patch) {
      return run((a) => a.patch("/api/me", patch), "Profile saved").then((out) => {
        if (out?.user) {
          setUser(out.user);
          applyPrefsEffects(out.user.prefs);
        }
      });
    },
    setTheme(theme) {
      setThemeState(theme);
      lsSet("mitigo-theme", theme);
      api.patch("/api/me", { theme }).catch(() => {});
    },
    setPrefs(patch) {
      return run(
        (a) => a.patch("/api/me", { prefs: { ...user.prefs, ...patch } }),
        "Preferences saved",
      ).then((out) => {
        if (out?.user) {
          setUser(out.user);
          applyPrefsEffects(out.user.prefs);
        }
      });
    },
    // Appearance is applied immediately on this device, then saved to the
    // profile so it follows the account to other browsers.
    setAppearance(patch) {
      const next = normalizeAppearance({
        ...(user.prefs?.appearance || DEFAULT_APPEARANCE),
        ...patch,
      });
      applyAppearance(next);
      storeAppearance(next);
      return this.setPrefs({ appearance: next });
    },
    resetAppearance() {
      return this.setAppearance({ ...DEFAULT_APPEARANCE });
    },

    createProject({ name, description, orgId }) {
      return run(
        (a) => a.post("/api/projects", { name, description, orgId: orgId || "" }),
        "Project created - you are its Project Manager",
      ).then((out) => {
        if (out?.id) nav("overview/" + out.id);
      });
    },
    openProject(pid) {
      nav("overview/" + pid);
    },

    inviteMember(pid, email, role) {
      return run(
        (a) => a.post(`/api/projects/${pid}/invite`, { email, role }),
        "Invite created - copy the link or the invitee can sign in with that email",
      );
    },
    createJoinLink(pid, role) {
      return run(
        (a) => a.post(`/api/projects/${pid}/invite`, { role, openLink: true }),
        "Join link created - anyone signed in can use it",
      );
    },
    inviteLinkFor(token) {
      return `${location.origin}/invite/${token}`;
    },
    copyInviteLink(pid, email) {
      // The email box is cleared after "Create invite", so the Live row is the
      // reliable place to find the token; only fall back to the email match
      // when there is exactly one pending invite.
      const mine = (data?.invites || []).filter(
        (i) => i.projectId === pid && i.status === "pending",
      );
      const want = String(email || "")
        .trim()
        .toLowerCase();
      const byEmail = want ? mine.find((i) => String(i.email || "").toLowerCase() === want) : null;
      const inv = byEmail || (mine.length === 1 ? mine[0] : null);
      if (!inv || !inv.token) {
        say("No pending invite to copy - create one first, or use the Copy button on its row");
        return null;
      }
      const link = `${location.origin}/invite/${inv.token}`;
      navigator.clipboard?.writeText(link).then(
        () => say("Invite link copied"),
        () => say("Copy failed", true),
      );
      return link;
    },
    acceptInvite(token) {
      return run(
        (a) => a.post("/api/invites/accept", { token }),
        "Invite accepted - welcome aboard",
      ).then((out) => {
        if (out?.projectId) nav("overview/" + out.projectId);
      });
    },
    requestJoin(pid) {
      return run(
        (a) => a.post(`/api/projects/${pid}/join`, {}),
        "Join request sent - a project manager will approve it",
      ).then((out) => {
        if (out?.status === "member") say("You are now a member");
        return out;
      });
    },
    approveJoinRequest(id) {
      return run((a) => a.post(`/api/invites/${id}/approve`, {}), "Join request approved");
    },
    rejectJoinRequest(id) {
      return run((a) => a.post(`/api/invites/${id}/reject`, {}), "Join request rejected");
    },
    declineInvite(id) {
      return run((a) => a.post(`/api/invites/${id}/decline`), "Invite declined").then(() =>
        nav("landing"),
      );
    },
    changeRole(pid, memberId, role, customRole) {
      return run((a) => a.patch(`/api/members/${memberId}`, { role, customRole }), "Role updated");
    },
    removeMember(pid, memberId) {
      return run((a) => a.del(`/api/members/${memberId}`), "Member removed - past activity kept");
    },
    createCustomRole(pid, { name, perms }) {
      return run((a) => a.post(`/api/projects/${pid}/roles`, { name, perms }), "Custom role saved");
    },
    updateCustomRole(pid, id, patch) {
      return run((a) => a.patch(`/api/projects/${pid}/roles/${id}`, patch), "Role updated");
    },
    deleteCustomRole(pid, id) {
      return run((a) => a.del(`/api/projects/${pid}/roles/${id}`), "Custom role deleted");
    },
    revokeInvite(id) {
      return run((a) => a.del(`/api/invites/${id}`), "Invite revoked - the link no longer works");
    },
    setMemberStatus(memberId, status) {
      return run(
        (a) => a.patch(`/api/members/${memberId}`, { status }),
        status === "suspended"
          ? "Member suspended - access paused until reactivated"
          : "Member reactivated",
      );
    },
    updateProject(pid, patch) {
      return run((a) => a.patch(`/api/projects/${pid}`, patch), "Project saved");
    },
    transferOwnership(pid, userId) {
      return run(
        (a) => a.post(`/api/projects/${pid}/transfer`, { userId }),
        "Ownership transferred - you are now Project Manager",
      );
    },
    deleteReport(r) {
      return run(
        (a) => a.del(`/api/reports/${r.id}`),
        "Report moved to trash - restore it any time",
      );
    },
    restoreReport(r) {
      return run((a) => a.post(`/api/reports/${r.id}/restore`, {}), "Report restored from trash");
    },

    saveAsset(pid, asset) {
      const payload = {
        parentId: asset.parentId || null,
        name: asset.name,
        type: asset.type,
        url: asset.url,
        env: asset.env,
        ownerId: asset.ownerId || asset.owner || "",
        criticality: asset.criticality,
        stack: asset.stack,
        scope: asset.scope,
        creds: asset.creds,
      };
      return run(
        (a) =>
          asset.id
            ? a.patch(`/api/assets/${asset.id}`, payload)
            : a.post(`/api/projects/${pid}/assets`, payload),
        "Asset saved",
      );
    },
    deleteAsset(pid, assetId) {
      return run((a) => a.del(`/api/assets/${assetId}`), "Folder and children deleted");
    },

    createReport(pid, data_, asDraft) {
      return run(
        async (a) => {
          const out = await a.post(`/api/projects/${pid}/reports`, { ...data_, draft: asDraft });
          let refused = 0;
          for (const f of data_.pendingFiles || []) {
            try {
              const sent = await uploadAttachment(out.id, f.file || f);
              // null means the deployment is out of space: the file is not
              // sent, and the reporter is told to share a link instead.
              if (sent === null) refused += 1;
            } catch (e) {
              say("File failed: " + e.message, true);
            }
          }
          if (refused) say(STORAGE_FULL_ADVICE, true);
          return out;
        },
        asDraft ? "Draft saved" : "Report submitted",
      ).then((out) => {
        if (out?.id) nav("report/" + out.id);
      });
    },
    updateReport(r, patch) {
      return run(async (a) => {
        const out = await a.patch(`/api/reports/${r.id}`, patch);
        let refused = 0;
        for (const f of patch.pendingFiles || []) {
          try {
            const sent = await uploadAttachment(r.id, f.file || f);
            if (sent === null) refused += 1;
          } catch (e) {
            say("File failed: " + e.message, true);
          }
        }
        if (refused) say(STORAGE_FULL_ADVICE, true);
        return out;
      }, "Report saved");
    },
    addComment(r, text, opts = {}) {
      return run(
        (a) =>
          a.post(`/api/reports/${r.id}/comments`, {
            text,
            kind: opts.kind || "comment",
            parentId: opts.parentId || "",
          }),
        "Message sent",
      );
    },
    uploadFile(r, file) {
      return run(async () => {
        const sent = await uploadAttachment(r.id, file);
        if (sent === null) throw new Error(STORAGE_FULL_ADVICE);
        return sent;
      }, "File uploaded");
    },
    deleteFile(r, fileId) {
      return run((a) => a.del(`/api/files/${fileId}`), "File deleted");
    },
    markFixed(r, { commit, notes }) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/fix`, { commit, notes }),
        "Marked fixed - awaiting retest",
      );
    },
    applyClosure(r) {
      return run((a) => a.post(`/api/reports/${r.id}/closure`), "Closure requested");
    },
    requestRevalidation(r, payload) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/revalidation`, payload),
        "Revalidation requested - added to the retest queue",
      );
    },
    revalResult(r, passed, evidence) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/reval-result`, { passed, evidence }),
        passed ? "Revalidation passed - ready for closure" : "Finding reopened with notes",
      );
    },
    approveClosure(r) {
      return run((a) => a.post(`/api/reports/${r.id}/approve`), "Finding closed");
    },
    rejectClosure(r, reason) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/reject`, { reason }),
        "Closure rejected - moved back to In Progress",
      );
    },
    sideAction(r, action, reason) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/side`, { action, reason }),
        "Status set to " + action,
      );
    },
    assign(r, userId) {
      return run((a) => a.post(`/api/reports/${r.id}/assign`, { userId }), "Assignee updated");
    },
    setSeverity(r, severity) {
      return run((a) => a.post(`/api/reports/${r.id}/severity`, { severity }), "Severity updated");
    },
    saveRules(pid, rules) {
      return run(
        (a) => a.patch(`/api/projects/${pid}/rules`, rules),
        "Settings saved - the server enforces them",
      );
    },

    async exportAuditLog(pid, format = "csv") {
      try {
        const { audit } = await api.get(
          pid ? `/api/projects/${pid}/audit` : "/api/audit?limit=10000",
        );
        const rows = (audit || []).map((a) => ({
          at: a.at,
          by: users[a.who]?.name || a.who,
          project: a.projectId
            ? data?.projects.find((p) => p.id === a.projectId)?.name || a.projectId
            : "",
          action: a.action,
          item: a.item,
        }));
        let content, type;
        if (format === "json") {
          content = JSON.stringify(rows, null, 2);
          type = "application/json";
        } else {
          // Spreadsheet formula injection: a finding title or audit item that
          // starts with = + - @ (or a tab/CR) is opened as a formula by Excel
          // and Sheets. Prefix it with an apostrophe so it is exported as text,
          // matching the CSV writers in export.js / compliance.js / Dash.jsx.
          const cell = (v) => {
            const s = String(v ?? "");
            return `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replaceAll('"', '""')}"`;
          };
          content =
            "\uFEFF" +
            [
              ["At", "By", "Project", "Action", "Item"].join(","),
              ...rows.map((r) => [r.at, r.by, r.project, r.action, r.item].map(cell).join(",")),
            ].join("\r\n");
          type = "text/csv;charset=utf-8";
        }
        const blob = new Blob([content], { type });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `mitigo-audit-log.${format}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        say(`Audit log downloaded (${rows.length} entries)`);
      } catch (e) {
        say(e.message || "Audit export failed", true);
      }
    },

    markAllRead() {
      return run((a) => a.post("/api/notifications/read-all"), "All notifications read");
    },
    markRead(id) {
      return api
        .post(`/api/notifications/${id}/read`)
        .then(refetch)
        .catch(() => {});
    },

    createApiKey(pid, name, opts = {}) {
      return run(async (a) => {
        const out = await a.post(`/api/projects/${pid}/keys`, {
          name,
          expiresAt: opts.expiresAt || "",
          scopes: opts.scopes || "full",
          allowedIps: opts.allowedIps || "",
        });
        return out.token;
      }).then((tok) => {
        if (tok) say("Key created - copy it now, shown once");
        return tok;
      });
    },
    revokeApiKey(id) {
      return run((a) => a.del(`/api/keys/${id}`), "Key revoked");
    },
    addWebhook(url, pid, events, format, signingSecret) {
      return run(
        (a) =>
          a.post("/api/webhooks", {
            url,
            projectId: pid,
            events,
            format: format || "generic",
            signingSecret: signingSecret || "",
          }),
        "Webhook added",
      );
    },
    reactToComment(r, cid, emoji) {
      return run((a) => a.post(`/api/reports/${r.id}/comments/${cid}/react`, { emoji }), null);
    },
    watchReport(r, watch) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/watch`, { watch }),
        watch
          ? "Watching this report - you will be notified of comments and status changes"
          : "Stopped watching this report",
      );
    },
    removeWebhook(id) {
      return run((a) => a.del(`/api/webhooks/${id}`), "Webhook removed");
    },
    testWebhook(id) {
      return run((a) => a.post(`/api/webhooks/${id}/test`, {}));
    },

    createConnection(conn) {
      return run(
        (a) => a.post("/api/me/connections", conn),
        "Backup destination saved - secret encrypted on the server",
      );
    },
    updateConnection(id, conn) {
      return run((a) => a.patch(`/api/me/connections/${id}`, conn), "Backup destination updated");
    },
    deleteConnection(id) {
      return run((a) => a.del(`/api/me/connections/${id}`), "Backup destination removed");
    },
    testConnection(id) {
      return run((a) => a.post(`/api/me/connections/${id}/test`, {}));
    },
    runBackup(id, projectIds) {
      return run((a) => a.post(`/api/me/connections/${id}/run`, { projectIds: projectIds || [] }));
    },

    editComment(r, cid, text) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/comments/${cid}/edit`, { text }),
        "Comment updated",
      );
    },
    deleteComment(r, cid) {
      return run((a) => a.del(`/api/reports/${r.id}/comments/${cid}`), "Comment deleted");
    },
    addActionItem(r, title, owner) {
      return run(
        (a) => a.post(`/api/reports/${r.id}/actions`, { title, owner: owner || "" }),
        "Action item added",
      );
    },
    watchProject(pid, watch) {
      return run(
        (a) => a.post(`/api/projects/${pid}/watchers`, { watch }),
        watch
          ? "Watching this project - you will be notified about its reports"
          : "Stopped watching this project",
      );
    },
    createShareLink(kind, payload) {
      return run(async (a) => {
        const out =
          kind === "report"
            ? await a.post(`/api/reports/${payload.report.id}/share`, { days: payload.days || 7 })
            : await a.post(`/api/projects/${payload.pid}/share-links`, {
                kind: "project",
                days: payload.days || 7,
              });
        if (out?.url)
          navigator.clipboard
            ?.writeText(
              out.url === "/share/" + out.token ? `${location.origin}${out.url}` : out.url,
            )
            .catch(() => {});
        return out;
      }, "Share link created and copied - it expires automatically");
    },
    revokeShareLink(id) {
      return run((a) => a.del(`/api/share-links/${id}`), "Share link revoked");
    },
    listShareLinks(pid) {
      return api.get(`/api/projects/${pid}/share-links`).catch(() => ({ links: [] }));
    },
    cloneProject(pid, name) {
      return run(
        (a) => a.post(`/api/projects/${pid}/clone`, { name: name || "" }),
        "Project cloned - you are now its Project Manager",
      );
    },
    archiveProject(pid, archived) {
      return run(
        (a) => a.post(`/api/projects/${pid}/archive-toggle`, { archived }),
        archived ? "Project archived" : "Project unarchived",
      );
    },
    deleteProject(pid) {
      return run(
        (a) => a.del(`/api/projects/${pid}`),
        "Project moved to trash - restore it any time from the Projects page",
      );
    },
    restoreProject(pid) {
      return run((a) => a.post(`/api/projects/${pid}/restore`, {}), "Project restored from trash");
    },
    createOrg(name) {
      return run((a) => a.post("/api/orgs", { name }), "Organisation created");
    },
    archiveOrg(id, archived) {
      return run(
        (a) => a.post(`/api/orgs/${id}/archive`, { archived }),
        archived ? "Organisation archived" : "Organisation restored",
      );
    },
    postAnnouncement(text, kind, projectId) {
      return run(
        (a) =>
          a.post("/api/announcements", { text, kind: kind || "info", projectId: projectId || "" }),
        "Announcement posted",
      );
    },
    sendProjectDigest(pid) {
      return run((a) => a.post(`/api/projects/${pid}/digest/send`, {}), "Digest sent");
    },
    testMyDigest() {
      return run((a) => a.post("/api/me/digest/test", {}), "Test digest sent");
    },
    webhookDeliveries(pid, hookId) {
      return api
        .get(`/api/projects/${pid}/webhooks/${hookId}/deliveries`)
        .catch(() => ({ deliveries: [] }));
    },
    reportVersions(pid, ref) {
      return api
        .get(`/api/projects/${pid}/reports/${encodeURIComponent(ref)}/versions`)
        .catch(() => ({ versions: [] }));
    },
    snapshotVersion(r) {
      return run((a) => a.post(`/api/reports/${r.id}/versions`, {}), "Version snapshot saved");
    },
    async downloadCompliance(pid, framework) {
      try {
        const out = await api.get(`/api/projects/${pid}/compliance/${framework}`);
        const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `mitigo-evidence-${framework}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        say(`Evidence pack downloaded (${framework})`);
      } catch (e) {
        say(e.message || "Evidence pack failed", true);
      }
    },
    async myLoginHistory() {
      try {
        const out = await api.get("/api/me/login-history");
        return out.events || [];
      } catch {
        return [];
      }
    },
    async myActivity() {
      try {
        const out = await api.get("/api/me/activity");
        return out.events || [];
      } catch {
        return [];
      }
    },
    async mySecuritySignals() {
      try {
        return await api.get("/api/me/security-signals");
      } catch {
        return null;
      }
    },
    async exportMyData() {
      try {
        const out = await api.post("/api/me/export", {});
        const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "mitigo-my-data.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        say("Your data export downloaded");
      } catch (e) {
        say(e.message || "Export failed", true);
      }
    },
    deleteMyAccount(confirm) {
      return run((a) => a.post("/api/me/delete", { confirm }), "Deletion requested");
    },
    passkeyStatus() {
      return api.get("/api/passkeys").catch(() => ({ enabled: false }));
    },
    openApiSpec() {
      return api.get("/api/openapi.json").catch(() => null);
    },

    lookupCve(id) {
      return api
        .get(`/api/connectors/cve/${encodeURIComponent(String(id || "").trim())}`)
        .catch((e) => {
          say(e.message || "CVE lookup failed", true);
          return null;
        });
    },
    latestCves() {
      return api.get("/api/connectors/latest?n=20").catch((e) => {
        say(e.message || "Latest-CVE feed failed", true);
        return null;
      });
    },
    recentCves({ n = 15, days = 7, q = "" } = {}) {
      const qs = new URLSearchParams({ n: String(n), days: String(days) });
      if (q) qs.set("q", q);
      return api.get("/api/connectors/recent?" + qs.toString()).catch((e) => {
        say(e.message || "Recent-CVE feed failed", true);
        return null;
      });
    },
    rateLimitPolicy() {
      return api.get("/api/rate-limit/policy").catch((e) => {
        say(e.message || "Could not read the rate-limit policy", true);
        return null;
      });
    },
    abuseLimits() {
      return api.get("/api/limits").catch(() => null);
    },
  };

  const value = useMemo(
    () => ({
      user,
      data,
      ready,
      bootError,
      retry: () => {
        setReady(false);
        boot();
      },
      route,
      period,
      theme,
      themeResolved,
      guestId,
      toast,
      nav,
      say,
      setPeriod: changePeriod,
      refetch,
      get searchQ() {
        return searchRef.current;
      },
      set searchQ(v) {
        searchRef.current = v;
      },
      // A trashed project drops out of every list, filter and dashboard
      // metric; the Projects page reads trashedProjects for its Trash view.
      projects: (data?.projects || []).filter((p) => !p.deletedAt),
      trashedProjects: (data?.projects || []).filter((p) => !!p.deletedAt),
      reports: data?.reports || [],
      assets: data?.assets || [],
      members: data?.members || [],
      invites: data?.invites || [],
      joinRequests: data?.joinRequests || [],
      audit: data?.audit || [],
      roles: data?.roles || {},
      notifications: data?.notifications || [],
      watchedIds: data?.watchedIds || [],
      apiKeys: (data?.apiKeys || []).map((k) => ({
        ...k,
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at,
        expiresAt: k.expires_at,
        allowedIps: k.allowed_ips,
      })),
      webhooks: data?.webhooks || [],
      backupConnections,
      organizations: data?.organizations || [],
      announcements: data?.announcements || [],
      watchedProjectIds: data?.watchedProjectIds || [],
      users,
      userByName,
      projectOf,
      memberOf,
      rolePermsFor,
      can,
      isProjectOwner,
      reportsIn,
      reportByRef,
      assetsIn,
      rulesFor,
      unread,
      assetName,
      projectMembers,
      ...actions,
    }),
    [user, data, ready, bootError, route, period, theme, themeResolved, guestId, toast],
  );

  return <C.Provider value={value}>{children}</C.Provider>;
}
