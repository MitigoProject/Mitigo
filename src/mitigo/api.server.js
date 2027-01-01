import crypto from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { PERMS, ROLE_PERMS, MANAGER_ROLES } from "./roles.js";
import { parseDetails, packDetails, sanitizeDetails } from "./details.js";
import { isCveId, normCveId, mapOsvVuln, mapNvdCve, findKev, parseEpss } from "./connectors.js";
import { buildWebhookPayload, normalizeWebhookFormat } from "./webhook-format.js";
import { severityOf } from "./cvss.js";
import { addBusinessDays } from "./tracker-data.js";
import {
  DEFAULT_ACCESS,
  JOIN_POLICIES,
  JOIN_POLICY_LABELS,
  VISIBILITY_LABELS,
  accessOf,
  canViewNonMember,
  normalizeAccess,
  publicReportSummary,
  sameAccess,
} from "./access.js";
import { outboundUrlProblem, ipIsBlocked, isIpLiteral } from "./netguard.js";
import {
  encryptText,
  decryptText,
  decryptTextAsync,
  passphraseStrength,
  hmacSha256Hex,
} from "./crypto.server.js";
import { toggleReaction, normalizeReactions, isAllowedReaction } from "./reactions.js";
import { sendMail, mailConfigured } from "./mailer.server.js";
import {
  parseNucleiJsonl,
  parseBurpXml,
  parseDependabotJson,
  parseAssetsCsv,
  parseImportFile,
  normalizeSeverity,
} from "./importers.js";
import { OPENAPI_SPEC } from "./openapi.js";
import { buildEvidencePack, evidencePackCsv } from "./compliance.js";
import { buildProjectDigest, buildUserDigest } from "./digest.js";
import { detectAnomalies } from "./detect.js";
import { apiKeyDenial } from "./api-key-policy.js";
import { PROJECT_FILE_DEFAULTS, storageCaps, storageCapsSummary } from "./storage-caps.js";
import {
  abuseCaps,
  abuseWindowStart,
  allowlistedEmail,
  capReached,
  reportCapMessage,
  signupCapMessage,
} from "./abuse-caps.js";
import { normalizePocLinks, pocLinkList, storageFullMessage } from "./poc-links.js";
import { b2DeleteObject, b2HeadObject, b2Presign, storageDriver } from "./storage.server.js";
import {
  objectDriverReady,
  pickUploadDriver,
  stackBudgetMb,
  stackTotalMb,
  uploadDriverStack,
} from "./storage-stack.js";
import { tigrisDeleteObject, tigrisHeadObject, tigrisPresign } from "./tigris.server.js";
import { idriveDeleteObject, idriveHeadObject, idrivePresign } from "./idrive.server.js";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

const encPass = () => {
  const k = process.env["MITIGO_ENCRYPTION_KEY"];
  if (!k) throw new Error("MITIGO_ENCRYPTION_KEY is not set");
  return k;
};
const encrypt = (txt) => encryptText(txt, encPass());
const decrypt = (blob) => {
  if (!blob) return "";
  try {
    return decryptText(blob, encPass());
  } catch {
    return "";
  }
};
// Non-blocking variant for request paths that may decrypt many values at once.
const decryptAsync = async (blob) => {
  if (!blob) return "";
  try {
    return await decryptTextAsync(blob, encPass());
  } catch {
    return "";
  }
};
if (process.env["MITIGO_ENCRYPTION_KEY"]) {
  const s = passphraseStrength(process.env["MITIGO_ENCRYPTION_KEY"]);
  if (!s.ok)
    console.error(
      `[Mitigo] WARNING: MITIGO_ENCRYPTION_KEY is too short (${s.length} characters; 32+ required for strong encryption). Generate a long random key with: openssl rand -hex 32`,
    );
  else if (!s.strong)
    console.error(
      `[Mitigo] NOTE: MITIGO_ENCRYPTION_KEY is acceptable (${s.length} chars) but a 64-character random hex key (openssl rand -hex 32) is stronger.`,
    );
}

const T = (t) => supabaseAdmin.from(t);
const q = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};
const one = (query) => q(query.limit(1).maybeSingle());

const all = async (make) => {
  const out = [];
  for (;;) {
    const rows = await q(make().range(out.length, out.length + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
};

const uid = (p) => p + "_" + crypto.randomBytes(8).toString("hex");
const now = () => new Date().toISOString();
const EMAIL_OK = (e) => /^\S+@\S+\.\S+$/.test(e || "");

// Branding values end up interpolated into HTML (digest emails, exports) and
// as an <img> src. Keep them to shapes that cannot carry a script or a
// data-URL payload: a hex colour, and an http(s) URL (or empty).
const SAFE_COLOR = (c) =>
  /^#[0-9a-fA-F]{3,8}$/.test(String(c || "").trim()) ? String(c).trim() : "";
const SAFE_IMG_URL = (u) => {
  const v = String(u || "").trim();
  if (!v) return "";
  try {
    const p = new URL(v);
    if (p.protocol !== "https:" && p.protocol !== "http:") return "";
    return p.toString().slice(0, 500);
  } catch {
    return "";
  }
};
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

let dnsMod = null;
let dnsTried = false;
const loadDns = async () => {
  if (dnsTried) return dnsMod;
  dnsTried = true;
  try {
    dnsMod = (await import("node:dns/promises")).default || null;
  } catch {
    dnsMod = null;
  }
  return dnsMod;
};

const SIDE = ["Reopened", "Risk Accepted", "Duplicate", "False Positive"];
const SEVS = ["Critical", "High", "Medium", "Low", "Info"];
const CLOSED_SET = ["Closed", "Risk Accepted", "Duplicate", "False Positive"];
const defaultRules = () => ({
  sla: { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 0 },
  scheme: "CVSS 4.0",
  required: [
    "Title required",
    "Impact required",
    "Steps required",
    "PoC required",
    "Remediation required",
  ],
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
  maxFileSizeMb: PROJECT_FILE_DEFAULTS.maxFileSizeMb,
  maxFilesPerReport: PROJECT_FILE_DEFAULTS.maxFilesPerReport,
  storageQuotaMb: PROJECT_FILE_DEFAULTS.storageQuotaMb,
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

  customStatuses: [],
  autoAssignRules: [],
  requiredByStatus: {},
  approvalQuorum: 1,
  staleDraftDays: 0,
  retentionAuditDays: 0,
  retentionClosedDays: 0,
  slaHolidays: [],
  criticalEvidenceMb: 0,
  maintenanceUntil: "",
  branding: { name: "", color: "", footer: "", logoUrl: "" },
  tags: [],
  landingPage: "",
  autoJoinDomain: "",
  integrations: {},
  digest: { to: "", every: "", lastSent: "" },
  access: { ...DEFAULT_ACCESS },
});

let auditChain = Promise.resolve();
const audit = (projectId, who, action, item) => {
  auditChain = auditChain
    .then(async () => {
      try {
        const last = projectId
          ? await one(
              T("audit")
                .select("hash")
                .eq("project_id", projectId)
                .order("created_at", { ascending: false }),
            )
          : null;
        const prev = last?.hash || "";
        const hash = sha256([prev, projectId || "", who || "", action, item || ""].join("|"));
        await q(
          T("audit").insert({
            id: uid("a"),
            project_id: projectId,
            who,
            action,
            item: item || "",
            prev_hash: prev,
            hash,
          }),
        );
      } catch {
        try {
          await q(
            T("audit").insert({
              id: uid("a"),
              project_id: projectId,
              who,
              action,
              item: item || "",
            }),
          );
        } catch {}
      }
      if (projectId)
        void fireWebhooks(projectId, "audit", {
          action,
          item: String(item || "").slice(0, 120),
          by: who,
          at: now(),
        }).catch(() => {});
    })
    .catch(() => {});
  return auditChain;
};

const KIND_PREF = {
  mention: "mentions",
  assignment: "assignments",
  sla: "sla",
  status: "statusChanges",
  closure: "statusChanges",
  comment: "statusChanges",
  reval: "statusChanges",
};
const inQuietHours = (prefs) => {
  const qh = prefs?.quietHours;
  if (!qh?.enabled || !qh.start || !qh.end) return false;
  const mins = (s) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s || "");
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const nowM = mins(
    new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
  );
  const a = mins(qh.start),
    b = mins(qh.end);
  if (nowM === null || a === null || b === null || a === b) return false;
  return a < b ? nowM >= a && nowM < b : nowM >= a || nowM < b;
};
const notifyMany = async (list) => {
  const wanted = list.filter((n) => n.userId);
  if (!wanted.length) return;
  const ids = [...new Set(wanted.map((n) => n.userId))];
  const profiles = await q(T("profiles").select("id,prefs,email").in("id", ids)).catch(() => []);
  const prefsOf = Object.fromEntries((profiles || []).map((p) => [p.id, p.prefs || {}]));
  const emailOf = Object.fromEntries((profiles || []).map((p) => [p.id, p.email || ""]));
  const rows = wanted
    .filter((n) => {
      const prefs = prefsOf[n.userId] || {};
      if (prefs.inapp === false) return false;
      const key = KIND_PREF[n.kind || "info"];
      if (key && prefs[key] === false) return false;
      if (inQuietHours(prefs) && n.kind !== "sla") return false;
      return true;
    })
    .map((n) => ({
      id: uid("n"),
      user_id: n.userId,
      text: n.text,
      report_id: n.reportId || null,
      kind: n.kind || "info",
    }));
  if (rows.length) await q(T("notifications").insert(rows));
  for (const row of rows) {
    try {
      const prefs = prefsOf[row.user_id] || {};
      if (prefs.email !== true || prefs.digestFreq === "daily") continue;
      const key = KIND_PREF[row.kind || "info"];
      if (key && prefs.emailKinds?.[key] === false) continue;
      const email = emailOf[row.user_id];
      if (email && EMAIL_OK(email))
        void sendMail({
          to: email,
          subject: "Mitigo: " + String(row.text).slice(0, 80),
          text: String(row.text) + "\n\nOpen Mitigo to view.",
        }).catch(() => {});
    } catch {}
  }
};
const notify = (userId, text, reportId, kind) => notifyMany([{ userId, text, reportId, kind }]);
const userName = async (id) =>
  (id && (await one(T("profiles").select("name,email").eq("id", id))))?.name || "Unknown";
const projectMembers = (pid) =>
  q(T("members").select("*").eq("project_id", pid).eq("status", "active"));
const managersOf = async (pid) => {
  const ms = await projectMembers(pid);
  const out = [];
  for (const m of ms)
    if ((await permsOf(pid, m.user_id)).includes("manage_members")) out.push(m.user_id);
  return out;
};
const memberOf = (pid, userId) =>
  one(T("members").select("*").eq("project_id", pid).eq("user_id", userId).eq("status", "active"));
// A join request is stored as a member row with status 'requested': it is not a
// membership until a manager approves it, so permissions and listings ignore it.
const isMemberRow = (m) => !!m && m.status === "active";
const permsOf = async (pid, userId) => {
  const m = await memberOf(pid, userId);
  if (!m) return [];
  let perms;
  if (m.role === "custom") {
    const cr = await one(
      T("custom_roles").select("perms").eq("project_id", pid).eq("name", m.custom_role),
    );
    perms = cr ? cr.perms : [];
  } else {
    perms = ROLE_PERMS[m.role] || [];
  }
  // The project creator (projects.owner_id) is the Owner of record. A red team
  // can invite the owner with a lower seat, so keep the Owner-only delete
  // right on the creator even when their seat says otherwise.
  if (!perms.includes("delete_report")) {
    const proj = await one(T("projects").select("owner_id").eq("id", pid)).catch(() => null);
    if (proj?.owner_id === userId) perms = [...perms, "delete_report"];
  }
  return perms;
};
const can = async (perm, pid, userId) => (await permsOf(pid, userId)).includes(perm);
const need = async (perm, pid, userId, message) => {
  if (!(await can(perm, pid, userId))) fail(403, message);
};
const canAny = async (permsList, pid, userId) => {
  const have = await permsOf(pid, userId);
  return permsList.some((p) => have.includes(p));
};
const needAny = async (permsList, pid, userId, message) => {
  if (!(await canAny(permsList, pid, userId))) fail(403, message);
};
const rulesCache = new Map();
const rulesFor = async (pid) => {
  const hit = rulesCache.get(pid);
  if (hit && Date.now() - hit.at < 60000) return hit.data;
  const data = {
    ...defaultRules(),
    ...((await one(T("rules").select("data").eq("project_id", pid)))?.data || {}),
  };
  rulesCache.set(pid, { at: Date.now(), data });
  return data;
};
const roleExists = async (pid, role) =>
  !!ROLE_PERMS[role] ||
  !!(await one(T("custom_roles").select("id").eq("project_id", pid).eq("name", role)));

const maskConnection = (c) => ({
  id: c.id,
  name: c.name,
  type: c.type,
  url: c.url || "",
  endpoint: c.endpoint || "",
  bucket: c.bucket || "",
  region: c.region || "",
  prefix: c.prefix || "",
  username: c.username || "",
  accessKeyId: c.accessKeyId || "",
  hasSecret: !!c.secretEnc,
  hasPassphrase: !!c.passphraseEnc,
  autoOnExport: !!c.autoOnExport,
  includeFiles: c.includeFiles !== false,
  lastRunAt: c.lastRunAt || null,
  lastStatus: c.lastStatus || "",
  lastError: c.lastError || "",
  lastTestAt: c.lastTestAt || null,
  createdAt: c.createdAt || null,
});
const maskPrefs = (prefs) => {
  const p = { ...(prefs || {}) };
  p.backupConnections = Array.isArray(p.backupConnections)
    ? p.backupConnections.map(maskConnection)
    : [];
  return p;
};
function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    jobRole: u.job_role,
    org: u.org,
    tz: u.tz,
    skills: u.skills,
    theme: u.theme,
    prefs: maskPrefs(u.prefs),
    onboarded: u.onboarded,
    hasAvatar: !!u.avatar_url,
    avatarUrl: u.avatar_url,
    createdAt: u.created_at,
  };
}

/** True when the signed-in user created the project (projects.owner_id) or holds the Owner role. */
async function ownsProject(pid, userId) {
  const p = await one(T("projects").select("owner_id").eq("id", pid)).catch(() => null);
  if (!p) return false;
  if (p.owner_id === userId) return true;
  return (await memberOf(pid, userId))?.role === "Owner";
}

const autoJoinChecked = new Set();
async function ensureProfile(authUser) {
  const existing = await one(T("profiles").select("*").eq("id", authUser.id));
  if (existing) {
    try {
      if (!autoJoinChecked.has(existing.id)) {
        autoJoinChecked.add(existing.id);
        const domain = String(existing.email || "")
          .split("@")[1]
          ?.toLowerCase();
        if (domain) {
          const allProjects = await q(T("projects").select("id").is("deleted_at", null)).catch(() =>
            q(T("projects").select("id")),
          );
          for (const pr of allProjects || []) {
            if (await memberOf(pr.id, existing.id)) continue;
            const rr = await rulesFor(pr.id).catch(() => null);
            if (rr?.autoJoinDomain && rr.autoJoinDomain === domain) {
              await q(
                T("members").insert({
                  id: uid("m"),
                  project_id: pr.id,
                  user_id: existing.id,
                  role: "Viewer",
                }),
              ).catch(() => {});
              await audit(pr.id, existing.id, "Auto-joined via verified email domain", "Members");
            }
          }
        }
      }
    } catch {}
    return existing;
  }
  const meta = authUser.user_metadata || {};
  await q(
    T("profiles").upsert(
      {
        id: authUser.id,
        email: String(authUser.email || "").toLowerCase(),
        name: String(meta.full_name || meta.name || "").slice(0, 80),
        avatar_url: String(meta.avatar_url || meta.picture || ""),
      },
      { onConflict: "id", ignoreDuplicates: true },
    ),
  );
  return one(T("profiles").select("*").eq("id", authUser.id));
}

const routes = [];
const on = (method, pattern, handler, opts = {}) =>
  routes.push({
    method,
    pattern,
    handler,
    public: !!opts.public,
    key: `${method} ${pattern}`,
    regex: new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"),
  });

const baseUrlOf = (urlObj) => `${urlObj.protocol}//${urlObj.host}`;

on("GET", "/api/me/profile", async ({ user }) => {
  const p = await one(T("profiles").select("*").eq("id", user.id));
  return {
    ok: true,
    profile: p
      ? {
          id: p.id,
          name: p.name,
          email: p.email,
          jobRole: p.job_role || "",
          org: p.org || "",
          tz: p.tz || "",
          skills: p.skills || "",
          avatarUrl: p.avatar_url || "",
          theme: p.theme || "",
        }
      : null,
  };
});

on("GET", "/api/me/login-history", async ({ user }) => {
  const rows = await q(
    T("login_events")
      .select("*")
      .eq("user_id", user.id)
      .order("at", { ascending: false })
      .limit(50),
  ).catch(() => []);
  return { ok: true, events: rows || [] };
});

// The account's own activity timeline: sign-ins plus the mutations it caused,
// with time and a short detail so the holder can see what happened and when.
// Only the signed-in account's own rows are ever returned.
on("GET", "/api/me/activity", async ({ user }) => {
  const [signIns, actions] = await Promise.all([
    q(
      T("login_events")
        .select("id,kind,at,ua,device_name")
        .eq("user_id", user.id)
        .order("at", { ascending: false })
        .limit(50),
    ).catch(() => []),
    q(
      T("activity_events")
        .select("id,kind,detail,at")
        .eq("user_id", user.id)
        .order("at", { ascending: false })
        .limit(100),
    ).catch(() => []),
  ]);
  const merged = [
    ...(signIns || []).map((e) => ({
      id: e.id,
      kind: "sign-in",
      detail: e.device_name || e.ua || "",
      at: e.at,
    })),
    ...(actions || []).map((e) => ({ id: e.id, kind: e.kind, detail: e.detail || "", at: e.at })),
  ]
    .sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime())
    .slice(0, 120);
  return { ok: true, events: merged };
});

// Fast account security signal: a ranked read of the caller's own sign-in and
// activity history, plus permission changes in projects they can see. Bounded
// queries (no unbounded scan) and pure analysis in detect.js, so this is cheap
// enough to call on every dashboard load. Only the caller's own rows are read.
on("GET", "/api/me/security-signals", async ({ user }) => {
  const [logins, actions, mine] = await Promise.all([
    q(
      T("login_events")
        .select("kind,device_name,ua,ip_hash,at")
        .eq("user_id", user.id)
        .order("at", { ascending: false })
        .limit(200),
    ).catch(() => []),
    q(
      T("activity_events")
        .select("kind,detail,at")
        .eq("user_id", user.id)
        .order("at", { ascending: false })
        .limit(300),
    ).catch(() => []),
    q(T("members").select("project_id").eq("user_id", user.id).eq("status", "active")).catch(
      () => [],
    ),
  ]);
  const pids = [...new Set((mine || []).map((m) => m.project_id))];
  const audit = pids.length
    ? await q(
        T("audit")
          .select("action,detail,created_at")
          .in("project_id", pids)
          .order("created_at", { ascending: false })
          .limit(200),
      ).catch(() => [])
    : [];
  return {
    ok: true,
    ...detectAnomalies({ logins: logins || [], actions: actions || [], audit: audit || [] }),
  };
});

on("GET", "/api/me/sessions", async ({ user, token, url }) => {
  return {
    ok: true,
    sessions: [
      {
        current: true,
        note: "This device - signed in",
        since: url.searchParams.get("since") || "",
        userId: user.id,
        tokenRefresh: "managed by Supabase Auth",
        action: 'Use "Sign out everywhere" below to revoke all sessions.',
      },
    ],
  };
});

on("POST", "/api/me/signout-everywhere", async ({ token }) => {
  const { error } = await supabaseAdmin.auth.admin.signOut(token, "global");
  if (error) fail(500, "Could not sign out everywhere - try again");
  return { ok: true };
});

on("POST", "/api/me/export", async ({ user, url }) => {
  const p = await one(T("profiles").select("*").eq("id", user.id)).catch(() => null);
  const memberships = await q(T("members").select("*").eq("user_id", user.id)).catch(() => []);
  const myReports = await q(T("reports").select("*").eq("reporter_id", user.id)).catch(() => []);
  const myComments = await q(T("comments").select("*").eq("who", user.id)).catch(() => []);
  void q(T("login_events").insert({ id: uid("le"), user_id: user.id, kind: "export" })).catch(
    () => {},
  );
  return {
    ok: true,
    exportedAt: now(),
    profile: p,
    memberships: memberships || [],
    reports: myReports || [],
    comments: myComments || [],
  };
});

on("POST", "/api/me/delete", async ({ user, profile, body }) => {
  if (!/\b(INFO|DELETE)\b/.test(String(body.confirm || "").toUpperCase()))
    fail(400, "Type DELETE to confirm");
  await q(
    T("login_events").insert({ id: uid("le"), user_id: user.id, kind: "deletion-request" }),
  ).catch(() => {});
  await audit(
    null,
    user.id,
    "Requested account deletion",
    "Self-service - flagged for admin review",
  );
  return {
    ok: true,
    message:
      "Deletion flagged. An admin must review and complete it (auth accounts are removed via Supabase Auth). Your profile data export was recorded.",
  };
});

on("GET", "/api/projects/:pid/watchers", async ({ user, params: { pid } }) => {
  await need("view", pid, user.id, "No access");
  const rows = await q(T("project_watchers").select("*").eq("project_id", pid)).catch(() => []);
  return { ok: true, watcherIds: (rows || []).map((r) => r.user_id) };
});

on("POST", "/api/projects/:pid/watchers", async ({ user, params: { pid }, body }) => {
  await need("view", pid, user.id, "No access");
  const watch = body.watch !== false;
  if (watch)
    await q(
      T("project_watchers").upsert(
        { project_id: pid, user_id: user.id },
        { onConflict: "project_id,user_id" },
      ),
    ).catch(async () => {
      await q(T("project_watchers").insert({ project_id: pid, user_id: user.id })).catch(() => {});
    });
  else
    await q(T("project_watchers").delete().eq("project_id", pid).eq("user_id", user.id)).catch(
      () => {},
    );
  return { ok: true, watch };
});

on("GET", "/api/projects/:pid/versions/:ref", async ({ user, params: { pid, ref } }) => {
  await need("view", pid, user.id, "No access");
  // Version rows are keyed by reference, but the caller may address the report
  // by its row id (unique) - resolve it inside this project first. Everything
  // here is already scoped to pid, so a colliding reference in another project
  // cannot leak in.
  let refId = ref;
  const byId = await one(T("reports").select("ref_id").eq("id", ref).eq("project_id", pid)).catch(
    () => null,
  );
  if (byId?.ref_id) refId = byId.ref_id;
  const rows = await q(
    T("report_versions")
      .select("*")
      .eq("project_id", pid)
      .eq("ref_id", refId)
      .order("created_at", { ascending: false })
      .limit(20),
  ).catch(() => []);
  return { ok: true, versions: rows || [] };
});

on("GET", "/api/projects/:pid/share-links", async ({ user, params: { pid } }) => {
  await need("view", pid, user.id, "No access");
  const rows = await q(
    T("share_links")
      .select("id,project_id,scope,report_id,created_by,expires_at,created_at")
      .eq("project_id", pid)
      .order("created_at", { ascending: false }),
  ).catch(() => []);
  return { ok: true, links: rows || [] };
});

on("POST", "/api/projects/:pid/share-links", async ({ user, params: { pid }, body, url }) => {
  await needAny(
    ["manage_settings", "manage_assets"],
    pid,
    user.id,
    "Only managers can create share links",
  );
  const token = crypto.randomBytes(16).toString("base64url");
  const days = Math.max(1, Math.min(90, Number(body.days || 7)));
  const expires = new Date(Date.now() + days * 864e5).toISOString();
  const kind = body.kind === "project" ? "project" : "report";
  const refId = kind === "report" ? String(body.refId || "").slice(0, 40) : "";
  // A report-scoped link with no report id used to be stored with an empty
  // report_id, which the public reader then treated as a project-wide link -
  // the manager asked for one finding and published the whole project index.
  // Require the report, and require it to belong to this project.
  if (kind === "report") {
    if (!refId) fail(400, "Pick a report to share, or create a project link instead");
    const owned = await one(
      T("reports").select("id").eq("ref_id", refId).eq("project_id", pid),
    ).catch(() => null);
    if (!owned) fail(404, "Report not found in this project");
  }
  await q(
    T("share_links").insert({
      id: uid("sl"),
      token_hash: sha256(token),
      project_id: pid,
      scope: kind,
      report_id: refId,
      created_by: user.id,
      expires_at: expires,
    }),
  ).catch(() => {});
  await audit(pid, user.id, "Created share link", refId || "project");
  return { ok: true, token, url: `${baseUrlOf(url)}/share/${token}`, expires };
});

on("DELETE", "/api/share-links/:id", async ({ user, params }) => {
  const row = await one(T("share_links").select("*").eq("id", params.id)).catch(() => null);
  if (!row) fail(404, "Share link not found");
  await needAny(
    ["manage_settings", "manage_assets"],
    row.project_id,
    user.id,
    "Only managers can revoke share links",
  );
  await q(T("share_links").delete().eq("id", row.id));
  return { ok: true };
});

on("POST", "/api/projects/:pid/clone", async ({ user, params: { pid }, body }) => {
  await need("manage_settings", pid, user.id, "Only managers can clone a project");
  const src = await one(T("projects").select("*").eq("id", pid));
  if (!src) fail(404, "Project not found");
  const id = uid("p");
  await q(
    T("projects").insert({
      id,
      name: String(body.name || src.name + " (clone)").slice(0, 80),
      description: src.description || "",
      owner_id: user.id,
    }),
  );
  await q(
    T("members").insert({
      id: uid("m"),
      project_id: id,
      user_id: user.id,
      role: "Project Manager",
    }),
  );
  const rules = await rulesFor(pid);
  await q(T("rules").insert({ project_id: id, data: rules }));
  const assets = await q(T("assets").select("*").eq("project_id", pid)).catch(() => []);
  for (const a of assets || [])
    await q(
      T("assets").insert({
        id: uid("as"),
        project_id: id,
        name: a.name,
        env: a.env,
        criticality: a.criticality,
        owner_id: a.owner_id,
        type: a.type,
        url: a.url,
        parent_id: "",
        credentials_enc: a.credentials_enc || "",
      }),
    ).catch(() => {});
  await audit(id, user.id, "Cloned project", src.name);
  return { ok: true, id };
});

on("POST", "/api/projects/:pid/archive-toggle", async ({ user, params: { pid }, body }) => {
  await need("manage_settings", pid, user.id, "Only managers can archive a project");
  const rules = await rulesFor(pid);
  rules.admin = { ...(rules.admin || {}), archived: !!body.archived };
  await q(T("rules").upsert({ project_id: pid, data: rules }, { onConflict: "project_id" }));
  rulesCache.delete(pid);
  await audit(pid, user.id, body.archived ? "Archived project" : "Unarchived project", "");
  return { ok: true };
});

on("GET", "/api/projects/:pid/webhooks/:id/deliveries", async ({ user, params: { pid, id } }) => {
  await needAny(
    ["manage_integrations", "manage_members"],
    pid,
    user.id,
    "Only integration managers can view webhook deliveries",
  );
  // The webhook must belong to the project the caller was authorised against.
  // Without this, the path parameter only constrained permission on pid while
  // the query read deliveries for any webhook id on the platform.
  const hook = await one(T("webhooks").select("project_id").eq("id", id)).catch(() => null);
  if (!hook || hook.project_id !== pid) fail(404, "Webhook not found");
  const rows = await q(
    T("webhook_deliveries")
      .select("*")
      .eq("webhook_id", id)
      .order("at", { ascending: false })
      .limit(50),
  ).catch(() => []);
  return { ok: true, deliveries: rows || [] };
});

// Org listing used to return every organisation and every project name in the
// database to any signed-in account - a cross-tenant directory leak. Scope it
// to the orgs this account can reach: the ones it created, or the ones a
// project it is an active member of belongs to; and only that account's
// projects inside each.
on("GET", "/api/orgs", async ({ user }) => {
  const rows = await q(T("organizations").select("*")).catch(() => []);
  const mineMembers = await q(
    T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
  ).catch(() => []);
  const pids = [...new Set((mineMembers || []).map((m) => m.project_id))];
  const myProjects = pids.length
    ? (await q(T("projects").select("id,name,org_id").in("id", pids)).catch(() => [])) || []
    : [];
  const reachableOrgIds = new Set(myProjects.map((p) => p.org_id).filter(Boolean));
  const byOrg = {};
  for (const pr of myProjects) {
    if (!pr.org_id) continue;
    (byOrg[pr.org_id] = byOrg[pr.org_id] || []).push({ id: pr.id, name: pr.name });
  }
  const orgs = (rows || []).filter((o) => o.created_by === user.id || reachableOrgIds.has(o.id));
  return { ok: true, orgs: orgs.map((o) => ({ ...o, projects: byOrg[o.id] || [] })) };
});

on("POST", "/api/orgs", async ({ user, body }) => {
  const name = String(body.name || "")
    .trim()
    .slice(0, 80);
  if (!name) fail(400, "Organisation name required");
  const id = uid("org");
  await q(T("organizations").insert({ id, name, created_by: user.id }));
  return { ok: true, id };
});

on("POST", "/api/orgs/:id/archive", async ({ user, params, body }) => {
  const archived = body.archived !== false;
  const org = await one(T("organizations").select("created_by").eq("id", params.id)).catch(
    () => null,
  );
  if (org && org.created_by !== user.id) fail(403, "Only the organisation creator can archive it");
  await q(T("organizations").update({ archived }).eq("id", params.id)).catch(() => {});
  return { ok: true, archived };
});

on("GET", "/api/announcements", async ({ user }) => {
  // Announcements are either workspace-wide (project_id = '') or belong to one
  // project. The query used to return every row to every account, so a
  // project's announcement text was readable by any signed-in user from any
  // other tenant. Show the workspace-wide ones plus the ones for projects this
  // account is an active member of.
  const mine = await q(
    T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
  ).catch(() => []);
  const myPids = new Set((mine || []).map((m) => m.project_id));
  // Wider pool than the 20 shown, because the project filter runs after this.
  const rows = await q(
    T("announcements").select("*").order("created_at", { ascending: false }).limit(200),
  ).catch(() => []);
  const visible = (rows || []).filter((a) => !a.project_id || myPids.has(a.project_id));
  return { ok: true, announcements: visible.slice(0, 20) };
});

on("POST", "/api/announcements", async ({ user, body }) => {
  const text = String(body.text || "")
    .trim()
    .slice(0, 500);
  if (!text) fail(400, "Announcement text required");
  const targetPid = String(body.projectId || "").slice(0, 64);
  if (targetPid)
    await needAny(
      ["manage_settings", "manage_members"],
      targetPid,
      user.id,
      "Only project managers can post announcements for a project",
    );
  else {
    const mine = await q(
      T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
    ).catch(() => []);
    let okAny = false;
    for (const m of mine || []) {
      if ((await permsOf(m.project_id, user.id)).includes("manage_settings")) {
        okAny = true;
        break;
      }
    }
    if (!okAny) fail(403, "Only project managers can post workspace-wide announcements");
  }
  const id = uid("an");
  await q(
    T("announcements").insert({
      id,
      text,
      kind: String(body.kind || "info").slice(0, 20),
      project_id: targetPid,
      created_by: user.id,
    }),
  ).catch(() => {});
  await audit(
    String(body.projectId || "") || null,
    user.id,
    "Posted announcement",
    text.slice(0, 60),
  );
  return { ok: true, id };
});

on("GET", "/api/openapi.json", async () => OPENAPI_SPEC, { public: true });

// Which sign-in methods this Supabase project actually has switched on. The
// login page must not offer a provider the project rejects: Supabase answers
// "provider is not enabled" only after the user clicks. /auth/v1/settings is
// public and needs the publishable key, so the answer is cached for a minute.
const authProvidersCache = { at: 0, value: null };
// Email one-time-code sign-in needs a {{ .Token }} placeholder in the Supabase
// project's "Magic link or OTP" and "Confirm sign up" templates. Projects on
// the Free plan created on or after 2026-06-03 cannot edit templates while the
// built-in SMTP relay is in use (the dashboard locks them and the Management
// API answers entitlement_required), and the default templates only contain
// {{ .ConfirmationURL }} - so a code request lands as a link and the code step
// can never succeed. Expose the capability flag separately from `email`
// (magic links always work) and let the operator turn codes on once custom
// SMTP and the {{ .Token }} templates are in place.
const authCodeFlowEnabled = () =>
  ["1", "true", "yes", "on"].includes(
    String(process.env["MITIGO_AUTH_CODE_FLOW"] || "")
      .trim()
      .toLowerCase(),
  );

// Supabase's /auth/v1/settings.external lists every provider the project has
// switched on. The app used to know only google and azure; now it reports the
// whole set, keyed by the name the browser uses, so a newly enabled provider
// shows up on the login page without a code change. `oauth` is the ordered
// list the page renders.
const OAUTH_PROVIDER_IDS = [
  "google",
  "microsoft",
  "github",
  "gitlab",
  "bitbucket",
  "apple",
  "linkedin",
  "discord",
  "facebook",
  "twitch",
  "twitter",
  "slack",
  "spotify",
  "notion",
  "kakao",
  "keycloak",
  "zoom",
  "workos",
  "figma",
];
const supabaseKeyOf = (id) =>
  id === "microsoft" ? "azure" : id === "linkedin" ? "linkedin_oidc" : id;

async function authProviderStatus() {
  const codeFlow = authCodeFlowEnabled();
  const fallback = {
    email: true,
    google: false,
    microsoft: false,
    passkeys: false,
    codeFlow,
    signup: true,
    known: false,
    oauth: [],
  };
  if (authProvidersCache.value && Date.now() - authProvidersCache.at < 60000)
    return { ...authProvidersCache.value, codeFlow };
  const base = String(process.env["SUPABASE_URL"] || "").replace(/\/+$/, "");
  const key = String(process.env["SUPABASE_PUBLISHABLE_KEY"] || "").trim();
  if (!base || !key) return fallback;
  try {
    const res = await fetch(`${base}/auth/v1/settings`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return fallback;
    const s = await res.json();
    const ext = s?.external || {};
    const oauth = OAUTH_PROVIDER_IDS.filter((id) => ext[supabaseKeyOf(id)] === true);
    authProvidersCache.value = {
      email: ext.email !== false,
      google: ext.google === true,
      microsoft: ext.azure === true,
      passkeys: s?.passkeys_enabled === true,
      signup: s?.disable_signup !== true,
      known: true,
      oauth,
    };
    authProvidersCache.at = Date.now();
    return { ...authProvidersCache.value, codeFlow };
  } catch {
    authProvidersCache.value = null;
    return fallback;
  }
}
on("GET", "/api/auth/providers", async () => authProviderStatus(), { public: true });

// ---------------------------------------------------------------------------
// Signup and report volume caps.
//
// Sign-ins happen straight against Supabase Auth, so the server never sees an
// account being created unless the client asks it to open a door. The login
// page calls this endpoint before it sends an OTP, and the per-IP counter here
// is what refuses the fifth account from one address. A client that skips it
// (calls Supabase directly) is handled by the edge rule described in the docs;
// this endpoint is the server-side half of the same limit.
//
// Only the count of prior accounts is returned - never an address, never an
// account id - and the address is stored hashed, the same way login events
// already hash it.
// ---------------------------------------------------------------------------
const signupIp = (request) => (request ? clientIpOf(request) : "") || "unknown";
const signupTally = async (ipHash, sinceIso) => {
  const rows = await q(
    T("login_events").select("id").eq("kind", "signup").eq("ip_hash", ipHash).gte("at", sinceIso),
  ).catch(() => []);
  return (rows || []).length;
};

on(
  "POST",
  "/api/auth/signup-check",
  async ({ body, request }) => {
    const caps = abuseCaps(process.env);
    const email = String(body?.email || "")
      .trim()
      .toLowerCase();
    const allowRaw = `${process.env["MITIGO_SIGNUP_ALLOWLIST"] || ""} ${process.env["MITIGO_REPORT_CAP_ALLOWLIST"] || ""}`;
    if (allowlistedEmail(email, allowRaw)) return { ok: true, allowed: true, allowlisted: true };
    // A returning account is never blocked by a signup cap: if this address
    // already has a profile it is a sign-in, and that path stays untouched.
    const existing = await one(T("profiles").select("id").eq("email", email).limit(1)).catch(
      () => null,
    );
    if (existing) return { ok: true, allowed: true, returning: true };
    const ip = signupIp(request);
    const ipHash = sha256(ip).slice(0, 32);
    const since = abuseWindowStart(Date.now(), caps.windowMs);
    const count = await signupTally(ipHash, since);
    if (capReached(count, caps.signupsPerIpPerDay)) {
      return {
        ok: true,
        allowed: false,
        reason: "ip-cap",
        error: signupCapMessage(caps.windowMs),
        retryAfter: "after the 24 hour window clears",
      };
    }
    // Record the attempt so the next check from this address counts it. The
    // row carries the hash only, plus the email domain for operator triage.
    void q(
      T("login_events").insert({
        id: uid("le"),
        user_id: "signup-check",
        kind: "signup",
        device_id: "",
        device_name: "",
        ua: "",
        ip_hash: ipHash,
        revoked: false,
        at: new Date().toISOString(),
      }),
    ).catch(() => {});
    return { ok: true, allowed: true, remaining: Math.max(0, caps.signupsPerIpPerDay - count - 1) };
  },
  { public: true },
);

// The caps this deployment enforces, for the signed-in Settings page and for
// support. Names and numbers only.
on("GET", "/api/limits", async ({ user }) => {
  const caps = abuseCaps(process.env);
  const since = abuseWindowStart(Date.now(), caps.windowMs);
  const mine = await q(
    T("reports").select("id").eq("reporter_id", user.id).gte("created_at", since),
  ).catch(() => []);
  return {
    ok: true,
    reports: {
      used: (mine || []).length,
      cap: caps.dailyReportsPerUser,
      windowHours: Math.round(caps.windowMs / 3600000),
      remaining: Math.max(0, caps.dailyReportsPerUser - (mine || []).length),
    },
    signups: { cap: caps.signupsPerIpPerDay, windowHours: Math.round(caps.windowMs / 3600000) },
  };
});

on("GET", "/api/passkeys", async () => {
  const p = await authProviderStatus();
  return {
    ok: true,
    enabled: String(process.env.MITIGO_PASSKEYS || "") === "true" && p.passkeys,
    implemented: false,
    note: "Passkey sign-in is not implemented in this build. Email code and magic-link sign-in are the supported methods.",
    serverTime: now(),
  };
});

on("POST", "/api/reports/:ref/comments/:cid/edit", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const c = await one(T("comments").select("*").eq("id", params.cid).eq("report_id", r.id)).catch(
    () => null,
  );
  if (!c) fail(404, "Comment not found");
  if (c.who !== user.id && !(await permsOf(r.project_id, user.id)).includes("manage_assets"))
    fail(403, "Only the author (or a manager) can edit this comment");
  const text = String(body.text || "")
    .trim()
    .slice(0, 4000);
  if (!text) fail(400, "Comment text required");
  await q(T("comments").update({ text, edited_at: now() }).eq("id", c.id));
  return { ok: true };
});

on("DELETE", "/api/reports/:ref/comments/:cid", async ({ user, params }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const c = await one(T("comments").select("*").eq("id", params.cid).eq("report_id", r.id)).catch(
    () => null,
  );
  if (!c) fail(404, "Comment not found");
  if (c.who !== user.id && !(await permsOf(r.project_id, user.id)).includes("manage_assets"))
    fail(403, "Only the author (or a manager) can delete this comment");
  await q(T("comments").delete().eq("id", c.id));
  return { ok: true };
});

on("POST", "/api/reports/:ref/actions", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const title = String(body.title || "")
    .trim()
    .slice(0, 200);
  if (!title) fail(400, "Action title required");
  await q(
    T("comments").insert({
      id: uid("c"),
      project_id: r.project_id,
      report_id: r.id,
      who: user.id,
      text: title,
      kind: "action",
      parent_id: null,
      reactions: "[]",
      actions: { owner: String(body.owner || "").slice(0, 64), done: false },
    }),
  ).catch(() => {});
  return { ok: true };
});

on("POST", "/api/reports/:ref/share", async ({ user, params, body, url }) => {
  const r = await loadReport(params.ref, user.id, "view", { projectId: user.keyProject });
  // Share only the report loadReport already authorised. Re-selecting by ref_id
  // alone (without the project_id from the authorised row) could return another
  // project's report that happens to share a reference prefix/number, and the
  // permission check below would then be applied to that other report.
  const perms = await permsOf(r.project_id, user.id);
  if (
    !perms.includes("manage_settings") &&
    !perms.includes("manage_assets") &&
    r.reporter_id !== user.id &&
    r.assignee_id !== user.id
  )
    fail(403, "Only the reporter, assignee or a project manager can share this report");
  const token = crypto.randomBytes(16).toString("base64url");
  const days = Math.max(1, Math.min(90, Number(body.days || 7)));
  const expires = new Date(Date.now() + days * 864e5).toISOString();
  await q(
    T("share_links").insert({
      id: uid("sl"),
      token_hash: sha256(token),
      project_id: r.project_id,
      scope: "report",
      report_id: r.ref_id,
      created_by: user.id,
      expires_at: expires,
    }),
  ).catch(() => {});
  return { ok: true, token, url: `${baseUrlOf(url)}/share/${token}`, expires };
});

on(
  "GET",
  "/api/public/share/:token",
  async ({ params }) => {
    let row = null;
    try {
      row = await one(T("share_links").select("*").eq("token_hash", sha256(params.token)));
    } catch {
      fail(
        503,
        "Share links are temporarily unavailable - the database could not be reached. Try again shortly.",
      );
    }
    if (!row) fail(404, "Share link not found");
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now())
      fail(410, "This share link has expired");
    const project = await one(
      T("projects").select("id,name,description").eq("id", row.project_id),
    ).catch(() => null);
    if (row.scope === "report" && row.report_id) {
      const r = await one(
        T("reports").select("*").eq("ref_id", row.report_id).eq("project_id", row.project_id),
      ).catch(() => null);
      if (!r) fail(404, "Shared report not found");
      return {
        ok: true,
        kind: "report",
        project: project ? { name: project.name } : null,
        report: {
          refId: r.ref_id,
          title: r.title,
          severity: r.severity,
          status: r.status,
          endpoint: r.endpoint,
          description: r.description,
          pocLinks: parseDetails(r.description).details.pocLinks || "",
          createdAt: r.created_at,
        },
      };
    }
    const reports = await q(
      T("reports")
        .select("ref_id,title,severity,status,created_at")
        .eq("project_id", row.project_id)
        .is("deleted_at", null)
        .limit(100),
    ).catch(() => []);
    return {
      ok: true,
      kind: "project",
      project: project ? { name: project.name, description: project.description } : null,
      reports: reports || [],
    };
  },
  { public: true },
);

on(
  "GET",
  "/api/public/health-history",
  async () => {
    let rows = [];
    try {
      rows = await q(T("health_probes").select("*").order("at", { ascending: false }).limit(100));
    } catch {
      rows = [];
    }
    const hist = (rows || []).reverse();
    const services = {};
    for (const name of ["database", "osv", "nvd"]) {
      const series = hist.map((r) => ({
        ok: r.services?.[name]?.ok ?? false,
        ms: r.services?.[name]?.ms ?? 0,
      }));
      services[name] = {
        uptimePct: series.length
          ? Math.round((series.filter((s) => s.ok).length / series.length) * 1000) / 10
          : null,
        samples: series.slice(-30),
      };
    }
    return { ok: true, services };
  },
  { public: true },
);

on("GET", "/api/projects/:pid/reports/:ref/versions", async ({ user, params }) => {
  await need("view", params.pid, user.id, "No access");
  const rows = await q(
    T("report_versions")
      .select("*")
      .eq("project_id", params.pid)
      .eq("ref_id", params.ref)
      .order("created_at", { ascending: false })
      .limit(20),
  ).catch(() => []);
  return { ok: true, versions: rows || [] };
});

on("POST", "/api/reports/:ref/versions", async ({ user, params }) => {
  const r = await loadReport(params.ref, user.id, "edit_report", { projectId: user.keyProject });
  await snapshotReport(r, user.id);
  return { ok: true };
});

// Parsing an uploaded export is a client-input operation: a malformed file is
// the caller's mistake, so it must come back as 400 with the parser's message,
// not as an unhandled error. The pure parsers in importers.js throw plain
// Errors for bad input, which the router's catch would otherwise turn into a
// 500 "Server error" - misleading, and it logs an error for every bad upload.
const parseOr400 = (fn, text) => {
  try {
    return fn(text);
  } catch (e) {
    fail(400, e?.message || "Could not read that file");
  }
};

// When a project is named, the caller has to be able to see it - otherwise the
// endpoint would confirm arbitrary project ids exist for any signed-in account.
const assertImportProject = async (projectId, userId) => {
  const pid = String(projectId || "");
  if (pid) await need("view", pid, userId, "No access to that project");
};

on("POST", "/api/importers/nuclei", async ({ user, body }) => {
  await assertImportProject(body.projectId, user.id);
  const rows = parseOr400((t) => parseNucleiJsonl(String(t)), String(body.text || ""));
  return { ok: true, count: rows.length, rows };
});

on("POST", "/api/importers/burp", async ({ user, body }) => {
  await assertImportProject(body.projectId, user.id);
  const rows = parseOr400((t) => parseBurpXml(String(t)), String(body.text || ""));
  return { ok: true, count: rows.length, rows };
});

on("POST", "/api/importers/dependabot", async ({ user, body }) => {
  await assertImportProject(body.projectId, user.id);
  const rows = parseOr400((t) => parseDependabotJson(String(t)), String(body.text || ""));
  return { ok: true, count: rows.length, rows };
});

on("POST", "/api/projects/:pid/assets-import", async ({ user, params: { pid }, body }) => {
  await need("manage_assets", pid, user.id, "Only asset managers can import assets");
  const rows = parseOr400((t) => parseAssetsCsv(String(t)), String(body.text || ""));
  let created = 0;
  for (const a of rows) {
    await q(
      T("assets").insert({
        id: uid("as"),
        project_id: pid,
        name: a.name,
        env: a.env,
        criticality: a.criticality,
        owner_name: a.ownerName,
        type: a.type,
        url: a.url,
        parent_id: "",
      }),
    ).catch(() => {});
    created++;
  }
  await audit(pid, user.id, "Imported assets", `${created} rows`);
  return { ok: true, created };
});

on(
  "GET",
  "/api/projects/:pid/compliance/:framework",
  async ({ user, params: { pid, framework }, url }) => {
    await need("view", pid, user.id, "No access");
    const [reports, auditRows, members] = await Promise.all([
      q(T("reports").select("*").eq("project_id", pid).is("deleted_at", null)).catch(() =>
        q(T("reports").select("*").eq("project_id", pid)),
      ),
      q(T("audit").select("id").eq("project_id", pid).limit(5000)).catch(() => []),
      q(T("members").select("id").eq("project_id", pid)).catch(() => []),
    ]);
    const pack = buildEvidencePack({
      reports: reports || [],
      audit: auditRows || [],
      memberCount: (members || []).length,
      projectCount: 1,
      framework: ["soc2", "iso27001", "pci"].includes(framework) ? framework : "soc2",
    });
    if (url.searchParams.get("format") === "csv")
      return new Response(evidencePackCsv(pack), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="compliance-evidence.csv"',
        },
      });
    return { ok: true, ...pack };
  },
);

on("GET", "/api/projects/:pid/branding", async ({ user, params: { pid } }) => {
  await need("view", pid, user.id, "No access");
  const rules = await rulesFor(pid);
  return { ok: true, branding: rules.branding || {} };
});

on("POST", "/api/projects/:pid/branding", async ({ user, params: { pid }, body }) => {
  await need("manage_settings", pid, user.id, "Only managers can change branding");
  const rules = await rulesFor(pid);
  rules.branding = {
    name: String(body.name || "").slice(0, 80),
    color: SAFE_COLOR(body.color),
    footer: String(body.footer || "").slice(0, 200),
    logoUrl: SAFE_IMG_URL(body.logoUrl),
  };
  await q(T("rules").upsert({ project_id: pid, data: rules }, { onConflict: "project_id" }));
  rulesCache.delete(pid);
  return { ok: true };
});

on("POST", "/api/projects/:pid/digest/send", async ({ user, params: { pid }, url }) => {
  await need("manage_settings", pid, user.id, "Only managers can send digests");
  const rules = await rulesFor(pid);
  const to = String(rules.digest?.to || "");
  if (!to || !EMAIL_OK(to)) fail(400, "Set a digest recipient email in Project settings first");
  const reports = await q(
    T("reports").select("*").eq("project_id", pid).is("deleted_at", null),
  ).catch(() => q(T("reports").select("*").eq("project_id", pid)));
  const proj = await one(T("projects").select("name").eq("id", pid)).catch(() => null);
  const nowMs = Date.now();
  const rows = (reports || []).filter((r) => !r.deleted_at);
  const filed = rows.filter((r) => r.status !== "Draft");
  const open = filed.filter((r) => !CLOSED_SET.includes(r.status));
  const closed30 = filed.filter(
    (r) => r.closed_at && nowMs - new Date(r.closed_at).getTime() < 30 * 864e5,
  ).length;
  const new30 = filed.filter((r) => nowMs - new Date(r.created_at).getTime() < 30 * 864e5).length;
  const bySeverity = {};
  for (const r of open) bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1;
  const overdue = open.filter((r) => {
    const sla = rules.sla?.[r.severity] ?? 30;
    const due = rules.businessDaysSla
      ? addBusinessDays(new Date(r.created_at).getTime(), sla, rules.slaHolidays || [])
      : new Date(r.created_at).getTime() + sla * 864e5;
    return due < nowMs;
  }).length;
  const closedRows = filed.filter((r) => r.status === "Closed" && r.closed_at);
  const mttrDays = closedRows.length
    ? Math.round(
        (closedRows.reduce(
          (a, r) => a + (new Date(r.closed_at) - new Date(r.created_at)) / 864e5,
          0,
        ) /
          closedRows.length) *
          10,
      ) / 10
    : null;
  rules.digest = { ...(rules.digest || {}), lastSent: now() };
  await q(T("rules").upsert({ project_id: pid, data: rules }, { onConflict: "project_id" })).catch(
    () => {},
  );
  rulesCache.delete(pid);
  const dg = buildProjectDigest({
    projectName: proj?.name || "Project",
    baseUrl: baseUrlOf(url),
    branding: rules.branding || {},
    summary: {
      open: open.length,
      overdue,
      mttrDays,
      newLast30: new30,
      closedLast30: closed30,
      bySeverity,
    },
  });
  const res = await sendMail({ to, subject: dg.subject, text: dg.text, html: dg.html });
  return { ok: true, mail: res };
});

on("POST", "/api/me/digest/test", async ({ user, profile }) => {
  const email = profile?.email || "";
  if (!email) fail(400, "No email on your profile");
  const reports = await q(T("reports").select("*").eq("reporter_id", user.id)).catch(() => []);
  const dg = buildUserDigest({
    userName: profile?.name || "there",
    reports: reports || [],
    notifications: [],
    watchedIds: [],
  });
  const res = await sendMail({ to: email, subject: dg.subject, text: dg.text, html: dg.html });
  return { ok: true, mail: res };
});

on("GET", "/api/projects/:pid/evidence-zip", async ({ user, params: { pid } }) => {
  // The evidence manifest is an export artefact: the Export page shows it only
  // to a role with the export permission, so the endpoint must enforce the
  // same thing. Requiring just 'view' let a read-only Viewer pull the full
  // list of findings and evidence file names.
  await need("export", pid, user.id, "Your role cannot export evidence");
  const reports = await q(
    T("reports").select("*").eq("project_id", pid).is("deleted_at", null),
  ).catch(() => q(T("reports").select("*").eq("project_id", pid)));
  const files = await q(T("files").select("*").eq("project_id", pid)).catch(() => []);
  const manifest = (reports || []).map((r) => ({
    ref: r.ref_id,
    title: r.title,
    severity: r.severity,
    status: r.status,
    files: (files || []).filter((f) => f.report_id === r.id).map((f) => f.name),
  }));
  return {
    ok: true,
    manifest,
    note: "Evidence manifest. File binaries are included via /api/files/:id downloads (zip bundling is served by the client export).",
  };
});

on("POST", "/api/auth/signout-everywhere", async ({ token }) => {
  const { error } = await supabaseAdmin.auth.admin.signOut(token, "global");
  if (error) fail(500, "Could not sign out everywhere - try again");
  return { ok: true };
});
on("GET", "/api/me", async ({ profile }) => ({ user: publicUser(profile) }));
on("PATCH", "/api/me", async ({ user, body: b }) => {
  const fields = {};
  if (b.name !== undefined) fields.name = String(b.name).trim().slice(0, 80);
  if (b.jobRole !== undefined) fields.job_role = String(b.jobRole).slice(0, 40);
  if (b.org !== undefined) fields.org = String(b.org).slice(0, 80);
  if (b.tz !== undefined) fields.tz = String(b.tz).slice(0, 60);
  if (b.skills !== undefined) fields.skills = String(b.skills).slice(0, 200);
  if (b.theme !== undefined) fields.theme = String(b.theme).slice(0, 10);
  if (b.prefs !== undefined) {
    if (JSON.stringify(b.prefs || {}).length > 100000) fail(400, "Settings are too large to save");

    const prefs = { ...b.prefs };
    delete prefs.backupConnections;
    delete prefs.connections;
    const cur = (await one(T("profiles").select("prefs").eq("id", user.id)))?.prefs || {};
    fields.prefs = { ...prefs, backupConnections: cur.backupConnections || [] };
  }
  if (b.onboarded) fields.onboarded = true;
  if (b.avatar) {
    const m = /^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/.exec(b.avatar);
    if (!m) fail(400, "Avatar must be a PNG, JPG, GIF or WebP image");
    if (Buffer.from(m[2], "base64").length > 300000) fail(400, "Avatar must be under 300 KB");
    fields.avatar_url = b.avatar;
  }
  const row = await q(T("profiles").update(fields).eq("id", user.id).select().single());
  if (b.theme === undefined) await audit(null, user.id, "Updated profile", "Profile");
  return { ok: true, user: publicUser(row) };
});

on("POST", "/api/projects", async ({ user, body }) => {
  const name = String(body.name || "").trim();
  if (!name) fail(400, "Project name is required");
  const id = uid("p");
  await q(
    T("projects").insert({
      id,
      name: name.slice(0, 80),
      description: String(body.description || "").slice(0, 400),
      owner_id: user.id,
      org_id: String(body.orgId || "").slice(0, 64) || null,
    }),
  );
  await q(
    T("members").insert({
      id: uid("m"),
      project_id: id,
      user_id: user.id,
      role: "Project Manager",
    }),
  );
  await q(T("rules").insert({ project_id: id, data: defaultRules() }));
  await audit(id, user.id, "Created project", name);
  return { ok: true, id };
});

on("PATCH", "/api/projects/:pid", async ({ user, params: { pid }, body: b }) => {
  await needAny(
    ["manage_settings", "manage_members"],
    pid,
    user.id,
    "Your role cannot change project settings",
  );
  const fields = {};
  if (b.name !== undefined) {
    const name = String(b.name).trim().slice(0, 80);
    if (!name) fail(400, "Project name cannot be empty");
    fields.name = name;
  }
  if (b.description !== undefined) fields.description = String(b.description).slice(0, 400);
  if (b.orgId !== undefined) fields.org_id = String(b.orgId || "").slice(0, 64) || null;
  if (b.prefix !== undefined) {
    const prefix = String(b.prefix)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    if (prefix.length < 2) fail(400, "Reference prefix needs at least 2 letters or numbers");
    fields.prefix = prefix;
  }
  if (!Object.keys(fields).length) fail(400, "Nothing to update");
  const row = await q(T("projects").update(fields).eq("id", pid).select().single());
  await audit(pid, user.id, "Updated project settings", row.name);
  return {
    ok: true,
    project: {
      id: row.id,
      name: row.name,
      description: row.description,
      prefix: row.prefix,
      ownerId: row.owner_id,
    },
  };
});

on("POST", "/api/projects/:pid/transfer", async ({ user, params: { pid }, body }) => {
  const me = await memberOf(pid, user.id);
  if (!me || !(await ownsProject(pid, user.id)))
    fail(403, "Only the project Owner can transfer ownership");
  const targetId = String(body.userId || "");
  if (!targetId || targetId === user.id)
    fail(400, "Pick a different member to transfer ownership to");
  const target = await memberOf(pid, targetId);
  if (!target) fail(400, "That user is not an active member of this project");
  await q(T("projects").update({ owner_id: targetId }).eq("id", pid));
  await q(T("members").update({ role: "Owner", custom_role: "" }).eq("id", target.id));
  await q(T("members").update({ role: "Project Manager", custom_role: "" }).eq("id", me.id));
  await audit(pid, user.id, "Transferred ownership to " + (await userName(targetId)), "Project");
  await notify(
    targetId,
    `${await userName(user.id)} made you the Owner of this project`,
    null,
    "status",
  );
  return { ok: true };
});

on("POST", "/api/projects/:pid/invite", async ({ user, profile, params: { pid }, body, url }) => {
  await need("manage_members", pid, user.id, "Your role cannot manage members");
  const access = accessOf(await rulesFor(pid));
  const role = String(body.role || "Developer");
  if (role === "Owner" && !(await ownsProject(pid, user.id)))
    fail(
      403,
      "Only the project Owner can invite someone as Owner - invite as another role, then transfer ownership",
    );
  if (!(await roleExists(pid, role))) fail(400, "Unknown role");

  // A join link is not tied to an email: anyone signed in who opens it joins as
  // the chosen role. Only offered when the project manager picked the link policy.
  if (body.openLink === true) {
    if (access.joinPolicy !== "link")
      fail(
        403,
        "This project is set to " +
          JOIN_POLICY_LABELS[access.joinPolicy] +
          '. Change "How people join" in Project settings to allow join links.',
      );
    const token = crypto.randomBytes(12).toString("base64url");
    await q(
      T("invites").insert({
        id: uid("iv"),
        project_id: pid,
        email: "",
        role,
        token,
        expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
        invited_by: user.id,
      }),
    );
    await audit(pid, user.id, `Created a join link (${role})`, "Members");
    return {
      ok: true,
      token,
      link: `/invite/${token}`,
      kind: "join-link",
      joinPolicy: access.joinPolicy,
    };
  }

  const email = String(body.email || "")
    .toLowerCase()
    .trim();
  if (!EMAIL_OK(email)) fail(400, "Enter a valid email");
  const token = crypto.randomBytes(12).toString("base64url");
  // An invite is bound to the token, not to an arbitrary email: the link holder
  // proves they control the mailbox by signing in with it. The email on the
  // invite is a label (and the recipient of the mail if a mailer is configured).
  await q(
    T("invites").insert({
      id: uid("iv"),
      project_id: pid,
      email,
      role,
      token,
      expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
      invited_by: user.id,
    }),
  );
  await audit(pid, user.id, `Invited ${email} as ${role}`, "Members");

  const proj = await one(T("projects").select("name").eq("id", pid));
  const base = baseUrlOf(url);
  const link = `${base}/invite/${token}`;
  let emailed = false;
  if (mailConfigured() && body.sendEmail !== false) {
    const inviter = profile?.name || user.email || "A teammate";
    const res = await sendMail({
      to: email,
      subject: `${inviter} invited you to ${proj?.name || "a Mitigo project"}`,
      text:
        `${inviter} invited you to collaborate on ${proj?.name || "a Mitigo project"} as ${role}.\n\n` +
        `Open this link and sign in with ${email}:\n${link}\n\n` +
        "The link expires in 7 days.",
      html:
        `<p>${inviter} invited you to collaborate on <b>${proj?.name || "a Mitigo project"}</b> as <b>${role}</b>.</p>` +
        `<p><a href="${link}">Accept the invite</a> and sign in with ${email}. The link expires in 7 days.</p>`,
    }).catch(() => ({ skipped: true }));
    emailed = !!res?.ok;
  }
  return { ok: true, token, link: `/invite/${token}`, emailed, mailerConfigured: mailConfigured() };
});

on(
  "GET",
  "/api/public/invite/:token",
  async ({ params }) => {
    let inv = null;
    try {
      inv = await one(
        T("invites")
          .select("*")
          .eq("token", String(params.token || "")),
      );
    } catch {
      // Do not report a database outage as a bad link: a reviewer who sees
      // "invalid link" will ask for a new one instead of the admin fixing the DB.
      fail(
        503,
        "The invite service is temporarily unavailable - the database could not be reached. Ask the project manager for a new link or try again shortly.",
      );
    }
    if (!inv || inv.status !== "pending")
      fail(404, "This invite link is invalid, already used or revoked");
    if (new Date(inv.expires_at) < new Date())
      fail(410, "This invite link has expired - ask a project manager for a new one");
    const proj = await one(T("projects").select("name,description").eq("id", inv.project_id)).catch(
      () => null,
    );
    return {
      ok: true,
      kind: inv.email ? "invite" : "link",
      project: proj ? { name: proj.name, description: proj.description || "" } : null,
      role: inv.role,
      email: inv.email || "",
      expiresAt: inv.expires_at,
    };
  },
  { public: true },
);

on("POST", "/api/invites/:id/approve", async ({ user, params }) => {
  const m = await one(T("members").select("*").eq("id", params.id));
  if (!m) fail(404, "Join request not found");
  await need("manage_members", m.project_id, user.id, "Your role cannot manage members");
  if (m.status !== "requested") fail(400, "That is not a pending join request");
  await q(T("members").update({ status: "active" }).eq("id", m.id));
  const proj = await one(T("projects").select("name").eq("id", m.project_id));
  await notify(
    m.user_id,
    `Your request to join ${proj?.name || "the project"} was approved`,
    null,
    "invite",
  );
  await audit(m.project_id, user.id, "Approved a join request", "Members");
  return { ok: true };
});

on("POST", "/api/invites/:id/reject", async ({ user, params }) => {
  const m = await one(T("members").select("*").eq("id", params.id));
  if (!m) fail(404, "Join request not found");
  await need("manage_members", m.project_id, user.id, "Your role cannot manage members");
  if (m.status !== "requested") fail(400, "That is not a pending join request");
  await q(T("members").update({ status: "rejected" }).eq("id", m.id));
  await audit(m.project_id, user.id, "Rejected a join request", "Members");
  return { ok: true };
});

on("POST", "/api/invites/accept", async ({ user, profile, body }) => {
  const token = String(body.token || "");
  const inv = token
    ? await one(T("invites").select("*").eq("token", token).eq("status", "pending"))
    : null;
  if (!inv) fail(400, "This invite is invalid or already used");
  if (new Date(inv.expires_at) < new Date()) fail(400, "This invite has expired");

  // Who may use the link:
  //   * an invite sent to an email - that same email (proves they own the mailbox)
  //   * a join link (no email on it) - anyone signed in, and only while the project
  //     still allows link joins
  const signedInEmail = String(user.email || "").toLowerCase();
  if (inv.email) {
    if (String(inv.email).toLowerCase() !== signedInEmail)
      fail(403, `This invite was sent to ${inv.email}. Sign in with that address to accept it.`);
  } else {
    const access = accessOf(await rulesFor(inv.project_id));
    if (access.joinPolicy !== "link")
      fail(
        403,
        `This project is set to ${JOIN_POLICY_LABELS[access.joinPolicy]}. Ask a project manager for an invite or to change the join setting.`,
      );
  }

  // A row may already exist for this account in a non-member state: a rejected
  // or declined request, or a suspended seat. memberOf() only matches 'active',
  // so checking that alone would skip the upsert and leave the invite consumed
  // without granting membership. Upsert whenever the seat is not active, so a
  // fresh invite always takes effect (it also resets role from the fresh invite).
  if (!(await memberOf(inv.project_id, user.id)))
    await q(
      T("members").upsert(
        {
          id: uid("m"),
          project_id: inv.project_id,
          user_id: user.id,
          role: inv.role,
          status: "active",
        },
        { onConflict: "project_id,user_id" },
      ),
    );
  await q(T("invites").update({ status: "accepted" }).eq("id", inv.id));
  const proj = await one(T("projects").select("name").eq("id", inv.project_id));
  await notifyMany(
    (await managersOf(inv.project_id)).map((userId) => ({
      userId,
      text: `${profile.name} accepted your invite to ${proj?.name}`,
      kind: "invite",
    })),
  );
  await audit(inv.project_id, user.id, "Accepted invite", "Members");
  return { ok: true, projectId: inv.project_id };
});

on("GET", "/api/projects/:pid/join", async ({ user, profile, params: { pid } }) => {
  const proj = await one(T("projects").select("name,description").eq("id", pid)).catch(() => null);
  if (!proj) fail(404, "Project not found");
  const access = accessOf(await rulesFor(pid));
  const mine = await one(
    T("members").select("*").eq("project_id", pid).eq("user_id", user.id),
  ).catch(() => null);

  // A member (or someone with a pending/rejected request row) may see the
  // project's identity. Anyone else only when the access rules already let
  // them see it, or when the project is open to join requests - they need to
  // know what they are asking to join. Everything else (invite-only, private
  // or Confidential) must not confirm a project id: the name and description
  // are the confidential part, and any signed-in account could read them by
  // guessing an id.
  const canSee =
    !!mine || canViewNonMember(access, { signedIn: true }) || access.joinPolicy !== "invite";
  if (!canSee) {
    return {
      ok: true,
      project: { id: pid, name: "", description: "" },
      joinPolicy: "invite",
      status: "none",
      hidden: true,
    };
  }
  return {
    ok: true,
    project: { id: pid, name: proj.name, description: proj.description || "" },
    joinPolicy: access.joinPolicy,
    status: mine?.status || "none",
  };
});

on("POST", "/api/projects/:pid/join", async ({ user, profile, params: { pid } }) => {
  const access = accessOf(await rulesFor(pid));
  const proj = await one(T("projects").select("name").eq("id", pid)).catch(() => null);
  if (!proj) fail(404, "Project not found");
  if (await memberOf(pid, user.id)) return { ok: true, status: "member", projectId: pid };

  // A suspended seat is a manager decision, not a gap in the join policy: the
  // account must never re-admit itself by hitting this endpoint. Same for an
  // Owner-role seat that was suspended - promoting straight back would be a
  // privilege escalation. Suspension is only lifted by a manager via PATCH
  // /api/members/:id (or a fresh invite).
  const existing = await one(
    T("members").select("*").eq("project_id", pid).eq("user_id", user.id),
  ).catch(() => null);
  if (existing?.status === "suspended")
    fail(
      403,
      "Your access to this project was suspended by a manager. Ask a project manager to reactivate your seat.",
    );

  if (access.joinPolicy === "invite")
    fail(403, "This project is invite only - ask a project manager to send you an invite link.");

  if (access.joinPolicy === "link") {
    await q(
      T("members").upsert(
        { id: uid("m"), project_id: pid, user_id: user.id, role: "Developer", status: "active" },
        { onConflict: "project_id,user_id" },
      ),
    );
    await notifyMany(
      (await managersOf(pid)).map((userId) => ({
        userId,
        text: `${profile.name} joined ${proj.name} with the join link`,
        kind: "invite",
      })),
    );
    await audit(pid, user.id, "Joined with the join link", "Members");
    return { ok: true, status: "member", projectId: pid };
  }

  // request: queue a row a manager approves or rejects; it grants nothing yet.
  const pendingRow = existing;
  if (pendingRow?.status === "requested") return { ok: true, status: "requested", projectId: pid };
  // A rejected request is a manager's answer; do not let the same account flip
  // it back to requested by calling join again. Only a fresh invite re-opens it.
  if (pendingRow?.status === "rejected")
    fail(403, "Your earlier request to join was declined - ask a project manager for an invite.");
  if (pendingRow)
    await q(
      T("members").update({ status: "requested", role: "Developer" }).eq("id", pendingRow.id),
    );
  else
    await q(
      T("members").insert({
        id: uid("m"),
        project_id: pid,
        user_id: user.id,
        role: "Developer",
        status: "requested",
      }),
    );
  await notifyMany(
    (await managersOf(pid)).map((userId) => ({
      userId,
      text: `${profile.name} asked to join ${proj.name}`,
      kind: "invite",
    })),
  );
  await audit(pid, user.id, "Requested to join", "Members");
  return { ok: true, status: "requested", projectId: pid };
});

on("POST", "/api/invites/:id/decline", async ({ user, params }) => {
  const inv = await one(T("invites").select("*").eq("id", params.id));
  if (!inv) fail(404, "Invite not found");
  const sameEmail =
    inv.email && String(inv.email).toLowerCase() === String(user.email || "").toLowerCase();
  if (!sameEmail && !(await can("manage_members", inv.project_id, user.id)))
    fail(403, "This invite is not yours");
  await q(T("invites").update({ status: "declined" }).eq("id", inv.id));
  await audit(inv.project_id, user.id, "Declined an invite", "Members");
  return { ok: true };
});
on("DELETE", "/api/invites/:id", async ({ user, params }) => {
  const inv = await one(T("invites").select("*").eq("id", params.id));
  if (!inv) fail(404, "Invite not found");
  await need("manage_members", inv.project_id, user.id, "Your role cannot manage members");
  await q(T("invites").update({ status: "revoked" }).eq("id", inv.id));
  await audit(
    inv.project_id,
    user.id,
    inv.email ? "Revoked invite for " + inv.email : "Revoked a join link",
    "Members",
  );
  return { ok: true };
});

const memberForManager = async (id, userId) => {
  const m = await one(T("members").select("*").eq("id", id));
  if (!m) fail(404, "Member not found");
  await need("manage_members", m.project_id, userId, "Your role cannot manage members");

  if (m.status === "requested")
    fail(400, "That row is a pending join request - use Approve or Reject instead");
  const caller = await memberOf(m.project_id, userId);
  if (m.role === "Owner" && caller?.role !== "Owner" && !(await ownsProject(m.project_id, userId)))
    fail(403, "Only the project Owner can change an Owner member - use Transfer ownership instead");
  return m;
};
// A member is an owner of record when they hold the Owner role or they created
// the project (projects.owner_id). The creator's seat is Project Manager, so
// role alone would leave the last-owner guards blind to them.
const isOwnerOfRecord = async (pid, m) => {
  if (!m) return false;
  if (m.role === "Owner") return true;
  const proj = await one(T("projects").select("owner_id").eq("id", pid)).catch(() => null);
  return !!proj && proj.owner_id === m.user_id;
};
const hasOtherOwner = async (pid, excludeId) => {
  const rows = await q(
    T("members").select("*").eq("project_id", pid).eq("status", "active").neq("id", excludeId),
  );
  for (const r of rows) if (await isOwnerOfRecord(pid, r)) return true;
  return false;
};
on("PATCH", "/api/members/:id", async ({ user, params, body }) => {
  const m = await memberForManager(params.id, user.id);

  if (body.role === "Owner" && !(await ownsProject(m.project_id, user.id)))
    fail(403, "Only the project Owner can grant the Owner role - use Transfer ownership instead");
  const fields = {};
  let action = "";
  if (body.status !== undefined) {
    if (!["active", "suspended"].includes(body.status))
      fail(400, "Status must be active or suspended");
    if (body.status === "suspended" && m.user_id === user.id)
      fail(400, "You cannot suspend yourself - ask another manager");
    if (
      body.status === "suspended" &&
      (await isOwnerOfRecord(m.project_id, m)) &&
      !(await hasOtherOwner(m.project_id, m.id))
    )
      fail(400, "This is the last active Owner - transfer ownership first");
    fields.status = body.status;
    action = body.status === "suspended" ? "Suspended member" : "Reactivated member";
  }
  if (body.role !== undefined) {
    const role = String(body.role);
    if (role === "custom") {
      const name = String(body.customRole || "");
      if (
        !(await one(T("custom_roles").select("id").eq("project_id", m.project_id).eq("name", name)))
      )
        fail(400, "Unknown custom role");
      fields.role = "custom";
      fields.custom_role = name;
    } else if (ROLE_PERMS[role]) {
      if (
        (await isOwnerOfRecord(m.project_id, m)) &&
        role !== "Owner" &&
        !(await hasOtherOwner(m.project_id, m.id))
      )
        fail(400, "This is the last Owner - transfer ownership first");
      fields.role = role;
      fields.custom_role = "";
    } else fail(400, "Unknown role");
    action = "Changed role to " + (role === "custom" ? String(body.customRole || "custom") : role);
  }
  if (!Object.keys(fields).length) fail(400, "Nothing to update");
  await q(T("members").update(fields).eq("id", m.id));
  await audit(m.project_id, user.id, action, await userName(m.user_id));
  return { ok: true };
});
on("DELETE", "/api/members/:id", async ({ user, params }) => {
  const m = await memberForManager(params.id, user.id);
  if ((await isOwnerOfRecord(m.project_id, m)) && !(await hasOtherOwner(m.project_id, m.id)))
    fail(400, "This is the last Owner - transfer ownership before removing them");
  await q(T("members").delete().eq("id", m.id));
  await audit(m.project_id, user.id, "Removed member", await userName(m.user_id));
  return { ok: true };
});
on("POST", "/api/projects/:pid/roles", async ({ user, params: { pid }, body }) => {
  await need("manage_members", pid, user.id, "Your role cannot manage roles");
  const name = String(body.name || "")
    .trim()
    .slice(0, 40);
  const perms = Array.isArray(body.perms) ? body.perms.filter((p) => PERMS.includes(p)) : [];
  if (!name) fail(400, "Role name required");
  if (!perms.includes("view")) fail(400, "Custom roles must include View");
  await q(T("custom_roles").insert({ id: uid("cr"), project_id: pid, name, perms }));
  await audit(pid, user.id, "Created custom role " + name, "Roles");
  return { ok: true };
});
on("PATCH", "/api/projects/:pid/roles/:id", async ({ user, params: { pid, id }, body }) => {
  await need("manage_members", pid, user.id, "Your role cannot manage roles");
  const role = await one(T("custom_roles").select("*").eq("id", id).eq("project_id", pid));
  if (!role) fail(404, "Custom role not found");
  const fields = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 40);
    if (!name) fail(400, "Role name required");
    fields.name = name;
  }
  if (body.perms !== undefined) {
    const perms = Array.isArray(body.perms) ? body.perms.filter((p) => PERMS.includes(p)) : [];
    if (!perms.includes("view")) fail(400, "Custom roles must include View");
    fields.perms = perms;
  }
  if (!Object.keys(fields).length) fail(400, "Nothing to update");
  await q(T("custom_roles").update(fields).eq("id", id));
  if (fields.name && fields.name !== role.name)
    await q(
      T("members")
        .update({ custom_role: fields.name })
        .eq("project_id", pid)
        .eq("custom_role", role.name),
    );
  await audit(pid, user.id, "Updated custom role " + (fields.name || role.name), "Roles");
  return { ok: true };
});
on("DELETE", "/api/projects/:pid/roles/:id", async ({ user, params: { pid, id } }) => {
  await need("manage_members", pid, user.id, "Your role cannot manage roles");
  const role = await one(T("custom_roles").select("*").eq("id", id).eq("project_id", pid));
  if (!role) fail(404, "Custom role not found");
  const inUse = await q(
    T("members")
      .select("id")
      .eq("project_id", pid)
      .eq("role", "custom")
      .eq("custom_role", role.name),
  );
  if (inUse.length) fail(400, `Role is used by ${inUse.length} member(s) - reassign them first`);
  await q(T("custom_roles").delete().eq("id", id));
  await audit(pid, user.id, "Deleted custom role " + role.name, "Roles");
  return { ok: true };
});

on("GET", "/api/projects/:pid/audit", async ({ user, params: { pid } }) => {
  await needAny(
    ["view_audit", "export"],
    pid,
    user.id,
    "Your role cannot view the audit log for this project",
  );
  const rows = await all(() =>
    T("audit")
      .select("*")
      .eq("project_id", pid)
      .order("created_at", { ascending: false })
      .order("id"),
  );
  return {
    audit: rows.map((a) => ({
      at: a.created_at,
      who: a.who,
      action: a.action,
      item: a.item,
      projectId: a.project_id,
    })),
  };
});

on("GET", "/api/audit", async ({ user, url }) => {
  const mine = await q(
    T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
  );
  let pids = [...new Set(mine.map((m) => m.project_id))];

  const allowed = [];
  for (const pid of pids)
    if ((await permsOf(pid, user.id)).some((p) => p === "view_audit" || p === "export"))
      allowed.push(pid);
  const only = url?.searchParams.get("projectId");
  if (only) {
    if (!pids.includes(only)) fail(403, "Not a member of this project");
    if (!allowed.includes(only)) fail(403, "Your role cannot view the audit log for this project");
    pids = [only];
  } else pids = allowed;
  if (!pids.length) return { audit: [], total: 0 };
  const limit = Math.min(10000, Math.max(1, Number(url?.searchParams.get("limit")) || 2000));
  const offset = Math.max(0, Number(url?.searchParams.get("offset")) || 0);
  const rows = await q(
    T("audit")
      .select("*")
      .in("project_id", pids)
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + limit - 1),
  );
  return {
    audit: rows.map((a) => ({
      at: a.created_at,
      who: a.who,
      action: a.action,
      item: a.item,
      projectId: a.project_id,
    })),
    total: rows.length,
  };
});

const assertAssetOwner = async (pid, ownerId) => {
  const oid = String(ownerId || "");
  if (!oid) return "";
  if (!(await memberOf(pid, oid))) fail(400, "Asset owner must be a member of this project");
  return oid;
};
on("POST", "/api/projects/:pid/assets", async ({ user, params: { pid }, body: b }) => {
  await need("manage_assets", pid, user.id, "Your role cannot manage assets");
  const name = String(b.name || "")
    .trim()
    .slice(0, 80);
  if (!name) fail(400, "Asset name is required");
  const ownerId = await assertAssetOwner(pid, b.ownerId);
  const id = uid("a");
  await q(
    T("assets").insert({
      id,
      project_id: pid,
      parent_id: b.parentId || null,
      name,
      type: String(b.type || "Other"),
      url: String(b.url || "").slice(0, 200),
      env: String(b.env || "Production"),
      owner_id: ownerId,
      criticality: String(b.criticality || "Medium"),
      stack: String(b.stack || ""),
      scope: String(b.scope || ""),
      creds: encrypt(String(b.creds || "")),
    }),
  );
  await audit(pid, user.id, "Created asset " + name, "Assets");
  return { ok: true, id };
});
const assetForManager = async (id, userId) => {
  const a = await one(T("assets").select("*").eq("id", id));
  if (!a) fail(404, "Asset not found");
  await need("manage_assets", a.project_id, userId, "Your role cannot manage assets");
  return a;
};
on("PATCH", "/api/assets/:id", async ({ user, params, body: b }) => {
  const a = await assetForManager(params.id, user.id);
  const ownerId =
    b.ownerId !== undefined ? await assertAssetOwner(a.project_id, b.ownerId) : a.owner_id;
  await q(
    T("assets")
      .update({
        name: String(b.name || a.name)
          .trim()
          .slice(0, 80),
        type: String(b.type || a.type),
        url: String(b.url ?? a.url).slice(0, 200),
        env: String(b.env || a.env),
        owner_id: ownerId,
        criticality: String(b.criticality || a.criticality),
        stack: String(b.stack ?? a.stack),
        scope: String(b.scope ?? a.scope),
        creds: b.creds !== undefined ? encrypt(String(b.creds)) : a.creds,
      })
      .eq("id", a.id),
  );
  await audit(a.project_id, user.id, "Updated asset", String(b.name || a.name));
  return { ok: true };
});
on("DELETE", "/api/assets/:id", async ({ user, params }) => {
  const a = await assetForManager(params.id, user.id);
  await q(T("assets").delete().eq("project_id", a.project_id).eq("parent_id", a.id));
  await q(T("assets").delete().eq("id", a.id));
  await audit(a.project_id, user.id, "Deleted asset", a.name);
  return { ok: true };
});

const history = (r, status, who) =>
  q(
    T("report_history").insert({
      id: uid("h"),
      project_id: r.project_id,
      report_id: r.id,
      status,
      who,
    }),
  );

on("POST", "/api/projects/:pid/reports", async ({ user, params: { pid }, body: b }) => {
  // Daily per-person cap: a rolling 24 hour window over the reports this
  // account created (drafts included). Accounts on the allowlist are exempt.
  const caps = abuseCaps(process.env);
  const allowRaw = `${process.env["MITIGO_REPORT_CAP_ALLOWLIST"] || ""} ${process.env["MITIGO_SIGNUP_ALLOWLIST"] || ""}`;
  if (!allowlistedEmail(user.email, allowRaw)) {
    const mine = await q(
      T("reports")
        .select("id")
        .eq("reporter_id", user.id)
        .gte("created_at", abuseWindowStart(Date.now(), caps.windowMs)),
    ).catch(() => []);
    if (capReached((mine || []).length, caps.dailyReportsPerUser))
      fail(429, reportCapMessage(caps.windowMs));
  }
  const perms = await permsOf(pid, user.id);
  if (!perms.includes("view")) fail(403, "Not a member of this project");
  const rules = await rulesFor(pid);
  const draft = !!b.draft;
  if (draft && rules.allowDrafts === false)
    fail(403, "Drafts are turned off in this project's settings - submit the report directly");
  if (!perms.includes("create_report") && !draft) fail(403, "Your role cannot create reports");
  const details = sanitizeDetails(b.details);
  // External PoC links (Google Drive / OneDrive) are validated against a small
  // host allowlist. The server never fetches the link, so there is no SSRF
  // surface and the bytes stay on the reporter's own drive.
  const pocLinks =
    b.details && b.details.pocLinks !== undefined
      ? normalizePocLinks(b.details.pocLinks)
      : { ok: true, value: details.pocLinks, links: pocLinkList(details.pocLinks) };
  if (!pocLinks.ok) fail(400, pocLinks.error);
  details.pocLinks = pocLinks.value;
  const keys = {
    "Title required": "title",
    "Impact required": "impact",
    "Steps required": "steps",
    "PoC required": "poc",
    "Remediation required": "remediation",
    "CVE required": "cve",
    "References required": "refs",
    "Endpoint required": "endpoint",
    "CVSS required": "cvss",
  };
  const missing = rules.required
    .filter((x) => keys[x] && !String(b[keys[x]] || "").trim())
    .map((x) => x.replace(" required", ""));
  if (
    (rules.required || []).includes("Affected versions required") &&
    !details.affectedVersions.trim()
  )
    missing.push("Affected versions");
  if (!draft)
    for (const cf of rules.customFields || []) {
      if (cf.required && !String(details.custom[cf.key] || "").trim())
        missing.push(cf.label || cf.key);
    }
  if (!draft && missing.length) fail(400, "Required fields missing: " + missing.join(", "));
  let severity = SEVS.includes(b.severity) ? b.severity : "Medium";
  if (!draft && rules.severityFromCvss) {
    const sc = Number(b.cvss);
    if (Number.isFinite(sc) && sc >= 0 && sc <= 10) severity = severityOf(sc);
  }
  if (!draft && rules.whoCanReport === "Pentesters") {
    const m = await memberOf(pid, user.id);
    const pentLike =
      ["Pentester", "Security Lead", "Project Manager", "Owner"].includes(m?.role) ||
      (m?.role === "custom" && perms.includes("edit_report"));
    if (!pentLike)
      fail(
        403,
        "Project rules: only pentesters can submit reports here (drafts are still allowed)",
      );
  }
  let assignee = b.assigneeId || "";
  if (!assignee && rules.autoAssign === "Asset owner" && b.assetId) {
    const a = await one(T("assets").select("owner_id").eq("id", b.assetId).eq("project_id", pid));
    assignee = a?.owner_id || "";
  }
  if (!assignee && rules.autoAssign === "Project Manager") {
    const mgrs = await managersOf(pid);
    assignee = mgrs[0] || "";
  }
  if (
    !assignee &&
    rules.admin?.defaultAssigneeId &&
    (await memberOf(pid, rules.admin.defaultAssigneeId))
  )
    assignee = rules.admin.defaultAssigneeId;
  if (!assignee && Array.isArray(rules.autoAssignRules)) {
    for (const rule of rules.autoAssignRules) {
      if (rule.severity && rule.severity !== severity) continue;
      if (rule.type && rule.type !== (b.type || "")) continue;
      if (rule.userId && (await memberOf(pid, rule.userId))) {
        assignee = rule.userId;
        break;
      }
    }
  }
  if (assignee && !(await memberOf(pid, assignee))) assignee = "";
  const project = await one(T("projects").select("prefix").eq("id", pid));
  const id = uid("r");
  const status = draft ? "Draft" : "Reported";
  let refId;
  for (let attempt = 0; ; attempt++) {
    const last = await one(
      T("reports").select("seq").eq("project_id", pid).order("seq", { ascending: false }),
    );
    const seq = (last?.seq || 0) + 1;
    refId = project.prefix + "-" + String(seq).padStart(4, "0");
    const s = (v) => String(v || "");
    const { error } = await T("reports").insert({
      id,
      project_id: pid,
      ref_id: refId,
      seq,
      title: s(b.title).trim().slice(0, 140),
      asset_id: s(b.assetId),
      endpoint: s(b.endpoint),
      type: s(b.type),
      cwe: s(b.cwe),
      owasp: s(b.owasp),
      cve: s(b.cve),
      cvss: s(b.cvss),
      cvss_version: s(b.cvssVersion) || "3.1",
      cvss_vector: s(b.cvssVector),
      severity,
      status,
      description: packDetails(s(b.description), details),
      impact: s(b.impact),
      steps: s(b.steps),
      poc: s(b.poc),
      remediation: s(b.remediation),
      refs: s(b.refs),
      tags: s(b.tags),
      reporter_id: user.id,
      assignee_id: assignee,
      discovery_date: b.discoveryDate || null,
      due_date: b.dueDate || null,
    });
    if (!error) break;
    if (error.code !== "23505" || attempt > 2) throw error;
  }
  await history({ id, project_id: pid }, status, user.id);
  await audit(pid, user.id, draft ? "Saved draft" : "Created report", refId);
  if (!draft)
    void fireWebhooks(pid, "report created", {
      refId,
      title: String(b.title || ""),
      severity,
      status,
    });
  if (!draft) {
    const title = String(b.title || "").slice(0, 60);
    const list = (await projectMembers(pid))
      .filter((m) => m.user_id !== user.id)
      .map((m) => ({
        userId: m.user_id,
        text: `New ${severity} finding ${refId}: ${title}`,
        reportId: id,
        kind: "status",
      }));
    if (assignee && assignee !== user.id)
      list.push({
        userId: assignee,
        text: `${refId} reported: ${title}`,
        reportId: id,
        kind: "assignment",
      });
    await notifyMany(list);
  }
  return { ok: true, id, refId };
});

async function loadReport(
  ref,
  userId,
  permNeeded = "view",
  { includeDeleted = false, projectId = null } = {},
) {
  // The internal row id is unique across every project, so try it first. A
  // reference (MTG-0001) is only unique inside one project: two projects both
  // hand out MTG-0001 by default.
  let rows = await q(T("reports").select("*").eq("id", ref));
  if (!rows.length) rows = await q(T("reports").select("*").eq("ref_id", ref));
  if (!rows.length) fail(404, "Report not found");
  // An API key is bound to one project, so its ref lookups are pinned there
  // and can never resolve to another tenant's report.
  if (projectId) rows = rows.filter((r) => r.project_id === projectId);
  if (!rows.length) fail(404, "Report not found in your projects");
  // Keep only the rows the caller can actually see. A reference shared by two
  // of the caller's own projects used to resolve to whichever row the database
  // returned first, so an edit or comment could land on the wrong project's
  // report. Now the reference is only usable when it is unambiguous.
  const visible = [];
  for (const r of rows) {
    if (r.deleted_at && !includeDeleted) continue;
    const perms = await permsOf(r.project_id, userId);
    if (!perms.includes("view")) continue;
    visible.push({ r, perms });
  }
  if (!visible.length) fail(404, "Report not found in your projects");
  if (visible.length > 1) {
    fail(
      409,
      `Reference ${ref} exists in more than one of your projects - open the report from its project, or use the report id (${visible.map((v) => v.r.id).join(" or ")})`,
    );
  }
  const { r, perms } = visible[0];
  if (!perms.includes(permNeeded)) fail(403, `Your role cannot do this (needs ${permNeeded})`);
  return r;
}

on("PATCH", "/api/reports/:ref", async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, "edit_report", { projectId: user.keyProject });
  const columns = {
    title: "title",
    assetId: "asset_id",
    endpoint: "endpoint",
    type: "type",
    cwe: "cwe",
    owasp: "owasp",
    cve: "cve",
    cvss: "cvss",
    cvssVersion: "cvss_version",
    cvssVector: "cvss_vector",
    description: "description",
    impact: "impact",
    steps: "steps",
    poc: "poc",
    remediation: "remediation",
    refs: "refs",
    tags: "tags",
    discoveryDate: "discovery_date",
    dueDate: "due_date",
    commentsDisabled: "comments_disabled",
    scope: "scope",
  };
  const fields = {};
  for (const [key, col] of Object.entries(columns))
    if (b[key] !== undefined) fields[col] = String(b[key]).slice(0, key === "title" ? 140 : 4000);

  if (b.details !== undefined) {
    const base =
      fields.description !== undefined ? fields.description : parseDetails(r.description).clean;
    // The PoC link field rides in the details block. Validate the host allowlist
    // before packing, and when an edit does not mention pocLinks keep the links
    // the report already has instead of dropping them.
    const current = parseDetails(r.description).details;
    const merged = { ...current, ...b.details };
    if (b.details.pocLinks === undefined) merged.pocLinks = current.pocLinks || "";
    const links = normalizePocLinks(merged.pocLinks || "");
    if (!links.ok) fail(400, links.error);
    merged.pocLinks = links.value;
    fields.description = packDetails(base, merged);
  }
  if (SEVS.includes(b.severity)) fields.severity = b.severity;
  if (Object.keys(fields).length) await q(T("reports").update(fields).eq("id", r.id));
  await touchReport(r.id, user.id);
  await audit(r.project_id, user.id, "Updated report", r.ref_id);
  return { ok: true };
});

on("POST", "/api/reports/:ref/comments", async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  try {
    const rr = await one(
      T("reports").select("comments_disabled,assignee_id,reporter_id,title").eq("id", r.id),
    );
    if (rr?.comments_disabled) fail(403, "Comments are disabled on this report");
  } catch (e) {
    if (e instanceof HttpError) throw e;
  }
  const text = String(body.text || "")
    .trim()
    .slice(0, 4000);
  const kind = body.kind === "note" ? "note" : "comment";
  if (!text) fail(400, "Comment text is required");
  const parentId = String(body.parentId || "").slice(0, 80);
  const mentions = String(body.text || "").match(/@([A-Za-z0-9_.-]+)/g) || [];
  await q(
    T("comments").insert({
      id: uid("c"),
      project_id: r.project_id,
      report_id: r.id,
      who: user.id,
      text,
      kind,
      parent_id: parentId || null,
      reactions: "[]",
    }),
  );
  await audit(
    r.project_id,
    user.id,
    (kind === "note" ? "Added internal note on " : "Commented on ") + r.ref_id,
    text.slice(0, 60),
  );
  const members = await projectMembers(r.project_id);
  const list = [];
  if (parentId) {
    const parent = await one(T("comments").select("*").eq("id", parentId)).catch(() => null);
    if (parent && parent.who && parent.who !== user.id)
      list.push({
        userId: parent.who,
        text: `${profile?.name || "Someone"} replied to your comment on ${r.ref_id}: ${text.slice(0, 50)}`,
        reportId: r.id,
        kind: "comment",
      });
  }
  // A reply also reaches the assignee and reporter, so the other side of the
  // conversation hears about it even when the parent author is someone else.
  if (parentId) {
    const others = [r.assignee_id, r.reporter_id].filter(
      (id) => id && id !== user.id && !list.some((x) => x.userId === id),
    );
    for (const uid2 of others)
      list.push({
        userId: uid2,
        text: `${profile?.name || "Someone"} replied on ${r.ref_id}: ${text.slice(0, 50)}`,
        reportId: r.id,
        kind: "comment",
      });
  }
  const memberProfiles = mentions.length
    ? await q(
        T("profiles")
          .select("id,name,email")
          .in(
            "id",
            members.map((m) => m.user_id),
          ),
      ).catch(() => [])
    : [];
  const nameById = Object.fromEntries(
    (memberProfiles || []).map((pr) => [pr.id, pr.name || pr.email || ""]),
  );
  for (const mText of mentions.slice(0, 10)) {
    const token = mText.slice(1).toLowerCase();
    const hit = members.find((m) => (nameById[m.user_id] || "").toLowerCase().includes(token));
    if (hit && hit.user_id !== user.id && !list.some((x) => x.userId === hit.user_id))
      list.push({
        userId: hit.user_id,
        text: `${profile?.name || "Someone"} mentioned you on ${r.ref_id}`,
        reportId: r.id,
        kind: "mention",
      });
  }
  if (!parentId && !mentions.length) {
    const targets = [r.assignee_id, r.reporter_id].filter(Boolean);
    for (const uid2 of targets)
      if (uid2 !== user.id && !list.some((x) => x.userId === uid2))
        list.push({
          userId: uid2,
          text: `${profile?.name || "Someone"} commented on ${r.ref_id}: ${text.slice(0, 50)}`,
          reportId: r.id,
          kind: "comment",
        });
  }
  await notifyMany(list);
  await notifyWatchers(
    r,
    user.id,
    `${profile?.name || "Someone"} commented on ${r.ref_id} (you watch it)`,
    "comment",
  );
  void fireWebhooks(r.project_id, "comment", {
    refId: r.ref_id,
    title: r.title,
    text: text.slice(0, 200),
    by: user.id,
  });
  return { ok: true };
});

on("POST", "/api/reports/:ref/comments/:cid/react", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const emoji = String(body.emoji || "");
  if (!isAllowedReaction(emoji)) fail(400, "Unsupported reaction");
  const c = await one(T("comments").select("*").eq("id", params.cid).eq("report_id", r.id));
  if (!c) fail(404, "Comment not found");
  const reactions = toggleReaction(c.reactions, user.id, emoji);
  await q(T("comments").update({ reactions }).eq("id", c.id));
  return { ok: true, reactions };
});

async function notifyWatchers(r, actorId, text, kind) {
  try {
    const [rows, prows] = await Promise.all([
      q(T("report_watchers").select("user_id").eq("report_id", r.id)).catch(() => []),
      q(T("project_watchers").select("user_id").eq("project_id", r.project_id)).catch(() => []),
    ]);
    const list = [
      ...new Set(
        [...(rows || []), ...(prows || [])]
          .map((x) => x.user_id)
          .filter((id) => id && id !== actorId && id !== r.assignee_id && id !== r.reporter_id),
      ),
    ];
    if (list.length)
      await notifyMany(list.map((userId) => ({ userId, text, reportId: r.id, kind })));
  } catch {}
}

const touchReport = async (id, who) => {
  try {
    await q(T("reports").update({ updated_by: who, updated_at: now() }).eq("id", id));
  } catch {}
};

async function setStatus(r, status, who) {
  const rules = await rulesFor(r.project_id);
  const needFields = Array.isArray(rules.requiredByStatus?.[status])
    ? rules.requiredByStatus[status]
    : [];
  if (needFields.length) {
    const fresh = (await one(T("reports").select("*").eq("id", r.id)).catch(() => null)) || r;
    const missing = [];
    for (const f of needFields) {
      if (f === "evidence") {
        let bytes = 0;
        try {
          bytes = (await q(T("files").select("size").eq("report_id", r.id))).reduce(
            (a, x) => a + (x.size || 0),
            0,
          );
        } catch {}
        if (!(bytes > 0) && !fresh.fix?.commit)
          missing.push("evidence (attach a file or add the fix commit)");
      } else if (f === "commit") {
        if (!String(fresh.fix?.commit || "").trim()) missing.push("commit/PR link");
      } else if (!String(fresh[f] || "").trim()) missing.push(f);
    }
    if (missing.length)
      fail(400, `Project rules require before moving to ${status}: ${missing.join(", ")}`);
  }
  await q(
    T("reports")
      .update({ status, closed_at: CLOSED_SET.includes(status) ? now() : null })
      .eq("id", r.id),
  );
  await touchReport(r.id, who);
  await history(r, status, who);
  await audit(r.project_id, who, "Changed status to " + status, r.ref_id);
  void fireWebhooks(r.project_id, status === "Closed" ? "closure" : "status change", {
    refId: r.ref_id,
    title: r.title,
    severity: r.severity,
    status,
    by: who,
  });
  if (rules.notifyStatus) {
    const list = [];
    if (r.assignee_id && r.assignee_id !== who)
      list.push({
        userId: r.assignee_id,
        text: `${await userName(who)} moved ${r.ref_id} to ${status}`,
        reportId: r.id,
        kind: "status",
      });
    if (r.reporter_id && r.reporter_id !== who && r.reporter_id !== r.assignee_id)
      list.push({
        userId: r.reporter_id,
        text: `${r.ref_id} is now ${status}`,
        reportId: r.id,
        kind: "status",
      });
    await notifyMany(list);
  }
  await notifyWatchers(
    r,
    who,
    `${await userName(who)} moved ${r.ref_id} to ${status} (you watch it)`,
    "status",
  );
}

on("POST", "/api/reports/:ref/fix", async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, "change_status", { projectId: user.keyProject });
  const rules = await rulesFor(r.project_id);
  const commit = String(body.commit || "");
  if (rules.commitRequired && !commit.trim())
    fail(400, "Project rules require a commit or PR link");
  if (rules.requireAssigneeBeforeFix && !r.assignee_id)
    fail(
      400,
      "Project rules: this finding has no assignee - assign someone before marking it fixed",
    );
  await q(
    T("reports")
      .update({ fix: { commit, notes: String(body.notes || ""), at: now(), by: user.id } })
      .eq("id", r.id),
  );
  await setStatus(r, "Fixed", user.id);
  if (r.reporter_id !== user.id)
    await notify(r.reporter_id, `${profile.name} marked ${r.ref_id} fixed`, r.id, "status");
  return { ok: true };
});

on("POST", "/api/reports/:ref/closure", async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, "change_status", { projectId: user.keyProject });
  const rules = await rulesFor(r.project_id);
  if (rules.retestMandatory && r.status !== "Fixed" && r.reval?.status !== "passed")
    fail(400, "Project rules require retest before closure");
  const evidence = String(body.evidence || "")
    .trim()
    .slice(0, 2000);
  if (r.severity === "Critical" && rules.criticalEvidenceMb > 0 && evidence.length < 20)
    fail(
      400,
      `Rules require at least ${rules.criticalEvidenceMb} MB of evidence for Critical findings before closure`,
    );
  const quorum = rules.approvalQuorum || 1;
  await q(
    T("reports")
      .update({ approvals: { needed: quorum, by: [], requestedAt: now(), requestedBy: user.id } })
      .eq("id", r.id),
  );
  await setStatus(r, "Closure Requested", user.id);
  await notifyMany(
    (await managersOf(r.project_id))
      .filter((id) => id !== user.id)
      .map((userId) => ({
        userId,
        text: `${profile.name} requested closure of ${r.ref_id}`,
        reportId: r.id,
        kind: "closure",
      })),
  );
  void fireWebhooks(r.project_id, "closure", {
    refId: r.ref_id,
    title: r.title,
    evidence: evidence.slice(0, 200),
    by: user.id,
  });
  return { ok: true, quorum };
});

on("POST", "/api/reports/:ref/revalidation", async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const rules = await rulesFor(r.project_id);
  const reason = String(body.reason || "");
  const note = String(body.note || "").trim();
  if (
    ![
      "Fix is deployed",
      "Cannot reproduce",
      "Severity looks wrong",
      "Closed issue needs another check",
    ].includes(reason)
  )
    fail(400, "Pick a valid reason");
  if (!note) fail(400, "Add a note for the pentester");
  if (
    rules.revalWho === "Developers only" &&
    !["Developer", "Project Manager", "Owner"].includes(
      (await memberOf(r.project_id, user.id))?.role,
    )
  )
    fail(403, "Project rules: only developers can request revalidation here");
  if (
    r.reval?.at &&
    rules.revalCooldownDays > 0 &&
    Date.now() - new Date(r.reval.at).getTime() < rules.revalCooldownDays * 864e5
  )
    fail(400, `Project rules allow one revalidation request every ${rules.revalCooldownDays} days`);
  await q(
    T("reports")
      .update({
        reval: {
          reason,
          note,
          build: String(body.build || ""),
          evidence: String(body.evidence || ""),
          at: now(),
          by: user.id,
          status: "waiting",
        },
      })
      .eq("id", r.id),
  );
  await setStatus(r, "Revalidation Requested", user.id);
  // The reporter and the managers are the people who can act on the request.
  const revalTargets = [
    ...new Set(
      [r.reporter_id, ...(await managersOf(r.project_id))].filter((id) => id && id !== user.id),
    ),
  ];
  await notifyMany(
    revalTargets.map((userId) => ({
      userId,
      text: `${profile.name} requested revalidation of ${r.ref_id} (${reason})`,
      reportId: r.id,
      kind: "reval",
    })),
  );
  return { ok: true };
});

on("POST", "/api/reports/:ref/reval-result", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "change_status", { projectId: user.keyProject });
  const passed = !!body.passed;
  const rules = await rulesFor(r.project_id);
  if (passed && rules.evidenceRequired && !String(body.evidence || "").trim() && !r.reval?.evidence)
    fail(400, "Project rules require retest evidence");
  const reval = {
    ...(r.reval || {}),
    status: passed ? "passed" : "failed",
    resultNote: String(body.evidence || ""),
    resultBy: user.id,
  };
  await q(T("reports").update({ reval }).eq("id", r.id));
  await setStatus(r, passed ? "Fixed" : "Reopened", user.id);
  if (reval.by && reval.by !== user.id)
    await notify(
      reval.by,
      `Revalidation ${reval.status} for ${r.ref_id}`,
      r.id,
      passed ? "status" : "sla",
    );
  await audit(r.project_id, user.id, `Revalidation ${reval.status}`, r.ref_id);
  return { ok: true };
});

on("POST", "/api/reports/:ref/approve", async ({ user, profile, params }) => {
  const r = await loadReport(params.ref, user.id, "approve_closure", {
    projectId: user.keyProject,
  });
  if (r.status !== "Closure Requested") fail(400, "This finding is not awaiting closure");
  const rules = await rulesFor(r.project_id);
  if (rules.preventSelfApprove && [r.assignee_id, r.reporter_id].includes(user.id))
    fail(
      403,
      "Project rules: the assignee or reporter cannot approve closure of their own finding - another approver must do it",
    );
  const approvals =
    r.approvals && !Array.isArray(r.approvals) && typeof r.approvals === "object"
      ? r.approvals
      : {};
  approvals.by = Array.isArray(approvals.by) ? approvals.by : [];
  if (!approvals.by.includes(user.id)) approvals.by.push(user.id);
  const needed = approvals.needed || rules.approvalQuorum || 1;
  approvals.needed = needed;
  await q(T("reports").update({ approvals }).eq("id", r.id));
  await audit(
    r.project_id,
    user.id,
    "Approved closure for " + r.ref_id,
    `${approvals.by.length}/${needed}`,
  );
  if (approvals.by.length < needed) {
    await notifyMany(
      [...new Set([r.reporter_id, r.assignee_id].filter(Boolean).filter((u) => u !== user.id))].map(
        (userId) => ({
          userId,
          text: `${profile?.name || "Someone"} approved ${r.ref_id} (${approvals.by.length}/${needed})`,
          reportId: r.id,
          kind: "status",
        }),
      ),
    );
    return { ok: true, approvals };
  }
  await setStatus(r, "Closed", user.id);
  if (r.assignee_id !== user.id)
    await notify(r.assignee_id, `Closure approved for ${r.ref_id}`, r.id, "closure");
  if (r.reporter_id && r.reporter_id !== user.id && r.reporter_id !== r.assignee_id)
    await notify(r.reporter_id, `${r.ref_id} was closed - please retest`, r.id, "status");
  return { ok: true, approvals };
});
on("POST", "/api/reports/:ref/reject", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "approve_closure", {
    projectId: user.keyProject,
  });
  const reason = String(body.reason || "").trim();
  if (!reason) fail(400, "Give a reason for rejection");
  await q(
    T("reports")
      .update({
        approvals: {
          ...(r.approvals || {}),
          by: [],
          needed: (await rulesFor(r.project_id)).approvalQuorum || 1,
        },
      })
      .eq("id", r.id),
  ).catch(() => {});
  await setStatus(r, "In Progress", user.id);
  await audit(r.project_id, user.id, "Rejected closure: " + reason.slice(0, 80), r.ref_id);
  if (r.assignee_id !== user.id)
    await notify(
      r.assignee_id,
      `Closure rejected for ${r.ref_id}: ${reason.slice(0, 80)}`,
      r.id,
      "closure",
    );
  return { ok: true };
});
on("POST", "/api/reports/:ref/side", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "approve_closure", {
    projectId: user.keyProject,
  });
  const action = String(body.action || "");
  const rules = await rulesFor(r.project_id);
  const allowed = Array.isArray(rules.customStatuses) ? [...SIDE, ...rules.customStatuses] : SIDE;
  if (!allowed.includes(action)) fail(400, "Unknown action");
  await setStatus(r, action, user.id);
  if (String(body.reason || "").trim())
    await audit(r.project_id, user.id, `${action}: ${String(body.reason).slice(0, 80)}`, r.ref_id);
  return { ok: true };
});
on("POST", "/api/reports/:ref/assign", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "assign", { projectId: user.keyProject });
  const userId = String(body.userId || "");
  if (userId && !(await memberOf(r.project_id, userId)))
    fail(400, "That user is not a member of this project");
  await q(T("reports").update({ assignee_id: userId }).eq("id", r.id));
  await history(r, "Assigned", user.id);
  await audit(
    r.project_id,
    user.id,
    "Assigned to " + (userId ? await userName(userId) : "nobody"),
    r.ref_id,
  );
  if (userId !== user.id) await notify(userId, `You were assigned ${r.ref_id}`, r.id, "assignment");
  return { ok: true };
});
on("POST", "/api/reports/:ref/severity", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "edit_report", { projectId: user.keyProject });
  const sev = String(body.severity || "");
  if (!SEVS.includes(sev)) fail(400, "Unknown severity");
  await q(T("reports").update({ severity: sev }).eq("id", r.id));
  await audit(r.project_id, user.id, "Changed severity to " + sev, r.ref_id);
  if (r.reporter_id !== user.id)
    await notify(r.reporter_id, `Severity of ${r.ref_id} changed to ${sev}`, r.id, "status");
  return { ok: true };
});
on("POST", "/api/reports/:ref/watch", async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, "view", { projectId: user.keyProject });
  const watch = body.watch !== false;
  if (watch)
    await q(
      T("report_watchers").upsert(
        { report_id: r.id, user_id: user.id },
        { onConflict: "report_id,user_id", ignoreDuplicates: true },
      ),
    );
  else await q(T("report_watchers").delete().eq("report_id", r.id).eq("user_id", user.id));
  return { ok: true, watching: watch };
});

const snapshotReport = async (r, by) => {
  try {
    await q(
      T("report_versions").insert({
        id: uid("rv"),
        report_id: r.id,
        ref_id: r.ref_id,
        project_id: r.project_id,
        data: r,
        changed_by: by || "",
      }),
    );
  } catch {}
};

on("DELETE", "/api/reports/:ref", async ({ user, params }) => {
  const r = await loadReport(params.ref, user.id, "delete_report", { projectId: user.keyProject });
  await snapshotReport(r, user.id);
  await q(T("reports").update({ deleted_at: now(), updated_by: user.id }).eq("id", r.id));
  await audit(r.project_id, user.id, "Trashed report", r.ref_id);
  void fireWebhooks(r.project_id, "status change", {
    refId: r.ref_id,
    title: r.title,
    status: "Trashed",
    by: user.id,
  });
  return { ok: true };
});

on("POST", "/api/reports/:ref/restore", async ({ user, params }) => {
  const r = await loadReport(params.ref, user.id, "delete_report", {
    includeDeleted: true,
    projectId: user.keyProject,
  });
  if (!r.deleted_at) fail(400, "Report is not in trash");
  await q(
    T("reports")
      .update({ deleted_at: null, updated_by: user.id, updated_at: now() })
      .eq("id", r.id),
  );
  await audit(r.project_id, user.id, "Restored report from trash", r.ref_id);
  return { ok: true };
});

// Per-project storage usage in bytes. Every attachment is one row in
// public.files carrying its stored byte count in `size` (legacy inline rows
// have a b64 body of the same length; direct-to-storage rows have only the
// metadata), so one column sums the real usage for either driver.
const bytesWhere = async (column, value) => {
  const rows = await q(T("files").select("size").eq(column, value)).catch(() => []);
  return (rows || []).reduce((n, f) => n + Number(f.size || 0), 0);
};
const projectStorageBytes = async (pid) => bytesWhere("project_id", pid);

// Everything one owner holds: the sum over the projects they created. A
// ceiling on this cannot be moved from the UI - a project manager can lower a
// project's own quota but not raise this one.
const ownerStorageBytes = async (ownerId) => {
  const projects = await q(T("projects").select("id").eq("owner_id", ownerId)).catch(() => []);
  let total = 0;
  for (const p of projects || []) total += await projectStorageBytes(p.id);
  return total;
};

// The deployment-wide total: every file row. Paginated so a large table is
// read in 1000-row pages rather than one unbounded response.
const deploymentStorageBytes = async () => {
  const rows = await all(() => T("files").select("size").order("id"));
  return (rows || []).reduce((n, f) => n + Number(f.size || 0), 0);
};

const storageUsage = async (pid) => {
  const rules = await rulesFor(pid);
  const usedMb = Math.round(((await projectStorageBytes(pid)) / (1024 * 1024)) * 100) / 100;
  const quotaMb =
    Number(rules.storageQuotaMb) > 0
      ? Number(rules.storageQuotaMb)
      : PROJECT_FILE_DEFAULTS.storageQuotaMb;
  return {
    usedMb,
    quotaMb,
    pct: quotaMb ? Math.min(100, Math.round((usedMb / quotaMb) * 100)) : 0,
  };
};

/**
 * Why an upload of `extraBytes` would be refused, or '' when it fits.
 *
 * Four ceilings, checked in this order:
 *   1. the per-file limit (project setting, at most 25 MB)
 *   2. the project's own quota (project setting; 0 = not set)
 *   3. the deployment ceilings: one project, one owner, the whole deployment
 *      (server environment - see storage-caps.js; no project setting can raise
 *      them, and with the Backblaze driver the total default is 9000 MB)
 *
 * Existing files are never deleted for being over a ceiling and stay
 * downloadable: this only refuses a new upload.
 */
const storageProblem = async (projectId, extraBytes) => {
  const rules = await rulesFor(projectId);
  const maxMb = Math.min(
    PROJECT_FILE_DEFAULTS.maxFileSizeMb,
    Number(rules.maxFileSizeMb) > 0
      ? Number(rules.maxFileSizeMb)
      : PROJECT_FILE_DEFAULTS.maxFileSizeMb,
  );
  if (extraBytes > maxMb * 1024 * 1024) return `Files must be under ${maxMb} MB (project setting)`;
  const usedProject = await projectStorageBytes(projectId);
  const quotaMb =
    Number(rules.storageQuotaMb) > 0
      ? Number(rules.storageQuotaMb)
      : PROJECT_FILE_DEFAULTS.storageQuotaMb;
  if (quotaMb && usedProject + extraBytes > quotaMb * 1024 * 1024) {
    return storageFullMessage(
      `This project has ${quotaMb} MB of storage and ${(Math.max(0, quotaMb * 1024 * 1024 - usedProject) / 1048576).toFixed(1)} MB is left. Raise the storage quota in Project settings or delete old files.`,
    );
  }
  // The deployment ceiling is the total across the whole stack: with B2 as the
  // primary the live budget already is the B2 allowance once B2 is the primary,
  // and the overflow bucket (Tigris) is usable inside that same ceiling, so no
  // second ceiling appears out of nowhere. See storage-stack.js.
  const caps = storageCaps(process.env, storageDriver(process.env));
  const stackTotal = stackTotalMb(process.env);
  const capsTotalBytes = Math.round(stackTotal * 1024 * 1024);
  if (usedProject + extraBytes > caps.projectBytes) {
    return storageFullMessage(
      "Attachment storage is full for this project: it has used the space it was given. New uploads are blocked until a file is deleted; existing files stay downloadable.",
    );
  }
  const ownerId =
    (await one(T("projects").select("owner_id").eq("id", projectId)).catch(() => null))?.owner_id ||
    "";
  if (ownerId) {
    const usedOwner = await ownerStorageBytes(ownerId);
    if (usedOwner + extraBytes > caps.ownerBytes) {
      return storageFullMessage(
        "Attachment storage is full for this account: across your projects you have used the space you were given. New uploads are blocked until a file is deleted; existing files stay downloadable.",
      );
    }
  }
  const usedTotal = await deploymentStorageBytes();
  if (usedTotal + extraBytes > capsTotalBytes) {
    return storageFullMessage(
      "Attachment storage is full on this deployment: every project together has used the space it was given. New uploads are blocked until a file is deleted; existing files stay downloadable.",
    );
  }
  return "";
};

/**
 * The driver a new upload of `extraBytes` should go to, given how much the
 * deployment already holds. The primary fills first; the overflow bucket (a
 * second configured object store) takes uploads once the primary's share of
 * the total is used. See pickUploadDriver in storage-stack.js.
 */
const uploadDriverFor = async (extraBytes) => {
  const stack = uploadDriverStack(process.env);
  if (stack.length <= 1) return stack[0];
  const usedTotal = await deploymentStorageBytes();
  return pickUploadDriver(process.env, usedTotal, extraBytes);
};

/**
 * Re-check every ceiling after a row is written. Two uploads that pass the
 * pre-check at the same instant could otherwise both land: the second one to
 * commit sees the first one's bytes and rolls itself back, so the invariant
 * holds under parallel uploads too. Returns the problem text, or '' when the
 * upload fits.
 */
const storageProblemAfterInsert = async (projectId) => storageProblem(projectId, 0);

// Uploads for one project run one at a time inside this process, so the
// read-check-write in storageProblem() and the insert cannot interleave: two
// parallel uploads that would together cross a ceiling let the first through
// and refuse the second, instead of both passing the pre-check. (Across
// instances the post-insert check below is the guard.)
const storageLocks = new Map();
const withStorageLock = async (key, fn) => {
  const prev = storageLocks.get(key) || Promise.resolve();
  let release;
  const mine = new Promise((resolve) => {
    release = resolve;
  });
  const queued = prev.then(() => mine);
  storageLocks.set(key, queued);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (storageLocks.get(key) === queued) storageLocks.delete(key);
  }
};

on("POST", "/api/reports/:ref/files", async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const rules = await rulesFor(r.project_id);
  const maxFiles =
    Number(rules.maxFilesPerReport) > 0
      ? Number(rules.maxFilesPerReport)
      : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
  const bytes = Buffer.from(String(b.b64 || "").replace(/^data:[^,]*,/, ""), "base64");
  if (!bytes.length) fail(400, "Empty file");
  const fileId = uid("f");
  const late = await withStorageLock(r.project_id, async () => {
    const problem = await storageProblem(r.project_id, bytes.length);
    if (problem) return problem;
    if ((await q(T("files").select("id").eq("report_id", r.id))).length >= maxFiles)
      return `Max ${maxFiles} files per report (project setting)`;
    await q(
      T("files").insert({
        id: fileId,
        project_id: r.project_id,
        report_id: r.id,
        name: String(b.name || "file").slice(0, 120),
        mime: String(b.mime || "application/octet-stream").slice(0, 100),
        b64: bytes.toString("base64"),
        size: bytes.length,
        uploaded_by: user.id,
      }),
    );
    const after = await storageProblemAfterInsert(r.project_id);
    if (after) {
      await q(T("files").delete().eq("id", fileId)).catch(() => {});
      return after;
    }
    return "";
  });
  if (late) fail(400, late);
  await audit(
    r.project_id,
    user.id,
    "Uploaded file " + String(b.name || "").slice(0, 40),
    r.ref_id,
  );
  return { ok: true };
});
// ---------------------------------------------------------------------------
// Attachments larger than the API request ceiling (Vercel functions reject
// bodies over 4.5 MB, so a 25 MB file can never arrive as base64 JSON).
// The browser asks for a signed upload ticket, PUTs the bytes straight into
// the private "attachments" bucket, then posts the metadata here. The server
// still owns every limit: file size, per-report count and project quota are
// checked at mint time and again when the row is written.
// ---------------------------------------------------------------------------
// The Supabase Storage bucket that holds attachments for rows uploaded before
// an object store was configured. Every object-store row also records which
// bucket it went into (files.storage_driver, migration 0014), because a
// deployment with Backblaze B2 and Tigris spills uploads from the primary into
// the overflow bucket:
//   * writes - the first configured bucket with room (uploadDriverStack), so
//              B2 first and Tigris when B2 has used its share of the total
//   * reads  - the bucket named on the row; a row with no driver (legacy,
//              inline or hand-inserted) falls back to trying each store
//   * delete - the bucket named on the row, then Supabase, so a stale object
//              is never left behind
const ATTACHMENT_BUCKET = "attachments";
const activeDriver = () => storageDriver(process.env);

// One table for the three object stores: what to call it in a message, and the
// three calls the API makes against it (sign a URL, read the real size, delete).
// Everything that is not listed here is the legacy Supabase Storage path.
const OBJECT_STORE = {
  b2: {
    label: "Backblaze B2",
    presign: b2Presign,
    head: b2HeadObject,
    del: b2DeleteObject,
  },
  tigris: {
    label: "Tigris",
    presign: tigrisPresign,
    head: tigrisHeadObject,
    del: tigrisDeleteObject,
  },
  idrive: {
    label: "IDrive e2",
    presign: idrivePresign,
    head: idriveHeadObject,
    del: idriveDeleteObject,
  },
};
const isObjectDriver = (d) => Object.prototype.hasOwnProperty.call(OBJECT_STORE, d);
// The drivers that can hold a given row's object, most specific first.
const rowDrivers = (row) => {
  const named = String(row?.storage_driver || "");
  if (named) return [named];
  return [...uploadDriverStack(process.env), "supabase"];
};

const newStoragePath = (projectId, reportId, name) => {
  const safe =
    String(name || "file")
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .slice(-60) || "file";
  return `${projectId}/${reportId}/${uid("f")}-${safe}`;
};

on("POST", "/api/reports/:ref/files/ticket", async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const size = Number(b.size || 0);
  if (!Number.isFinite(size) || size <= 0) fail(400, "Empty file");
  const rules = await rulesFor(r.project_id);
  const maxFiles =
    Number(rules.maxFilesPerReport) > 0
      ? Number(rules.maxFilesPerReport)
      : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
  const problem = await storageProblem(r.project_id, size);
  if (problem) fail(400, problem);
  if ((await q(T("files").select("id").eq("report_id", r.id))).length >= maxFiles)
    fail(400, `Max ${maxFiles} files per report (project setting)`);
  const path = newStoragePath(r.project_id, r.id, b.name);
  // The stack decides which bucket takes this file: the primary until its own
  // allowance is used, then the overflow bucket. The chosen driver goes back to
  // the browser and is written on the row at register time.
  const driver = await uploadDriverFor(size);
  if (isObjectDriver(driver)) {
    const label = OBJECT_STORE[driver].label;
    const sign = OBJECT_STORE[driver].presign;
    let signedUrl = "";
    try {
      signedUrl = await sign("PUT", path, { expires: 900 });
    } catch {
      signedUrl = "";
    }
    if (!signedUrl)
      fail(
        500,
        `Attachment storage is not available - the ${label} settings could not sign an upload URL`,
      );
    // token stays empty: the browser PUTs to signedUrl directly, and the
    // register call below verifies the real object size with a signed HEAD.
    return { ok: true, driver, path, token: "", signedUrl };
  }
  const { data, error } = await supabaseAdmin.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data)
    fail(
      500,
      "Attachment storage is not available - apply the file storage migration and try again",
    );
  return {
    ok: true,
    driver,
    path: data.path || path,
    token: data.token,
    signedUrl: data.signedUrl || "",
  };
});

on("POST", "/api/reports/:ref/files/register", async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
  const path = String(b.path || "");
  // The ticket that minted this path always starts with "<project>/<report>/".
  if (!path.startsWith(`${r.project_id}/${r.id}/`)) fail(400, "Unrecognised attachment path");
  const folder = path.slice(0, path.lastIndexOf("/"));
  const file = path.slice(path.lastIndexOf("/") + 1);
  // The ticket echoed the driver it signed for; accept that only when it is on
  // the stack, otherwise fall back to the primary. A forged driver cannot point
  // at a store that is not configured (and the HEAD below has to find the
  // object before the row is written).
  const stack = uploadDriverStack(process.env);
  const wanted = String(b.driver || "");
  const driver = stack.includes(wanted) ? wanted : stack[0];
  // Whatever the caller claimed at ticket time, find out what actually arrived
  // in the store that was told to hold it: a signed HEAD for B2 (the size comes
  // from the stored object, not from the browser) or a bucket listing for
  // Supabase Storage. A client that lies about size cannot register a smaller
  // number than the bytes it stored.
  let size = 0,
    mime = "";
  if (isObjectDriver(driver)) {
    const head = await OBJECT_STORE[driver].head(path);
    if (head) {
      size = head.size;
      mime = head.mime;
    }
  } else {
    const { data: listed, error: listErr } = await supabaseAdmin.storage
      .from(ATTACHMENT_BUCKET)
      .list(folder, { search: file, limit: 1 });
    const found = (listed || []).find((x) => x.name === file);
    if (listErr) fail(400, "The upload did not reach storage - try again");
    if (found) {
      size = Number(found.metadata?.size || 0);
      mime = String(found.metadata?.mimetype || "");
    }
  }
  if (!size) fail(400, "The upload did not reach storage - try again");
  const rules = await rulesFor(r.project_id);
  const maxFiles =
    Number(rules.maxFilesPerReport) > 0
      ? Number(rules.maxFilesPerReport)
      : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
  const id = path.split("/").pop().split("-")[0] || uid("f");
  const late = await withStorageLock(r.project_id, async () => {
    const problem = await storageProblem(r.project_id, size);
    if (problem) return problem;
    if ((await q(T("files").select("id").eq("report_id", r.id))).length >= maxFiles)
      return `Max ${maxFiles} files per report (project setting)`;
    await q(
      T("files").insert({
        id,
        project_id: r.project_id,
        report_id: r.id,
        name: String(b.name || file).slice(0, 120),
        mime: String(b.mime || mime || "application/octet-stream").slice(0, 100),
        b64: "",
        size,
        uploaded_by: user.id,
        storage_path: path,
        // Which bucket holds these bytes. A row without it is a legacy
        // Supabase Storage row (or inline base64), so reads fall back there.
        storage_driver: driver === "supabase" ? "" : driver,
      }),
    );
    // The same read-check-write race as the inline route, across instances: a
    // parallel upload that lands between the check and the insert above must
    // not take the account or the deployment over a ceiling. If the post-insert
    // check sees a breach the object and row are rolled back.
    return await storageProblem(r.project_id, 0);
  });
  if (late) {
    await q(T("files").delete().eq("id", id)).catch(() => {});
    await removeStoredObject(path, driver).catch(() => {});
    fail(400, late);
  }
  await audit(
    r.project_id,
    user.id,
    "Uploaded file " + String(b.name || "").slice(0, 40),
    r.ref_id,
  );
  return { ok: true, id };
});

// Delete one stored object from whichever bucket holds it. `driver` is the row's
// recorded bucket when it has one; for legacy rows (no driver recorded) every
// configured store is tried and then Supabase, so an object from before a
// driver switch is never left behind.
async function removeStoredObject(path, driver = "") {
  if (!path) return;
  const named = String(driver || "");
  const targets = named ? [named] : uploadDriverStack(process.env).filter((d) => isObjectDriver(d));
  for (const d of targets) {
    if (!isObjectDriver(d)) continue;
    await OBJECT_STORE[d].del(path).catch(() => false);
  }
  // A row with a named object store has no Supabase copy, but a legacy object
  // may still sit there under the same path; the remove is a cheap no-op when
  // it is not.
  await supabaseAdmin.storage
    .from(ATTACHMENT_BUCKET)
    .remove([path])
    .catch(() => {});
}

on("GET", "/api/files/:id", async ({ user, params }) => {
  const f = await one(T("files").select("*").eq("id", params.id));
  if (!f) fail(404, "File not found");
  await need("view", f.project_id, user.id, "No access");
  const headers = {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${encodeURIComponent(f.name)}"`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  };
  // Rows uploaded before the storage migration still carry an inline body.
  if (!f.storage_path) return new Response(Buffer.from(f.b64, "base64"), { headers });
  // Redirect to a one-minute signed URL: the bytes go straight from the store
  // to the browser, and Vercel's 4.5 MB response ceiling no longer applies.
  const signed = await signedAttachmentUrl(f.storage_path, f.storage_driver || "");
  if (!signed) fail(500, "Could not read this attachment from storage");
  return new Response(null, { status: 302, headers: { ...headers, Location: signed } });
});

// One-minute signed URL for a stored object. The row says which bucket holds
// it (storage_driver); when it does not (a legacy row, or one uploaded before
// the column existed) every configured store is checked and then Supabase, so
// an old attachment still downloads wherever it lives.
async function signedAttachmentUrl(path, driver = "") {
  const named = String(driver || "");
  const presignFrom = async (d) => {
    const store = OBJECT_STORE[d];
    if (!store) return "";
    const present = await store.head(path);
    if (!present) return "";
    try {
      return await store.presign("GET", path, { expires: 60 });
    } catch {
      return "";
    }
  };
  // A named object store is authoritative: if the object is gone there, do not
  // fall through to a different bucket that may share the same key format.
  if (isObjectDriver(named)) return presignFrom(named);
  if (!named) {
    for (const d of uploadDriverStack(process.env)) {
      if (!isObjectDriver(d)) continue;
      const url = await presignFrom(d);
      if (url) return url;
    }
  }
  const { data, error } = await supabaseAdmin.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(path, 60);
  return error || !data?.signedUrl ? "" : data.signedUrl;
}
on("DELETE", "/api/files/:id", async ({ user, params }) => {
  const f = await one(
    T("files").select("id,project_id,uploaded_by,storage_path").eq("id", params.id),
  );
  if (!f) fail(404, "File not found");
  const perms = await permsOf(f.project_id, user.id);
  if (!perms.includes("view") || (!perms.includes("manage_assets") && f.uploaded_by !== user.id))
    fail(403, "Only the uploader or a manager can delete files");
  await q(T("files").delete().eq("id", f.id));
  if (f.storage_path)
    await removeStoredObject(f.storage_path, f.storage_driver || "").catch(() => {});
  return { ok: true };
});

on("PATCH", "/api/projects/:pid/rules", async ({ user, params: { pid }, body: b }) => {
  await need("edit_rules", pid, user.id, "Your role cannot edit rules");
  const cur = await rulesFor(pid);
  const num = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const next = { ...cur, sla: { ...cur.sla } };
  if (b.sla)
    for (const s of SEVS)
      if (b.sla[s] !== undefined) next.sla[s] = num(b.sla[s], 0, 3650, cur.sla[s] ?? 30);
  for (const k of ["scheme", "whoCanReport", "autoAssign", "approveBy", "revalWho"])
    if (b[k]) next[k] = String(b[k]).slice(0, 40);
  for (const k of [
    "retestMandatory",
    "commitRequired",
    "evidenceRequired",
    "escalateOverdue",
    "notifyStatus",
    "slaWarn",
    "allowApiKeys",
    "allowWebhooks",
    "businessDaysSla",
    "requireAssigneeBeforeFix",
    "preventSelfApprove",
    "allowDrafts",
    "notifyOnComment",
    "severityFromCvss",
  ])
    if (b[k] !== undefined) next[k] = !!b[k];
  if (Array.isArray(b.required))
    next.required = b.required.filter((x) => typeof x === "string").slice(0, 20);
  if (b.revalCooldownDays !== undefined)
    next.revalCooldownDays = num(b.revalCooldownDays, 0, 365, 0);
  if (b.slaWarnDays !== undefined) next.slaWarnDays = num(b.slaWarnDays, 0, 90, 2);
  if (b.maxFileSizeMb !== undefined)
    next.maxFileSizeMb = num(
      b.maxFileSizeMb,
      0,
      PROJECT_FILE_DEFAULTS.maxFileSizeMb,
      PROJECT_FILE_DEFAULTS.maxFileSizeMb,
    );
  if (b.storageQuotaMb !== undefined)
    next.storageQuotaMb = Math.round(
      num(b.storageQuotaMb, 0, 10240, PROJECT_FILE_DEFAULTS.storageQuotaMb),
    );
  if (b.maxFilesPerReport !== undefined)
    next.maxFilesPerReport = Math.round(
      num(b.maxFilesPerReport, 0, 50, PROJECT_FILE_DEFAULTS.maxFilesPerReport),
    );
  if (b.retentionDays !== undefined)
    next.retentionDays = Math.round(num(b.retentionDays, 0, 3650, 0));
  if (b.staleFixedWarnDays !== undefined)
    next.staleFixedWarnDays = Math.round(num(b.staleFixedWarnDays, 0, 365, 0));
  if (b.approvalQuorum !== undefined)
    next.approvalQuorum = Math.round(num(b.approvalQuorum, 1, 10, 1));
  if (b.staleDraftDays !== undefined)
    next.staleDraftDays = Math.round(num(b.staleDraftDays, 0, 3650, 0));
  if (b.retentionAuditDays !== undefined)
    next.retentionAuditDays = Math.round(num(b.retentionAuditDays, 0, 3650, 0));
  if (b.retentionClosedDays !== undefined)
    next.retentionClosedDays = Math.round(num(b.retentionClosedDays, 0, 3650, 0));
  if (b.criticalEvidenceMb !== undefined)
    next.criticalEvidenceMb = num(b.criticalEvidenceMb, 0, 250, 0);
  if (Array.isArray(b.slaHolidays))
    next.slaHolidays = b.slaHolidays
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x)))
      .slice(0, 100);
  if (typeof b.maintenanceUntil === "string")
    next.maintenanceUntil = b.maintenanceUntil.slice(0, 40);
  if (Array.isArray(b.tags))
    next.tags = b.tags
      .map((x) => String(x).slice(0, 40))
      .filter(Boolean)
      .slice(0, 30);
  if (typeof b.landingPage === "string") next.landingPage = b.landingPage.slice(0, 500);
  if (Array.isArray(b.customStatuses))
    next.customStatuses = b.customStatuses
      .map((x) => String(x).slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
  if (Array.isArray(b.autoAssignRules))
    next.autoAssignRules = b.autoAssignRules
      .slice(0, 20)
      .map((r) => ({
        severity: String(r?.severity || "").slice(0, 20),
        type: String(r?.type || "").slice(0, 60),
        userId: String(r?.userId || "").slice(0, 64),
      }))
      .filter((r) => r.userId);
  if (b.requiredByStatus && typeof b.requiredByStatus === "object")
    next.requiredByStatus = Object.fromEntries(
      Object.entries(b.requiredByStatus)
        .slice(0, 20)
        .map(([k, v]) => [
          String(k).slice(0, 40),
          Array.isArray(v) ? v.map((x) => String(x).slice(0, 40)).slice(0, 12) : [],
        ]),
    );
  if (b.branding && typeof b.branding === "object")
    next.branding = {
      name: String(b.branding.name || "").slice(0, 80),
      color: SAFE_COLOR(b.branding.color),
      footer: String(b.branding.footer || "").slice(0, 200),
      logoUrl: SAFE_IMG_URL(b.branding.logoUrl),
    };
  if (b.digest && typeof b.digest === "object")
    next.digest = {
      to: String(b.digest.to || "").slice(0, 200),
      every: ["weekly", "monthly", ""].includes(b.digest.every) ? b.digest.every : "",
      lastSent: String(b.digest.lastSent || "").slice(0, 40),
    };
  if (b.integrations && typeof b.integrations === "object")
    next.integrations = {
      ...(cur.integrations || {}),
      ...(b.integrations.jira !== undefined ? { jira: !!b.integrations.jira } : {}),
      ...(b.integrations.githubIssues !== undefined
        ? { githubIssues: !!b.integrations.githubIssues }
        : {}),
    };
  if (Array.isArray(b.customFields)) {
    const seen = new Set();
    next.customFields = b.customFields
      .slice(0, 12)
      .map((f, i2) => ({
        key: /^[a-z0-9_-]{1,30}$/.test(String(f?.key || "")) ? String(f.key) : `field_${i2 + 1}`,
        label: String(f?.label || "Field").slice(0, 50),
        type: ["text", "textarea", "number", "select"].includes(f?.type) ? f.type : "text",
        options: String(f?.options || "").slice(0, 300),
        required: !!f?.required,
      }))
      .filter((f) => f.label.trim() && !seen.has(f.key) && seen.add(f.key));
  }
  if (Array.isArray(b.templates)) {
    const TF = ["type", "cwe", "owasp", "description", "impact", "steps", "poc", "remediation"];
    next.templates = b.templates
      .slice(0, 10)
      .map((t) => ({
        name: String(t?.name || "Template").slice(0, 40),
        fields: Object.fromEntries(
          TF.filter((k) => typeof t?.fields?.[k] === "string").map((k) => [
            k,
            String(t.fields[k]).slice(0, 4000),
          ]),
        ),
      }))
      .filter((t) => t.name.trim());
  }
  if (b.admin && typeof b.admin === "object") {
    let tz = String(b.admin.timezone || "").slice(0, 60);
    if (tz) {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
      } catch {
        fail(400, "Unknown timezone: " + tz);
      }
    }
    next.admin = {
      archived: !!b.admin.archived,
      code: String(b.admin.code || "").slice(0, 40),
      timezone: tz,
      defaultAssigneeId: String(b.admin.defaultAssigneeId || "").slice(0, 64),
    };
  }

  let accessChanged = false;
  if (b.access !== undefined) {
    const wanted = normalizeAccess(b.access, cur.access);
    if (!sameAccess(wanted, cur.access)) {
      await need(
        "manage_settings",
        pid,
        user.id,
        "Only members who can change project settings may change who can see this project",
      );
      next.access = wanted;
      accessChanged = true;
    }
  }
  await q(T("rules").upsert({ project_id: pid, data: next }, { onConflict: "project_id" }));
  rulesCache.delete(pid);
  await audit(pid, user.id, "Changed project rules", "Rules");
  if (accessChanged) {
    await audit(
      pid,
      user.id,
      `Changed project access to ${VISIBILITY_LABELS[next.access.visibility]}`,
      "Access",
    );
    if ((cur.access?.joinPolicy || "invite") !== (next.access.joinPolicy || "invite"))
      await audit(
        pid,
        user.id,
        `Changed how people join: ${JOIN_POLICY_LABELS[next.access.joinPolicy || "invite"]}`,
        "Access",
      );
  }
  return { ok: true };
});
const WEBHOOK_EVENTS = [
  "status change",
  "closure",
  "report created",
  "comment",
  "sla breach",
  "audit",
];
const httpJson = async (url, payload, headers = {}, method = "POST", _depth = 0) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(url, {
      redirect: "manual",
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body:
        method === "GET" ? undefined : payload === undefined ? undefined : JSON.stringify(payload),
      signal: ctl.signal,
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location") && _depth < 3) {
      const next = new URL(res.headers.get("location"), url).toString();
      await assertOutboundUrl(next);
      return httpJson(next, payload, headers, res.status === 303 ? "POST" : method, _depth + 1);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
};

const webhookSigHeaders = (h, payload) => {
  if (!h.signing_secret_enc) return {};
  try {
    return {
      "X-Mitigo-Signature":
        "sha256=" + hmacSha256Hex(decrypt(h.signing_secret_enc), JSON.stringify(payload)),
    };
  } catch {
    return {};
  }
};

async function deliverWebhook(h, event, data, pid) {
  const payload = buildWebhookPayload(h.format, event, data, { at: now(), projectId: pid });
  const delays = [0, 800, 3200];
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt]) await new Promise((r) => setTimeout(r, delays[attempt]));
    const t0 = Date.now();
    let status = 0,
      okFlag = false;
    try {
      const res = await httpJson(h.url, payload, webhookSigHeaders(h, payload));
      status = res.status;
      okFlag = res.ok;
      void q(
        T("webhook_deliveries").insert({
          id: uid("wd"),
          webhook_id: h.id,
          project_id: pid,
          event,
          status,
          ok: okFlag,
          ms: Date.now() - t0,
          attempt: attempt + 1,
        }),
      ).catch(() => {});
      if (res.ok) return true;
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)
        return false;
    } catch (e) {
      void q(
        T("webhook_deliveries").insert({
          id: uid("wd"),
          webhook_id: h.id,
          project_id: pid,
          event,
          status: 0,
          ok: false,
          ms: Date.now() - t0,
          attempt: attempt + 1,
          error: String(e?.message || e).slice(0, 200),
        }),
      ).catch(() => {});
    }
  }
  return false;
}

async function fireWebhooks(pid, event, data) {
  try {
    const hooks = await q(T("webhooks").select("*").eq("project_id", pid));
    for (const h of hooks) {
      const events = String(h.events || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (!events.includes(event) && !(event === "closure" && events.includes("status change")))
        continue;
      try {
        await assertOutboundUrl(h.url);
      } catch {
        continue;
      }
      void deliverWebhook(h, event, data, pid).catch(() => {});
    }
  } catch {}
}

on("POST", "/api/projects/:pid/keys", async ({ user, params: { pid }, body }) => {
  await needAny(
    ["manage_integrations", "manage_members"],
    pid,
    user.id,
    "Only managers can create API keys",
  );
  if ((await rulesFor(pid)).allowApiKeys === false)
    fail(403, "API keys are disabled in this project's settings");
  const name = String(body.name || "")
    .trim()
    .slice(0, 60);
  if (!name) fail(400, "Key name required");
  const token = "mtg_" + crypto.randomBytes(20).toString("hex");
  const id = uid("k");
  const scope = ["full", "read", "comment"].includes(body.scopes) ? body.scopes : "full";
  const expiresAt = body.expiresAt ? new Date(body.expiresAt).toISOString() : null;
  const allowedIps = String(body.allowedIps || "").slice(0, 500);
  await q(
    T("api_keys").insert({
      id,
      project_id: pid,
      name,
      token_hash: sha256(token),
      prefix: token.slice(0, 10),
      created_by: user.id,
      expires_at: expiresAt,
      scopes: scope,
      allowed_ips: allowedIps,
    }),
  );
  await audit(pid, user.id, "Created API key", name);
  return { ok: true, id, token };
});
on("DELETE", "/api/keys/:id", async ({ user, params }) => {
  const k = await one(T("api_keys").select("id,project_id").eq("id", params.id));
  if (!k || !(await canAny(["manage_integrations", "manage_members"], k.project_id, user.id)))
    fail(403, "Not allowed");
  await q(T("api_keys").delete().eq("id", k.id));
  return { ok: true };
});
on("POST", "/api/webhooks", async ({ user, body }) => {
  const url = String(body.url || "");
  if (!/^https:\/\/.+/.test(url)) fail(400, "Enter a valid https URL");
  const pid = String(body.projectId || "");
  await needAny(
    ["manage_integrations", "manage_members"],
    pid,
    user.id,
    "Only managers can add webhooks",
  );
  if ((await rulesFor(pid)).allowWebhooks === false)
    fail(403, "Webhooks are disabled in this project's settings");
  await assertOutboundUrl(url);
  const events = Array.isArray(body.events)
    ? body.events.filter((e) => WEBHOOK_EVENTS.includes(e))
    : [];
  const format = normalizeWebhookFormat(body.format);
  const id = uid("w");
  await q(
    T("webhooks").insert({
      id,
      project_id: pid,
      url,
      events: (events.length ? events : ["status change", "closure"]).join(", "),
      format,
      signing_secret_enc: body.signingSecret
        ? encrypt(String(body.signingSecret).slice(0, 200))
        : "",
      created_by: user.id,
    }),
  );
  await audit(pid, user.id, "Added webhook", url.slice(0, 60));
  return { ok: true, id };
});
on("DELETE", "/api/webhooks/:id", async ({ user, params }) => {
  const h = await one(T("webhooks").select("*").eq("id", params.id));
  if (!h) fail(404, "Webhook not found");
  if (
    h.created_by !== user.id &&
    !(await canAny(["manage_integrations", "manage_members"], h.project_id, user.id))
  )
    fail(403, "Not allowed");
  await q(T("webhooks").delete().eq("id", h.id));
  return { ok: true };
});
on("POST", "/api/webhooks/:id/test", async ({ user, params }) => {
  const h = await one(T("webhooks").select("*").eq("id", params.id));
  if (!h) fail(404, "Webhook not found");
  if (
    h.created_by !== user.id &&
    !(await canAny(["manage_integrations", "manage_members"], h.project_id, user.id))
  )
    fail(403, "Not allowed");
  const started = Date.now();
  try {
    await assertOutboundUrl(h.url);
    const pingPayload = buildWebhookPayload(
      h.format,
      "ping",
      { message: "Mitigo webhook test from test button" },
      { at: now(), projectId: h.project_id },
    );
    const res = await httpJson(h.url, pingPayload, webhookSigHeaders(h, pingPayload));
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - started,
      message: res.ok
        ? `Delivered (HTTP ${res.status}) in ${Date.now() - started} ms`
        : `Endpoint answered HTTP ${res.status}`,
    };
  } catch (e) {
    const msg =
      e instanceof HttpError
        ? e.message
        : "Could not reach the endpoint: " +
          (e.name === "AbortError" ? "timed out after 10 s" : e.message);
    return { ok: false, latencyMs: Date.now() - started, message: msg };
  }
});
on("POST", "/api/notifications/read-all", async ({ user }) => {
  await q(T("notifications").update({ read: true }).eq("user_id", user.id));
  return { ok: true };
});
on("POST", "/api/notifications/:id/read", async ({ user, params }) => {
  await q(T("notifications").update({ read: true }).eq("id", params.id).eq("user_id", user.id));
  return { ok: true };
});

async function assertOutboundUrl(rawUrl, { allowHttp = false } = {}) {
  const problem = outboundUrlProblem(rawUrl, { allowHttp });
  if (problem) fail(400, problem);
  let host;
  try {
    host = new URL(String(rawUrl)).hostname;
  } catch {
    fail(400, "Enter a valid URL");
  }
  host = host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (isIpLiteral(host)) return;
  const dns = await loadDns();
  if (!dns?.lookup) return;
  try {
    const addrs = await dns.lookup(host, { all: true, verbatim: true });
    for (const a of addrs || [])
      if (ipIsBlocked(a.address))
        fail(400, "That host resolves to a private or reserved address, which is blocked");
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (["ENOTFOUND", "EAI_AGAIN", "ENODATA", "ESERVFAIL"].includes(e?.code))
      fail(400, "That host does not resolve - check the URL");
  }
}
const destUrl = (c) =>
  c.type === "s3"
    ? c.endpoint ||
      `https://s3.${c.region && c.region !== "auto" ? c.region : "us-east-1"}.amazonaws.com`
    : c.url;
const assertConnAllowed = async (c) => {
  if (!destUrl(c)) fail(400, "Enter the destination URL");
  await assertOutboundUrl(destUrl(c), { allowHttp: c.type !== "https" });
};
const fetchTimed = async (url, init, ms = 30000) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
};
const loadConns = async (userId) => {
  const p = await one(T("profiles").select("prefs").eq("id", userId));
  return Array.isArray(p?.prefs?.backupConnections) ? p.prefs.backupConnections : [];
};
const saveConns = async (userId, list) => {
  const p = await one(T("profiles").select("prefs").eq("id", userId));
  await q(
    T("profiles")
      .update({ prefs: { ...(p?.prefs || {}), backupConnections: list } })
      .eq("id", userId),
  );
};
const connInput = async (b, existing) => {
  const type = String(b.type || existing?.type || "https");
  if (!["https", "s3", "webdav"].includes(type)) fail(400, "Unknown destination type");
  const url = String(b.url ?? existing?.url ?? "").trim();
  const endpoint = String(b.endpoint ?? existing?.endpoint ?? "")
    .trim()
    .replace(/\/+$/, "");
  const bucket = String(b.bucket ?? existing?.bucket ?? "").trim();
  const accessKeyId = String(b.accessKeyId ?? existing?.accessKeyId ?? "")
    .trim()
    .slice(0, 200);
  const username = String(b.username ?? existing?.username ?? "")
    .trim()
    .slice(0, 120);
  if (type === "https" && !/^https:\/\/.+/.test(url))
    fail(
      400,
      "Enter the full https URL of your backup endpoint, e.g. https://your-vps.example/backup",
    );
  if (type === "webdav" && !/^https?:\/\/.+/.test(url))
    fail(400, "Enter the full WebDAV folder URL, e.g. https://your-vps.example/backups/");
  if (type === "s3") {
    if (endpoint && !/^https?:\/\/.+/.test(endpoint))
      fail(400, "S3 endpoint must start with https:// or http:// (leave blank for AWS)");
    if (!bucket) fail(400, "Bucket name is required");
    if (!accessKeyId) fail(400, "Access key ID is required");
    if (!existing && !b.secret) fail(400, "Secret access key is required");
  }
  if (type === "webdav" && !existing && !username) fail(400, "Username is required for WebDAV");
  const conn = {
    id: existing?.id || uid("bk"),
    name:
      String(b.name ?? existing?.name ?? "Backup destination")
        .trim()
        .slice(0, 60) || "Backup destination",
    type,
    url,
    endpoint,
    bucket,
    region:
      String(b.region ?? existing?.region ?? "auto")
        .trim()
        .slice(0, 30) || "auto",
    prefix: String(b.prefix ?? existing?.prefix ?? "")
      .trim()
      .replace(/^\/+|\/+$/g, "")
      .slice(0, 120),
    username,
    accessKeyId,
    secretEnc: b.secret ? encrypt(String(b.secret)) : existing?.secretEnc || "",
    passphraseEnc: b.passphrase
      ? encrypt(String(b.passphrase))
      : b.clearPassphrase
        ? ""
        : existing?.passphraseEnc || "",
    autoOnExport: b.autoOnExport !== undefined ? !!b.autoOnExport : !!existing?.autoOnExport,
    includeFiles:
      b.includeFiles !== undefined ? !!b.includeFiles : existing?.includeFiles !== false,
    lastRunAt: existing?.lastRunAt || null,
    lastStatus: existing?.lastStatus || "",
    lastError: existing?.lastError || "",
    lastTestAt: existing?.lastTestAt || null,
    createdAt: existing?.createdAt || now(),
  };
  await assertConnAllowed(conn);
  return conn;
};
const findConn = async (userId, id) => {
  const list = await loadConns(userId);
  const conn = list.find((c) => c.id === id);
  if (!conn) fail(404, "Backup destination not found");
  return { list, conn };
};
const updateConn = async (userId, list, conn, patch) => {
  const next = { ...conn, ...patch };
  await saveConns(
    userId,
    list.map((c) => (c.id === conn.id ? next : c)),
  );
  return next;
};

const encryptBackupPayload = async (text, passphrase) => {
  const salt = crypto.randomBytes(16),
    iv = crypto.randomBytes(12);
  // scrypt is ~100 ms of a core per call; run it on the thread pool so a backup
  // request does not stall every other request in the instance.
  const key = await new Promise((resolve, reject) => {
    crypto.scrypt(
      passphrase,
      salt,
      32,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (err, k) => (err ? reject(err) : resolve(k)),
    );
  });
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return JSON.stringify({
    tool: "mitigo-encrypted-backup",
    version: 1,
    algorithm: "AES-256-GCM",
    kdf: "scrypt",
    kdfParams: { N: 32768, r: 8, p: 1 },
    createdAt: now(),
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: c.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  });
};

const s3Sign = (conn, method, urlObj, bodyHash, extraHeaders) => {
  const secret = decrypt(conn.secretEnc);
  const region = conn.region && conn.region !== "auto" ? conn.region : "us-east-1";
  const nowD = new Date();
  const amzDate = nowD.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const headers = {
    host: urlObj.host,
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": amzDate,
    ...extraHeaders,
  };
  const signed = Object.keys(headers).sort();
  const canonical = [
    method,
    urlObj.pathname,
    "",
    ...signed.map((k) => `${k}:${String(headers[k]).trim()}`),
    "",
    signed.join(";"),
    bodyHash,
  ].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const hmac = (key, msg) => crypto.createHmac("sha256", key).update(msg).digest();
  const signing = hmac(hmac(hmac(hmac("AWS4" + secret, dateStamp), region), "s3"), "aws4_request");
  const signature = crypto.createHmac("sha256", signing).update(toSign).digest("hex");
  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${conn.accessKeyId}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${signature}`,
  };
};
const s3Base = (conn) =>
  (
    conn.endpoint ||
    `https://s3.${conn.region && conn.region !== "auto" ? conn.region : "us-east-1"}.amazonaws.com`
  ).replace(/\/+$/, "");
const s3Url = (conn, key) =>
  new URL(
    s3Base(conn) +
      "/" +
      conn.bucket +
      (key ? "/" + key.split("/").map(encodeURIComponent).join("/") : ""),
  );
const deliverBackup = async (conn, filename, text) => {
  await assertConnAllowed(conn);
  const secret = decrypt(conn.secretEnc);
  if (conn.type === "https") {
    const headers = { "Content-Type": "application/json", "X-Mitigo-Backup": "1" };
    if (secret) headers.Authorization = `Bearer ${secret}`;
    const res = await fetchTimed(conn.url, { method: "PUT", headers, body: text });
    if (!res.ok) throw new Error(`Backup endpoint answered HTTP ${res.status}`);
    return res;
  }
  if (conn.type === "webdav") {
    const base = conn.url.replace(/\/+$/, "");
    const auth = "Basic " + Buffer.from(`${conn.username}:${secret}`).toString("base64");
    if (conn.prefix) {
      const folder = base + "/" + conn.prefix.split("/").map(encodeURIComponent).join("/");
      void fetchTimed(folder, { method: "MKCOL", headers: { Authorization: auth } }, 10000).catch(
        () => {},
      );
    }
    const url =
      base +
      "/" +
      (conn.prefix ? conn.prefix.split("/").map(encodeURIComponent).join("/") + "/" : "") +
      encodeURIComponent(filename);
    const res = await fetchTimed(url, {
      method: "PUT",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: text,
    });
    if (!res.ok)
      throw new Error(
        `WebDAV server answered HTTP ${res.status} (check folder URL, username and password)`,
      );
    return res;
  }
  const key = (conn.prefix ? conn.prefix + "/" : "") + filename;
  const urlObj = s3Url(conn, key);
  const headers = s3Sign(conn, "PUT", urlObj, sha256(text), { "content-type": "application/json" });
  const res = await fetchTimed(urlObj.toString(), { method: "PUT", headers, body: text });
  if (!res.ok)
    throw new Error(
      `Storage answered HTTP ${res.status} (check bucket, keys, region and endpoint)`,
    );
  return res;
};
const testConn = async (conn) => {
  await assertConnAllowed(conn);
  const secret = decrypt(conn.secretEnc);
  if (conn.type === "https") {
    const headers = { "Content-Type": "application/json" };
    if (secret) headers.Authorization = `Bearer ${secret}`;
    const res = await fetchTimed(
      conn.url,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({
          tool: "mitigo-backup-ping",
          at: now(),
          message: "Mitigo backup connection test",
        }),
      },
      15000,
    );
    return res.ok
      ? { ok: true, message: `Endpoint accepted the test (HTTP ${res.status})` }
      : { ok: false, message: `Endpoint answered HTTP ${res.status}` };
  }
  if (conn.type === "webdav") {
    const base = conn.url.replace(/\/+$/, "");
    const auth = "Basic " + Buffer.from(`${conn.username}:${secret}`).toString("base64");
    const url =
      base +
      "/" +
      (conn.prefix ? conn.prefix.split("/").map(encodeURIComponent).join("/") + "/" : "") +
      ".mitigo-ping.txt";
    const res = await fetchTimed(
      url,
      { method: "PUT", headers: { Authorization: auth }, body: "mitigo ping " + now() },
      15000,
    );
    void fetchTimed(url, { method: "DELETE", headers: { Authorization: auth } }, 8000).catch(
      () => {},
    );
    return res.ok
      ? {
          ok: true,
          message: `Folder accepted the test file (HTTP ${res.status}); note: your server must accept PUT/WebDAV`,
        }
      : { ok: false, message: `WebDAV server answered HTTP ${res.status}` };
  }
  const urlObj = s3Url(conn, "");
  const headers = s3Sign(conn, "HEAD", urlObj, sha256(""), {});
  const res = await fetchTimed(urlObj.toString(), { method: "HEAD", headers }, 15000);
  if (res.ok) return { ok: true, message: "Bucket reachable with these credentials" };
  if (res.status === 404)
    return { ok: false, message: "Bucket not found - check the bucket name, region and endpoint" };
  if (res.status === 403)
    return {
      ok: false,
      message: "Access denied (403) - check the access key, secret and bucket policy",
    };
  return { ok: false, message: `Storage answered HTTP ${res.status}` };
};

const buildBackupPayload = async (user, profile, conn, pids) => {
  const nameCache = {};
  const uname = async (id) => {
    if (!id) return null;
    if (!(id in nameCache))
      nameCache[id] = (await one(T("profiles").select("name,email").eq("id", id)))?.name || id;
    return nameCache[id];
  };
  let fileBytesLeft = 20 * 1024 * 1024;
  const projects = [];
  for (const pid of pids) {
    const [proj, assets, reports, members, customRoles, invites, auditRows, apiKeyRows, hookRows] =
      await Promise.all([
        one(T("projects").select("*").eq("id", pid)),
        all(() => T("assets").select("*").eq("project_id", pid).order("created_at")),
        all(() => T("reports").select("*").eq("project_id", pid).order("created_at")),
        all(() => T("members").select("*").eq("project_id", pid)),
        all(() => T("custom_roles").select("*").eq("project_id", pid)),
        all(() => T("invites").select("*").eq("project_id", pid)),
        all(() =>
          T("audit").select("*").eq("project_id", pid).order("created_at", { ascending: false }),
        ),
        q(
          T("api_keys")
            .select("id,name,prefix,created_at,created_by,last_used_at")
            .eq("project_id", pid),
        ).catch(() => []),
        q(T("webhooks").select("id,url,events,created_by").eq("project_id", pid)).catch(() => []),
      ]);
    if (!proj) continue;
    const findings = [];
    for (const r of reports) {
      const [hist, comments, files] = await Promise.all([
        q(T("report_history").select("*").eq("report_id", r.id).order("at")).catch(() => []),
        q(T("comments").select("*").eq("report_id", r.id).order("created_at")).catch(() => []),
        conn.includeFiles
          ? q(
              T("files")
                .select("id,name,mime,size,b64,uploaded_by,created_at")
                .eq("report_id", r.id),
            ).catch(() => [])
          : q(
              T("files").select("id,name,mime,size,uploaded_by,created_at").eq("report_id", r.id),
            ).catch(() => []),
      ]);
      const pd = parseDetails(r.description);
      findings.push({
        id: r.id,
        refId: r.ref_id,
        seq: r.seq,
        title: r.title,
        assetId: r.asset_id,
        endpoint: r.endpoint,
        type: r.type,
        cwe: r.cwe,
        owasp: r.owasp,
        cve: r.cve,
        cvss: r.cvss,
        cvssVersion: r.cvss_version,
        cvssVector: r.cvss_vector,
        severity: r.severity,
        status: r.status,
        description: pd.clean,
        details: pd.details,
        impact: r.impact,
        steps: r.steps,
        poc: r.poc,
        remediation: r.remediation,
        refs: r.refs,
        tags: r.tags,
        pocLinks: pd.details.pocLinks || "",
        reporterId: r.reporter_id,
        reporter: await uname(r.reporter_id),
        assigneeId: r.assignee_id,
        assignee: await uname(r.assignee_id),
        discoveryDate: r.discovery_date,
        dueDate: r.due_date,
        fix: r.fix,
        reval: r.reval,
        closedAt: r.closed_at,
        createdAt: r.created_at,
        deletedAt: r.deleted_at || null,
        approvals: r.approvals && !Array.isArray(r.approvals) ? r.approvals : null,
        history: hist.map((h) => ({ status: h.status, who: h.who, at: h.at })),
        comments: comments.map((c) => ({
          id: c.id,
          who: c.who,
          by: null,
          text: c.text,
          at: c.created_at,
        })),
        files: files.map((f) => {
          const keep = conn.includeFiles && f.b64 && f.b64.length <= fileBytesLeft;
          if (keep) fileBytesLeft -= f.b64.length;
          return {
            id: f.id,
            name: f.name,
            mime: f.mime,
            size: f.size,
            uploadedBy: f.uploaded_by,
            at: f.created_at,
            ...(keep ? { b64: f.b64 } : { omitted: true }),
          };
        }),
      });
      for (const c of findings.at(-1).comments) c.by = await uname(c.who);
    }
    projects.push({
      id: proj.id,
      name: proj.name,
      description: proj.description,
      prefix: proj.prefix,
      ownerId: proj.owner_id,
      rules: await rulesFor(pid),
      findings,
      assets: assets.map((a) => ({
        id: a.id,
        parentId: a.parent_id,
        name: a.name,
        type: a.type,
        url: a.url,
        env: a.env,
        ownerId: a.owner_id,
        criticality: a.criticality,
        stack: a.stack,
        scope: a.scope,
      })),
      members: await Promise.all(
        members.map(async (m) => ({
          id: m.id,
          userId: m.user_id,
          name: await uname(m.user_id),
          role: m.role,
          customRole: m.custom_role,
          status: m.status,
        })),
      ),
      roles: customRoles.map((c) => ({ id: c.id, name: c.name, perms: c.perms })),
      invites: invites.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        status: i.status,
        expiresAt: i.expires_at,
        invitedBy: i.invited_by,
      })),
      audit: await Promise.all(
        auditRows.map(async (a) => ({
          at: a.created_at,
          who: a.who,
          by: await uname(a.who),
          action: a.action,
          item: a.item,
        })),
      ),
      apiKeys: (apiKeyRows || []).map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at,
        createdBy: k.created_by,
      })),
      webhooks: (hookRows || []).map((w) => ({
        id: w.id,
        url: w.url,
        events: w.events,
        format: normalizeWebhookFormat(w.format),
        hasSigningSecret: !!w.signing_secret_enc,
        createdBy: w.created_by,
      })),
    });
  }
  const myNotifications = await q(
    T("notifications")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ).catch(() => []);
  return {
    tool: "mitigo-backup",
    version: 1,
    exportedAt: now(),
    exportedBy: { id: user.id, email: profile.email, name: profile.name },
    destination: { name: conn.name, type: conn.type },
    note: "Asset credential notes, invite tokens and API key hashes are excluded. File contents (b64) are included up to a 20 MB total cap; anything past it is listed with omitted:true.",
    projects,
    myNotifications: (myNotifications || []).map((n) => ({
      text: n.text,
      reportId: n.report_id,
      kind: n.kind,
      read: n.read,
      at: n.created_at,
    })),
  };
};

on("GET", "/api/me/connections", async ({ user }) => ({
  connections: (await loadConns(user.id)).map(maskConnection),
}));
on("POST", "/api/me/connections", async ({ user, body }) => {
  const conn = await connInput(body, null);
  const list = await loadConns(user.id);
  list.push(conn);
  await saveConns(user.id, list);
  await audit(null, user.id, "Added backup destination " + conn.name, "Backups");
  return { ok: true, connection: maskConnection(conn) };
});
on("PATCH", "/api/me/connections/:id", async ({ user, params, body }) => {
  const { list, conn } = await findConn(user.id, params.id);
  const next = await connInput(body, conn);
  await saveConns(
    user.id,
    list.map((c) => (c.id === conn.id ? next : c)),
  );
  return { ok: true, connection: maskConnection(next) };
});
on("DELETE", "/api/me/connections/:id", async ({ user, params }) => {
  const { list, conn } = await findConn(user.id, params.id);
  await saveConns(
    user.id,
    list.filter((c) => c.id !== conn.id),
  );
  await audit(null, user.id, "Removed backup destination " + conn.name, "Backups");
  return { ok: true };
});
on("POST", "/api/me/connections/:id/test", async ({ user, params }) => {
  const { list, conn } = await findConn(user.id, params.id);
  const started = Date.now();
  let out;
  try {
    out = await testConn(conn);
  } catch (e) {
    out = { ok: false, message: e.message || "Connection failed" };
  }
  await updateConn(user.id, list, conn, {
    lastTestAt: now(),
    lastStatus: out.ok ? "OK (test)" : "Test failed",
    lastError: out.ok ? "" : out.message,
  });
  return { ok: out.ok, message: out.message, latencyMs: Date.now() - started };
});
on("POST", "/api/me/connections/:id/run", async ({ user, profile, params, body }) => {
  const { list, conn } = await findConn(user.id, params.id);
  const mine = await q(
    T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
  );
  const minePids = [...new Set(mine.map((m) => m.project_id))];
  const wanted =
    Array.isArray(body.projectIds) && body.projectIds.length
      ? body.projectIds.filter((p) => minePids.includes(p))
      : minePids;
  const pids = [];
  for (const pid of wanted) if ((await permsOf(pid, user.id)).includes("export")) pids.push(pid);
  if (!pids.length)
    return {
      ok: false,
      message:
        "Nothing to back up: pick at least one project where your role has the Export permission",
    };
  try {
    const payload = await buildBackupPayload(user, profile, conn, pids);
    const text = conn.passphraseEnc
      ? await encryptBackupPayload(JSON.stringify(payload), decrypt(conn.passphraseEnc))
      : JSON.stringify(payload);
    const stamp = now().slice(0, 19).replace(/[:T]/g, "-");
    await deliverBackup(conn, `mitigo-backup-${stamp}.json`, text);
    await updateConn(user.id, list, conn, { lastRunAt: now(), lastStatus: "OK", lastError: "" });
    for (const pid of pids) await audit(pid, user.id, "Backup sent to " + conn.name, "Backup");
    return {
      ok: true,
      message: `Backup sent to ${conn.name} - ${(text.length / 1024).toFixed(0)} KB, ${pids.length} project(s)${conn.passphraseEnc ? ", payload encrypted with your passphrase" : ""}`,
      bytes: text.length,
      projects: pids,
    };
  } catch (e) {
    const msg = e.name === "AbortError" ? "Destination timed out" : e.message || "Backup failed";
    await updateConn(user.id, list, conn, {
      lastRunAt: now(),
      lastStatus: "Failed",
      lastError: msg,
    }).catch(() => {});
    return { ok: false, message: `Backup to ${conn.name} failed: ${msg}` };
  }
});

let kevCache = { at: 0, vulns: [] };
const fetchJson = async (url) => {
  const res = await httpJson(url, undefined, {}, "GET");
  if (!res.ok) throw new Error(`upstream answered HTTP ${res.status}`);
  return res.json();
};
const cveLookup = async (rawId) => {
  const id = normCveId(rawId);
  if (!isCveId(id)) fail(400, "Enter a CVE id like CVE-2024-3094");
  let vuln;
  try {
    vuln = mapOsvVuln(await fetchJson(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`));
  } catch (e) {
    fail(502, "CVE lookup failed: " + e.message);
  }
  if (!vuln) fail(404, "No OSV record found for " + id);
  let kev = null;
  try {
    if (!kevCache.vulns.length || Date.now() - kevCache.at > 6 * 3600e3) {
      const cat = await fetchJson(
        "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
      );
      kevCache = { at: Date.now(), vulns: cat.vulnerabilities || [] };
    }
    kev = findKev({ vulnerabilities: kevCache.vulns }, id);
  } catch {}
  let epss = null;
  try {
    epss = parseEpss(
      await fetchJson(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(id)}`),
    );
  } catch {}
  return { vuln, kev, epss };
};
on("GET", "/api/connectors/cve/:id", async ({ params }) => cveLookup(params.id));
// Recent vulnerability feed for the "Recent vulnerabilities" section. Uses the
// NVD 2.0 API (free, no key, rate limited). Narrow to a keyword or product with
// ?q=, and pick the window in days with ?days= (1-30, default 7).
on("GET", "/api/connectors/recent", async ({ url }) => {
  const limit = Math.min(30, Math.max(1, Number(url?.searchParams.get("n")) || 15));
  const days = Math.min(30, Math.max(1, Number(url?.searchParams.get("days")) || 7));
  const keyword = String(url?.searchParams.get("q") || "")
    .trim()
    .slice(0, 120);
  const end = new Date();
  const start = new Date(end.getTime() - days * 864e5);
  const q = new URLSearchParams({
    pubStartDate: start.toISOString(),
    pubEndDate: end.toISOString(),
    resultsPerPage: String(limit),
    startIndex: "0",
  });
  if (keyword) q.set("keywordSearch", keyword);
  let data;
  try {
    data = await fetchJson("https://services.nvd.nist.gov/rest/json/cves/2.0?" + q.toString());
  } catch (e) {
    fail(
      502,
      "NVD is unavailable right now (unauthenticated calls are rate-limited - try again in a minute): " +
        e.message,
    );
  }
  const items = (data.vulnerabilities || [])
    .map((v) => mapNvdCve(v.cve))
    .filter(Boolean)
    .sort((a, b) => new Date(b.published || b.modified) - new Date(a.published || a.modified));
  return {
    items,
    total: data.totalResults ?? items.length,
    source: "NVD",
    keyword,
    days,
    note: keyword
      ? `CVEs matching "${keyword}" published in the last ${days} day(s).`
      : `CVEs published in the last ${days} day(s).`,
  };
});
on("GET", "/api/connectors/latest", async ({ url }) => {
  const n = Math.min(30, Math.max(1, Number(url?.searchParams.get("n")) || 20));
  const start = new Date(Date.now() - 7 * 864e5).toISOString();
  const end = new Date().toISOString();
  const q = `?lastModStartDate=${encodeURIComponent(start)}&lastModEndDate=${encodeURIComponent(end)}&resultsPerPage=${n}`;
  let data;
  try {
    data = await fetchJson("https://services.nvd.nist.gov/rest/json/cves/2.0" + q);
  } catch (e) {
    fail(
      502,
      "NVD feed is unavailable right now (unauthenticated calls are rate-limited - try again in a minute): " +
        e.message,
    );
  }
  const items = (data.vulnerabilities || [])
    .map((v) => mapNvdCve(v.cve))
    .filter(Boolean)
    .sort((a, b) => new Date(b.modified || b.published) - new Date(a.modified || a.published))
    .slice(0, n);
  return {
    items,
    total: data.totalResults ?? items.length,
    source: "NVD",
    note: "CVEs modified in the last 7 days (NVD, no API key).",
  };
});

// ---------------------------------------------------------------------------
// Health that stays up when things are slow.
//
// The health endpoint is what uptime monitors hit, so it must not be able to
// take the API down or report a false outage:
//   * each dependency probe has its own deadline and its own try/catch, so a
//     slow or broken third party (osv.dev, NVD) can never hold the response
//   * the database probe runs under the same deadline, and a missing Supabase
//     environment (the client Proxy throws on first property access) is caught
//     like any other failure instead of becoming a 500
//   * a probe that cannot finish says so on its service and the response still
//     answers 200 with the last known state
//   * optional third-party services degrade the overall status to "degraded"
//     but never make the deployment status anything but "operational" when the
//     database and the app itself are fine
//   * probes are de-duplicated: concurrent callers share one run, and the
//     persisted history insert is fire-and-forget
// ---------------------------------------------------------------------------
const SERVICES = ["database", "osv", "nvd"];
/** Services the app itself needs. The rest are informational and rate-limited
 *  upstream, so a blip there is "degraded", not an outage. */
const REQUIRED_SERVICES = new Set(["database"]);
const HEALTH_PROBE_MS = 5000;
const healthSamples = [];
let healthLastProbe = 0;
let healthProbeInFlight = null;

/** Run `fn` with a hard deadline; rejects with a tagged error on timeout. */
const withDeadline = (fn, ms) => {
  let timer;
  return Promise.race([
    Promise.resolve().then(fn),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

const probeHttp = async (url, ms = HEALTH_PROBE_MS) => {
  const t0 = Date.now();
  try {
    // The AbortController stops a slow socket from holding the process; the
    // outer deadline also covers a fetch that ignores the signal (a stalled
    // mock, a misbehaving runtime), so this probe can never hang the endpoint.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await withDeadline(
        () =>
          fetch(url, {
            signal: ctl.signal,
            headers: { "user-agent": "Mitigo-Health/1.0" },
          }),
        ms,
      );
      return { ok: res.status < 500, ms: Date.now() - t0, status: res.status };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, ms: Date.now() - t0, status: 0 };
  }
};

async function runHealthProbe() {
  const t0 = Date.now();
  let database = { ok: false, ms: 0, status: 0 };
  try {
    await withDeadline(() => q(T("projects").select("id").limit(1)), HEALTH_PROBE_MS);
    database = { ok: true, ms: Date.now() - t0, status: 200 };
  } catch {
    database = { ok: false, ms: Date.now() - t0, status: 0 };
  }
  const [osv, nvd] = await Promise.all([
    probeHttp("https://api.osv.dev/v1/vulns/CVE-2024-3094"),
    probeHttp("https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=1"),
  ]);
  const sample = { at: new Date().toISOString(), services: { database, osv, nvd } };
  // Persist the sample for the history page, but never let a database write
  // failure (or a missing table) hold up or break the probe response.
  void q(T("health_probes").insert({ id: uid("hp"), services: sample.services })).catch(() => {});
  healthSamples.push(sample);
  if (healthSamples.length > 120) healthSamples.splice(0, healthSamples.length - 120);
  healthLastProbe = Date.now();
  return sample;
}

/** Run a probe once for concurrent callers: one slow probe, one shared result. */
function startHealthProbe() {
  if (healthProbeInFlight) return healthProbeInFlight;
  healthProbeInFlight = runHealthProbe()
    .catch(() => null)
    .finally(() => {
      healthProbeInFlight = null;
    });
  return healthProbeInFlight;
}

const healthView = () => {
  const services = {};
  for (const name of SERVICES) {
    const series = healthSamples.map((s) => s.services?.[name]).filter(Boolean);
    const last = series[series.length - 1] || { ok: false, ms: 0, status: 0 };
    services[name] = {
      ok: last.ok,
      ms: last.ms,
      uptimePct: series.length
        ? Math.round((series.filter((s) => s.ok).length / series.length) * 1000) / 10
        : null,
      samples: series.slice(-30).map((s) => ({ ok: s.ok, ms: s.ms, status: s.status || 0 })),
    };
  }
  // Operational means every probed service answered. Anything else is
  // "degraded" rather than an outage: the app still serves pages, and the
  // per-service flags show which dependency is at fault.
  const allOk = Object.values(services).every((s) => s.ok);
  const required = Object.entries(services)
    .filter(([name]) => REQUIRED_SERVICES.has(name))
    .every(([, s]) => s.ok);
  return {
    status: allOk ? "operational" : "degraded",
    dependenciesUp: required,
    at: healthSamples.length ? healthSamples[healthSamples.length - 1].at : null,
    services,
  };
};

on("GET", "/api/health", async ({ url }) => {
  try {
    const wantsProbe = url?.searchParams.get("probe") === "1";
    if (!healthSamples.length || (wantsProbe && Date.now() - healthLastProbe > 5000)) {
      await startHealthProbe();
    }
    return { ...healthView(), ...misconfigNote() };
  } catch (e) {
    // A health check must never 500. Answer with what is known and say why.
    console.error("Health probe error", e?.message);
    return {
      status: "degraded",
      at: healthSamples.length ? healthSamples[healthSamples.length - 1].at : null,
      services: {},
      ...safeMisconfigNote(),
      error: "Health probe failed to run",
    };
  }
});
// Which server-only settings the API needs. Only names are reported - never values.
// The server key has two accepted names: the legacy SUPABASE_SERVICE_ROLE_KEY and
// the newer SUPABASE_SECRET_KEY that the Supabase dashboard hands out.
const presentEnv = (...names) => names.some((n) => String(process.env[n] || "").trim());
const missingServerEnv = () =>
  ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]
    .filter((k) => !presentEnv(k))
    .concat(
      presentEnv("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY")
        ? []
        : ["SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY"],
    )
    .concat(presentEnv("MITIGO_ENCRYPTION_KEY") ? [] : ["MITIGO_ENCRYPTION_KEY"]);
// The settings each object-store driver needs, in the order an operator should
// fill them in. Names only, never values.
const DRIVER_ENV = {
  b2: ["B2_KEY_ID", "B2_APP_KEY", "B2_BUCKET", "B2_ENDPOINT"],
  tigris: ["TIGRIS_ACCESS_KEY_ID", "TIGRIS_SECRET_ACCESS_KEY", "TIGRIS_BUCKET"],
  idrive: [
    "IDRIVE_E2_ACCESS_KEY_ID",
    "IDRIVE_E2_SECRET_ACCESS_KEY",
    "IDRIVE_E2_BUCKET",
    "IDRIVE_E2_ENDPOINT",
  ],
};
const DRIVER_LABEL = { b2: "Backblaze B2", tigris: "Tigris", idrive: "IDrive e2" };
const misconfigNote = () => {
  const missing = missingServerEnv();
  // Attachment storage: report the active driver and, when an object store is
  // asked for but cannot activate, every setting it is still missing - names
  // only, never values. Supabase remains the driver in that case, so uploads
  // keep working; the note points at the half-finished switch.
  const notes = {};
  const want = String(process.env["MITIGO_STORAGE_DRIVER"] || "")
    .trim()
    .toLowerCase();
  const declared = DRIVER_ENV[want];
  if (declared) {
    const need = declared.filter((k) => !presentEnv(k));
    // A present but malformed endpoint gets its own line; a missing one is
    // already named above.
    if (
      want === "b2" &&
      !need.includes("B2_ENDPOINT") &&
      !/^https:\/\/[^/\s]+$/i.test(String(process.env["B2_ENDPOINT"] || "").trim())
    )
      need.push("B2_ENDPOINT (must be an https:// host)");
    if (want === "idrive") {
      // Unlike B2's endpoint, IDrive's is per-bucket cluster host and has no
      // default, so an unset one is already named as missing; a malformed one
      // gets its own line.
      if (
        !need.includes("IDRIVE_E2_ENDPOINT") &&
        !/^https:\/\/[^/\s]+$/i.test(String(process.env["IDRIVE_E2_ENDPOINT"] || "").trim())
      )
        need.push("IDRIVE_E2_ENDPOINT (must be an https:// host)");
    }
    if (want === "tigris") {
      // The endpoint has a working default (https://t3.storage.dev), so an
      // unset one is fine; a malformed one is not.
      const ep = String(process.env["TIGRIS_ENDPOINT"] || "").trim();
      if (ep && !/^https:\/\/[^/\s]+$/i.test(ep))
        need.push("TIGRIS_ENDPOINT (must be an https:// host)");
      // A dotted bucket fails virtual-host addressing even though it is set.
      // Virtual-hosted addressing puts the bucket in the subdomain, which a dot
      // breaks. Report it the same way as a missing setting.
      if (presentEnv("TIGRIS_BUCKET") && String(process.env["TIGRIS_BUCKET"]).includes("."))
        need.push("TIGRIS_BUCKET (no dots - Tigris addresses the bucket in the hostname)");
    }
    notes.storage = need.length
      ? {
          driver: "supabase",
          wanted: want,
          missing: need,
          note: `MITIGO_STORAGE_DRIVER=${want} is set but ${DRIVER_LABEL[want]} is not fully configured (${need.join(", ")}). Uploads still use Supabase Storage.`,
        }
      : { driver: want };
  }
  // The stack is what uploads actually use, primary then overflow. Report it
  // when there is more than one bucket, and name a half-configured overflow
  // bucket (extra settings present, driver not usable) without ever echoing a
  // value.
  const stack = uploadDriverStack(process.env);
  if (notes.storage && stack.length > 1) notes.storage.stack = stack;
  if (notes.storage) {
    const half = Object.entries(DRIVER_ENV)
      .filter(([d]) => d !== stack[0] && !objectDriverReady(d, process.env))
      .filter(([, keys]) => keys.some((k) => presentEnv(k)))
      .map(([d, keys]) => ({
        driver: d,
        missing: keys.filter((k) => !presentEnv(k)),
      }));
    if (half.length) notes.storage.overflowIncomplete = half;
  }
  return {
    ...(missing.length
      ? {
          misconfigured: true,
          missing,
          note: `Server environment is incomplete (${missing.join(", ")}). Pages load but database-backed API calls fail until these are set.`,
        }
      : {}),
    ...(notes.storage ? { storage: notes.storage } : {}),
  };
};

/** misconfigNote() that can never throw - health must answer even when env is broken. */
const safeMisconfigNote = () => {
  try {
    return misconfigNote();
  } catch {
    return {};
  }
};
on(
  "GET",
  "/api/public/health",
  async () => {
    try {
      if (!healthSamples.length || Date.now() - healthLastProbe > 60000) {
        await startHealthProbe();
      }
      const v = healthView();
      // A deployment that is missing server secrets loads fine but every database
      // call fails; say so here so uptime monitors and the /status page point at
      // the real cause instead of a bare "degraded".
      return {
        status: v.status,
        dependenciesUp: v.dependenciesUp,
        at: v.at,
        services: Object.fromEntries(
          Object.entries(v.services).map(([k, s]) => [
            k,
            { ok: s.ok, ms: s.ms, uptimePct: s.uptimePct },
          ]),
        ),
        ...safeMisconfigNote(),
      };
    } catch (e) {
      // A monitor polling this endpoint must get an answer (never a 500) so a
      // single failed probe is not mistaken for a dead deployment.
      console.error("Public health probe error", e?.message);
      return {
        status: "degraded",
        at: healthSamples.length ? healthSamples[healthSamples.length - 1].at : null,
        services: {},
        ...safeMisconfigNote(),
      };
    }
  },
  { public: true },
);

on(
  "GET",
  "/api/public/projects",
  async ({ user }) => {
    const signedIn = !!user;
    let memberPids = new Set(),
      projects = [];
    try {
      memberPids = new Set(
        signedIn
          ? (
              await q(
                T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
              )
            ).map((m) => m.project_id)
          : [],
      );
      projects = await q(T("projects").select("*").order("created_at", { ascending: false }));
    } catch {
      return { projects: [] };
    }
    const visible = [];
    for (const p of projects) {
      if (memberPids.has(p.id)) continue;
      const access = accessOf(await rulesFor(p.id));
      if (!canViewNonMember(access, { signedIn })) continue;
      visible.push({ p, access });
    }
    if (!visible.length) return { projects: [] };
    const reps = await q(
      T("reports")
        .select("project_id,status,severity")
        .in(
          "project_id",
          visible.map((v) => v.p.id),
        ),
    ).catch(() => []);
    const counts = {};
    for (const r of reps) {
      const c =
        counts[r.project_id] ||
        (counts[r.project_id] = { total: 0, open: 0, closed: 0, bySeverity: {} });
      c.total++;
      if (CLOSED_SET.includes(r.status)) c.closed++;
      else c.open++;
      c.bySeverity[r.severity] = (c.bySeverity[r.severity] || 0) + 1;
    }
    return {
      projects: visible.map(({ p, access }) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        prefix: p.prefix,
        visibility: access.visibility,
        confidentiality: access.confidentiality,
        guestAccess: access.guestAccess,
        joinPolicy: access.joinPolicy,
        canAskToJoin: access.joinPolicy !== "invite" && !!user,
        createdAt: p.created_at,
        counts: counts[p.id] || { total: 0, open: 0, closed: 0, bySeverity: {} },
      })),
    };
  },
  { public: true },
);

on(
  "GET",
  "/api/public/projects/:id",
  async ({ user, params }) => {
    let p = null;
    try {
      p = await one(T("projects").select("*").eq("id", params.id));
    } catch {
      p = null;
    }
    if (!p) fail(404, "Project not found");
    const access = accessOf(await rulesFor(p.id));
    const isMember = user ? !!(await memberOf(p.id, user.id)) : false;

    if (!isMember && !canViewNonMember(access, { signedIn: !!user }))
      fail(404, "Project not found");
    const [reps, members, assets, owner] = await Promise.all([
      q(
        T("reports")
          .select("ref_id,title,severity,status,type,cve,cvss,created_at,closed_at")
          .eq("project_id", p.id)
          .order("created_at", { ascending: false }),
      ),
      q(
        T("members")
          .select("user_id,role,custom_role")
          .eq("project_id", p.id)
          .eq("status", "active"),
      ),
      q(T("assets").select("name,type,env,criticality").eq("project_id", p.id).order("created_at")),
      one(T("profiles").select("name").eq("id", p.owner_id)),
    ]);
    const ids = [...new Set(members.map((m) => m.user_id))];
    const names = ids.length
      ? Object.fromEntries(
          (await q(T("profiles").select("id,name").in("id", ids))).map((u) => [u.id, u.name]),
        )
      : {};
    return {
      project: {
        id: p.id,
        name: p.name,
        description: p.description,
        prefix: p.prefix,
        visibility: access.visibility,
        confidentiality: access.confidentiality,
        guestAccess: access.guestAccess,
        ownerName: owner?.name || "Unknown",
        createdAt: p.created_at,
      },
      reports: reps.map((r) =>
        publicReportSummary({
          refId: r.ref_id,
          title: r.title,
          severity: r.severity,
          status: r.status,
          type: r.type,
          cve: r.cve,
          cvss: r.cvss,
          createdAt: r.created_at,
          closedAt: r.closed_at,
        }),
      ),
      members: members.map((m) => ({
        name: names[m.user_id] || "Unknown",
        role: m.role === "custom" ? m.custom_role : m.role,
      })),
      assets: assets.map((a) => ({
        name: a.name,
        type: a.type,
        env: a.env,
        criticality: a.criticality,
      })),
    };
  },
  { public: true },
);

on(
  "GET",
  "/api/public/stats",
  async ({ user }) => {
    const signedIn = !!user;
    let memberPids = new Set(),
      projects = [];
    try {
      memberPids = new Set(
        signedIn
          ? (
              await q(
                T("members").select("project_id").eq("user_id", user.id).eq("status", "active"),
              )
            ).map((m) => m.project_id)
          : [],
      );
      projects = await q(T("projects").select("id").order("created_at", { ascending: false }));
    } catch {
      return {
        projects: 0,
        reports: { total: 0, open: 0, closed: 0 },
        bySeverity: {},
        byStatus: {},
        generatedAt: new Date().toISOString(),
      };
    }
    const visibleIds = [];
    for (const p of projects) {
      if (memberPids.has(p.id)) continue;
      const access = accessOf(await rulesFor(p.id));
      if (!canViewNonMember(access, { signedIn })) continue;
      visibleIds.push(p.id);
    }
    const bySeverity = {},
      byStatus = {};
    let total = 0,
      open = 0,
      closed = 0;
    if (visibleIds.length) {
      const reps = await q(
        T("reports").select("status,severity").in("project_id", visibleIds),
      ).catch(() => []);
      for (const r of reps) {
        total++;
        if (CLOSED_SET.includes(r.status)) closed++;
        else open++;
        bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1;
        byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      }
    }
    return {
      projects: visibleIds.length,
      reports: { total, open, closed },
      bySeverity,
      byStatus,
      generatedAt: new Date().toISOString(),
    };
  },
  { public: true },
);

on("GET", "/api/public/cve/:id", async ({ params }) => cveLookup(params.id), { public: true });

async function escalate(reports, rules, members) {
  const today = now().slice(0, 10);
  const nowMs = Date.now();
  const dueOf = (r) => {
    const rl = rules[r.project_id];
    const created = new Date(r.created_at).getTime();
    const sla = rl?.sla?.[r.severity] ?? 30;
    return rl?.businessDaysSla
      ? addBusinessDays(created, sla, rl.slaHolidays || [])
      : created + sla * 864e5;
  };
  const active = reports.filter((r) => !CLOSED_SET.includes(r.status) && r.status !== "Draft");
  const overdue = active.filter((r) => rules[r.project_id]?.escalateOverdue && dueOf(r) < nowMs);
  const dueSoon = active.filter((r) => {
    const rl = rules[r.project_id];
    if (!rl?.slaWarn || !(Number(rl.slaWarnDays) > 0)) return false;
    const left = dueOf(r) - nowMs;
    return left >= 0 && left <= rl.slaWarnDays * 864e5;
  });

  const staleFixed = reports.filter((r) => {
    const rl = rules[r.project_id];
    if (r.status !== "Fixed" || !(Number(rl?.staleFixedWarnDays) > 0) || !r.fix?.at) return false;
    return nowMs - new Date(r.fix.at).getTime() > rl.staleFixedWarnDays * 864e5;
  });
  const staleDrafts = reports.filter((r) => {
    const rl = rules[r.project_id];
    if (r.status !== "Draft" || !(Number(rl?.staleDraftDays) > 0)) return false;
    return nowMs - new Date(r.created_at).getTime() > rl.staleDraftDays * 864e5;
  });
  const candidates = [
    ...overdue.map((r) => ({ r, warn: false })),
    ...dueSoon.map((r) => ({ r, warn: true })),
    ...staleFixed.map((r) => ({ r, warn: false, stale: true })),
    ...staleDrafts.map((r) => ({ r, warn: false, draft: true })),
  ];
  void runRetention(reports, rules).catch(() => {});
  if (!candidates.length) return;
  const fresh = await q(
    T("sla_log")
      .upsert(
        candidates.map(({ r }) => ({ report_id: r.id, day: today })),
        { onConflict: "report_id,day", ignoreDuplicates: true },
      )
      .select(),
  );
  const ids = new Set(fresh.map((x) => x.report_id));
  await notifyMany(
    candidates
      .filter(({ r }) => ids.has(r.id))
      .flatMap(({ r, warn, stale, draft }) => {
        const sla = rules[r.project_id].sla[r.severity] ?? 30;
        const managers = members.filter(
          (m) =>
            m.project_id === r.project_id &&
            m.status === "active" &&
            MANAGER_ROLES.includes(m.role),
        );
        if (draft) {
          const days = Math.floor((nowMs - new Date(r.created_at).getTime()) / 864e5);
          const text = `Your draft ${r.ref_id} "${r.title}" has been sitting for ${days} day(s) - publish it or discard it`;
          return r.reporter_id
            ? [{ userId: r.reporter_id, text, reportId: r.id, kind: "sla" }]
            : [];
        }
        if (stale) {
          const days = Math.floor((nowMs - new Date(r.fix.at).getTime()) / 864e5);
          const text = `${r.ref_id} was marked fixed ${days} day(s) ago and is still waiting for retest`;
          return [
            { userId: r.reporter_id, text, reportId: r.id, kind: "sla" },
            ...(r.assignee_id && r.assignee_id !== r.reporter_id
              ? [{ userId: r.assignee_id, text, reportId: r.id, kind: "sla" }]
              : []),
          ];
        }
        const text = warn
          ? `SLA due soon: ${r.ref_id} (${r.severity}) is due in ${Math.max(0, Math.ceil((dueOf(r) - nowMs) / 864e5))} day(s)`
          : `SLA overdue: ${r.ref_id} is past its ${sla}-day ${r.severity} SLA`;
        return [
          ...managers.map((m) => ({ userId: m.user_id, text, reportId: r.id, kind: "sla" })),
          {
            userId: r.assignee_id,
            text: warn
              ? `SLA warning: ${r.ref_id} is due soon`
              : `SLA warning: ${r.ref_id} is overdue`,
            reportId: r.id,
            kind: "sla",
          },
        ];
      }),
  );
  for (const pid of [
    ...new Set(candidates.filter(({ r }) => ids.has(r.id)).map(({ r }) => r.project_id)),
  ]) {
    const refs = candidates
      .filter(({ r }) => ids.has(r.id) && r.project_id === pid)
      .map(({ r, warn }) => ({ refId: r.ref_id, severity: r.severity, dueSoon: warn }));
    void fireWebhooks(pid, "sla breach", { findings: refs });
  }
}

let retentionRunning = false;
async function runRetention(reports, rules) {
  if (retentionRunning) return;
  retentionRunning = true;
  try {
    const nowMs = Date.now();
    const byProject = {};
    for (const r of reports || [])
      (byProject[r.project_id] = byProject[r.project_id] || []).push(r);
    for (const pid of Object.keys(byProject)) {
      const rl = rules[pid] || {};
      const closedDays = Number(rl.retentionClosedDays) > 0 ? Number(rl.retentionClosedDays) : 0;
      if (closedDays) {
        const cutoff = nowMs - closedDays * 864e5;
        const doomed = byProject[pid]
          .filter(
            (r) => r.status === "Closed" && r.closed_at && new Date(r.closed_at).getTime() < cutoff,
          )
          .slice(0, 200);
        for (const r of doomed) {
          const gone = await q(
            T("files").select("id,storage_path,storage_driver").eq("report_id", r.id),
          ).catch(() => []);
          await q(T("files").delete().eq("report_id", r.id)).catch(() => {});
          for (const f of gone || []) {
            if (f.storage_path)
              await removeStoredObject(f.storage_path, f.storage_driver || "").catch(() => {});
          }
          await q(T("comments").delete().eq("report_id", r.id)).catch(() => {});
          await q(T("report_history").delete().eq("report_id", r.id)).catch(() => {});
          await q(T("report_watchers").delete().eq("report_id", r.id)).catch(() => {});
          await q(T("reports").delete().eq("id", r.id)).catch(() => {});
        }
        if (doomed.length)
          await audit(
            pid,
            "system",
            "Retention purge: permanently deleted " + doomed.length + " closed report(s)",
            "Retention",
          );
      }
      const auditDays = Number(rl.retentionAuditDays) > 0 ? Number(rl.retentionAuditDays) : 0;
      if (auditDays) {
        const cutoffIso = new Date(nowMs - auditDays * 864e5).toISOString();
        const res = await q(
          T("audit").delete().eq("project_id", pid).lt("created_at", cutoffIso).select("id"),
        ).catch(() => []);
        if (res?.length)
          await audit(
            pid,
            "system",
            "Retention purge: deleted " + res.length + " old audit row(s)",
            "Retention",
          );
      }
    }
  } finally {
    retentionRunning = false;
  }
}

on("GET", "/api/state", async ({ user, profile }) => {
  const mine = await q(T("members").select("*").eq("user_id", user.id).eq("status", "active"));
  const pids = [...new Set(mine.map((m) => m.project_id))];
  const scoped = (table, columns, order = "created_at", asc = true) =>
    pids.length
      ? all(() =>
          T(table)
            .select(columns)
            .in("project_id", pids)
            .order(order, { ascending: asc })
            .order(table === "rules" ? "project_id" : "id"),
        )
      : Promise.resolve([]);

  const [
    projects,
    members,
    assets,
    reports,
    hist,
    comments,
    files,
    customRoles,
    ruleRows,
    webhooks,
  ] = await Promise.all([
    pids.length ? q(T("projects").select("*").in("id", pids).order("created_at")) : [],
    scoped("members", "*", "invited_at"),
    scoped("assets", "*"),
    scoped("reports", "*", "created_at", false),
    scoped("report_history", "*", "at"),
    scoped("comments", "*"),
    scoped("files", "id,report_id,name,mime,size,uploaded_by,created_at"),
    scoped("custom_roles", "*", "name"),
    scoped("rules", "*", "project_id"),
    scoped("webhooks", "*"),
  ]);
  const rules = Object.fromEntries(
    pids.map((pid) => [
      pid,
      { ...defaultRules(), ...(ruleRows.find((r) => r.project_id === pid)?.data || {}) },
    ]),
  );
  await escalate(reports, rules, members);

  const permsByPid = {};
  for (const m of mine)
    permsByPid[m.project_id] =
      m.role === "custom"
        ? customRoles.find((c) => c.project_id === m.project_id && c.name === m.custom_role)
            ?.perms || []
        : ROLE_PERMS[m.role] || [];
  const managePids = mine
    .filter(
      (m) =>
        permsByPid[m.project_id].includes("manage_members") ||
        permsByPid[m.project_id].includes("manage_integrations"),
    )
    .map((m) => m.project_id);

  const myEmail = String(profile?.email || user.email || "").toLowerCase();
  const requests = managePids.length
    ? await q(T("members").select("*").in("project_id", managePids).eq("status", "requested"))
    : [];
  const userIds = [
    ...new Set(
      members
        .map((m) => m.user_id)
        .concat(
          requests.map((r) => r.user_id),
          [user.id],
        ),
    ),
  ];
  // Each of these is a separate HTTP round trip to Postgres. Skip the ones with
  // nothing to ask for (an empty .in([]) still costs a request; a brand-new
  // account was paying for seven of them), and let the account-wide lookups run
  // alongside the project-scoped batch above instead of after it.
  const accountWide = Promise.all([
    q(
      T("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100),
    ).catch(() => []),
    q(T("report_watchers").select("report_id").eq("user_id", user.id)).catch(() => []),
    q(T("project_watchers").select("project_id").eq("user_id", user.id)).catch(() => []),
    q(T("organizations").select("*")).catch(() => []),
    // Fetch a wider pool than the 20 shown: the project filter runs after this,
    // so a limit of 20 would let other tenants' project posts crowd out your own.
    q(T("announcements").select("*").order("created_at", { ascending: false }).limit(200)).catch(
      () => [],
    ),
  ]);
  const [profiles, invites, myInvites, auditRows, apiKeys] = await Promise.all([
    userIds.length ? q(T("profiles").select("*").in("id", userIds)) : [],
    managePids.length
      ? q(T("invites").select("*").in("project_id", managePids).eq("status", "pending"))
      : [],
    myEmail ? q(T("invites").select("*").eq("email", myEmail).eq("status", "pending")) : [],
    pids.length
      ? q(
          T("audit")
            .select("*")
            .in("project_id", pids)
            .order("created_at", { ascending: false })
            .limit(300),
        )
      : [],
    managePids.length
      ? q(
          T("api_keys")
            .select(
              "id,project_id,name,prefix,created_at,last_used_at,expires_at,scopes,allowed_ips",
            )
            .in("project_id", managePids),
        )
      : [],
  ]);
  const [notifications, watchedRows, watchedProjRows, orgRows, announcementRows] =
    await accountWide;

  const users = Object.fromEntries(
    profiles.map((p) => {
      const u = publicUser(p);
      return [
        u.id,
        {
          id: u.id,
          name: u.name || u.email,
          email: u.email,
          jobRole: u.jobRole,
          org: u.org,
          tz: u.tz,
          skills: u.skills,
          hasAvatar: u.hasAvatar,
          avatarUrl: u.avatarUrl,
        },
      ];
    }),
  );
  // Group child rows once. Filtering the whole history/comments/files array
  // for every report is quadratic on a busy project and this runs on every
  // state refresh (60s, visibility change, and after every action).
  const byReport = (rows) => {
    const m = new Map();
    for (const row of rows) {
      const list = m.get(row.report_id);
      if (list) list.push(row);
      else m.set(row.report_id, [row]);
    }
    return m;
  };
  const histByReport = byReport(hist);
  const commentsByReport = byReport(comments);
  const filesByReport = byReport(files);
  const invite = (i) => ({
    id: i.id,
    projectId: i.project_id,
    email: i.email,
    role: i.role,
    token: i.token,
    expiresAt: i.expires_at,
    status: i.status,
    invitedBy: i.invited_by,
  });

  return {
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      prefix: p.prefix,
      ownerId: p.owner_id,
      orgId: p.org_id || "",
      deletedAt: p.deleted_at || null,
    })),
    members: members.map((m) => ({
      id: m.id,
      projectId: m.project_id,
      userId: m.user_id,
      role: m.role,
      customRole: m.custom_role,
      status: m.status,
    })),
    users,

    assets: await Promise.all(
      assets.map(async (a) => ({
        id: a.id,
        projectId: a.project_id,
        parentId: a.parent_id,
        name: a.name,
        type: a.type,
        url: a.url,
        env: a.env,
        ownerId: a.owner_id,
        criticality: a.criticality,
        stack: a.stack,
        scope: a.scope,
        creds: permsByPid[a.project_id]?.includes("manage_assets")
          ? await decryptAsync(a.creds)
          : "",
      })),
    ),
    reports: reports.map((r) => {
      const pd = parseDetails(r.description);
      return {
        id: r.id,
        refId: r.ref_id,
        seq: r.seq,
        projectId: r.project_id,
        title: r.title,
        assetId: r.asset_id,
        endpoint: r.endpoint,
        type: r.type,
        cwe: r.cwe,
        owasp: r.owasp,
        cve: r.cve,
        cvss: r.cvss,
        cvssVersion: r.cvss_version,
        cvssVector: r.cvss_vector,
        severity: r.severity,
        status: r.status,
        description: pd.clean,
        details: pd.details,
        impact: r.impact,
        steps: r.steps,
        poc: r.poc,
        remediation: r.remediation,
        refs: r.refs,
        tags: r.tags,
        pocLinks: pd.details.pocLinks || "",
        reporterId: r.reporter_id,
        assigneeId: r.assignee_id,
        discoveryDate: r.discovery_date,
        dueDate: r.due_date,
        fix: r.fix,
        reval: r.reval,
        closedAt: r.closed_at,
        createdAt: r.created_at,
        deletedAt: r.deleted_at || null,
        updatedAt: r.updated_at || null,
        updatedBy: r.updated_by || "",
        approvals:
          r.approvals && !Array.isArray(r.approvals) && typeof r.approvals === "object"
            ? r.approvals
            : null,
        commentsDisabled: !!r.comments_disabled,
        history: (histByReport.get(r.id) || []).map((h) => ({
          status: h.status,
          who: h.who,
          at: h.at,
        })),
        comments: (commentsByReport.get(r.id) || []).map((c) => ({
          id: c.id,
          who: c.who,
          authorId: c.who,
          text: c.text,
          at: c.created_at,
          reactions: normalizeReactions(c.reactions),
          kind: c.kind || "comment",
          parentId: c.parent_id || null,
          actions:
            c.actions && !Array.isArray(c.actions) && typeof c.actions === "object"
              ? c.actions
              : null,
          editedAt: c.edited_at || null,
        })),
        files: (filesByReport.get(r.id) || []).map((f) => ({
          id: f.id,
          name: f.name,
          mime: f.mime,
          size: f.size,
          uploadedBy: f.uploaded_by,
          at: f.created_at,
        })),
      };
    }),
    rules,
    roles: Object.fromEntries(
      pids.map((pid) => [
        pid,
        customRoles
          .filter((c) => c.project_id === pid)
          .map((c) => ({ id: c.id, name: c.name, perms: c.perms })),
      ]),
    ),
    invites: invites.map(invite).concat(myInvites.map((i) => ({ ...invite(i), forMe: true }))),
    joinRequests: requests.map((m) => ({
      id: m.id,
      projectId: m.project_id,
      userId: m.user_id,
      role: m.role,
      status: "requested",
      at: m.invited_at,
    })),

    audit: auditRows
      .filter(
        (a) =>
          permsByPid[a.project_id]?.includes("view_audit") ||
          permsByPid[a.project_id]?.includes("export"),
      )
      .map((a) => ({
        id: a.id,
        at: a.created_at,
        who: a.who,
        action: a.action,
        item: a.item,
        projectId: a.project_id,
      })),
    notifications: notifications.map((n) => ({
      id: n.id,
      userId: n.user_id,
      text: n.text,
      reportId: n.report_id,
      kind: n.kind,
      read: n.read,
      at: n.created_at,
    })),
    watchedIds: (watchedRows || []).map((w) => w.report_id),
    watchedProjectIds: (watchedProjRows || []).map((w) => w.project_id),
    storage: {
      byProject: Object.fromEntries(
        pids.map((pid) => [
          pid,
          {
            bytes: files
              .filter((f) => reports.some((r) => r.id === f.report_id && r.project_id === pid))
              .reduce((n, f) => n + Number(f.size || 0), 0),
            quotaMb:
              Number(rules[pid]?.storageQuotaMb) > 0
                ? Number(rules[pid].storageQuotaMb)
                : PROJECT_FILE_DEFAULTS.storageQuotaMb,
            maxFileSizeMb:
              Number(rules[pid]?.maxFileSizeMb) > 0
                ? Number(rules[pid].maxFileSizeMb)
                : PROJECT_FILE_DEFAULTS.maxFileSizeMb,
          },
        ]),
      ),
      totalBytes: files.reduce((n, f) => n + Number(f.size || 0), 0),
      // The ceilings the server enforces (one project, one owner, the whole
      // deployment). Shown in the Storage card; not editable from the UI. The
      // deployment total is summed over the whole stack (B2 + Tigris = 15 GB)
      // so the card reflects the space actually available.
      caps: {
        ...storageCapsSummary(process.env, activeDriver()),
        totalMb: stackTotalMb(process.env),
      },
      driver: activeDriver(),
      // The buckets uploads may use, primary first. Empty on a legacy
      // Supabase-only deployment.
      stack: uploadDriverStack(process.env),
    },
    organizations: (orgRows || [])
      .filter(
        (o) =>
          o.created_by === user.id ||
          pids.some((pid) => (projects || []).some((p) => p.id === pid && p.org_id === o.id)),
      )
      .map((o) => ({
        id: o.id,
        name: o.name,
        color: o.color || "",
        archived: !!o.archived,
        createdBy: o.created_by,
      })),
    // Same scoping as GET /api/announcements: workspace-wide posts (project_id '')
    // plus the ones for projects this account is a member of. Without the pids
    // filter a project's announcement text was readable by every signed-in user.
    announcements: (announcementRows || [])
      .filter(
        (a) =>
          (!a.expires_at || new Date(a.expires_at).getTime() > Date.now()) &&
          (!a.project_id || pids.includes(a.project_id)),
      )
      .slice(0, 20)
      .map((a) => ({
        id: a.id,
        text: a.text,
        kind: a.kind || "info",
        projectId: a.project_id || "",
        createdBy: a.created_by,
        at: a.created_at,
      })),
    apiKeys,

    webhooks: webhooks
      .filter((w) => managePids.includes(w.project_id))
      .map((w) => ({
        id: w.id,
        url: w.url,
        events: w.events,
        format: normalizeWebhookFormat(w.format),
        hasSigningSecret: !!w.signing_secret_enc,
        projectId: w.project_id,
      })),
  };
});

const loginSeen = new Map();

// A short, human label for the browser that just signed in - derived from the
// User-Agent so the account's own log says something useful without storing a
// fingerprint. No IP is kept in the clear (only a truncated hash).
const deviceLabelOf = (ua) => {
  const s = String(ua || "");
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /Chrome\//.test(s)
      ? "Chrome"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Safari\//.test(s)
          ? "Safari"
          : "Browser";
  const os = /Windows/.test(s)
    ? "Windows"
    : /Android/.test(s)
      ? "Android"
      : /iPhone|iPad/.test(s)
        ? "iOS"
        : /Mac OS/.test(s)
          ? "macOS"
          : /Linux/.test(s)
            ? "Linux"
            : "unknown OS";
  return `${browser} on ${os}`.slice(0, 80);
};

// Activity kinds worth keeping in the account's own log: every one is something
// the account holder did or caused, never a routine read. Written out of band
// (void) so a logging failure can never fail the request that triggered it.
const ACTIVITY_KINDS = {
  "POST /api/me/export": "data-export",
  "POST /api/me/delete": "deletion-request",
  "POST /api/me/signout-everywhere": "sign-out-everywhere",
  "POST /api/me/avatar": "avatar-changed",
  "POST /api/me/email": "email-change-requested",
  "POST /api/projects": "project-created",
  "DELETE /api/projects": "project-deleted",
  "POST /api/projects/:pid/invite": "invite-created",
  "DELETE /api/invites/:id": "invite-revoked",
  "POST /api/invites/accept": "invite-accepted",
  "POST /api/invites/:id/approve": "join-approved",
  "POST /api/invites/:id/reject": "join-rejected",
  "PATCH /api/members/:id": "member-changed",
  "DELETE /api/members/:id": "member-removed",
  "POST /api/keys": "api-key-created",
  "DELETE /api/keys/:id": "api-key-revoked",
  "POST /api/webhooks": "webhook-created",
  "DELETE /api/webhooks/:id": "webhook-deleted",
  "PATCH /api/projects/:pid/rules": "rules-changed",
  "POST /api/projects/:pid/join": "join-requested",
  "POST /api/reports": "report-created",
  "DELETE /api/reports/:id": "report-deleted",
  "POST /api/me/connections": "backup-destination-added",
  "DELETE /api/me/connections/:id": "backup-destination-removed",
  "POST /api/me/connections/:id/run": "backup-run",
  "POST /api/orgs": "org-created",
};

// Record an account-scoped activity row. Called after a successful mutation,
// never awaited (logging must not slow or fail the action).
const recordActivity = (userId, kind, detail) => {
  if (!userId || !kind) return;
  void q(
    T("activity_events").insert({
      id: uid("ae"),
      user_id: userId,
      kind: String(kind).slice(0, 40),
      detail: String(detail || "").slice(0, 200),
    }),
  ).catch(() => {});
};

// The caller's address, taken from the end of the chain a trusted proxy writes.
// A client can set any value it likes at the front of x-forwarded-for, so the
// left-most entry is attacker-controlled and gives a fresh rate-limit bucket per
// request. Vercel overwrites x-forwarded-for with the connecting address (one
// entry); behind another proxy the real address is the right-most entry.
// Unparseable / missing returns '', which the caller treats as one shared bucket.
const clientIpOf = (request) => {
  const xff = request.headers.get("x-forwarded-for") || "";
  const parts = xff
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const candidate = parts.length ? parts[parts.length - 1] : "";
  if (candidate && /^[0-9a-fA-F:.]{3,45}$/.test(candidate)) return candidate;
  return "";
};

const rateWindowMs = 60000;
// A counting window per key, not a list of timestamps: memory is one number per
// key and the cost per request is O(1) instead of filtering a growing array -
// an attacker cannot inflate either by hammering. Bounded at 20k keys: when it
// is full the oldest-expired entries are dropped, and if nothing has expired the
// new key simply shares the last bucket's answer rather than growing the map.
const rateBuckets = new Map(); // key -> { n, resetAt }
const rateMaxKeys = 20000;
const rateHit = (key, limit) => {
  const nowMs = Date.now();
  let b = rateBuckets.get(key);
  if (!b || nowMs >= b.resetAt) {
    if (rateBuckets.size >= rateMaxKeys) {
      for (const [k, v] of rateBuckets) if (nowMs >= v.resetAt) rateBuckets.delete(k);
    }
    b = { n: 0, resetAt: nowMs + rateWindowMs };
    rateBuckets.set(key, b);
  }
  b.n += 1;
  return b.n > limit;
};

// What the limiter actually enforces, in one place so the Explore page and the
// health endpoint describe the same numbers the code uses.
const RATE_POLICY = [
  { key: "gate", label: "Connections per IP (pre-auth)", perMinute: 600, scope: "any request" },
  { key: "pubx", label: "Public API per IP", perMinute: 60, scope: "/api/public/*" },
  { key: "pub", label: "Public / unauthenticated routes", perMinute: 300, scope: "route.public" },
  { key: "invite", label: "Invite accept per IP", perMinute: 10, scope: "/api/invites/accept" },
  { key: "join", label: "Join per IP", perMinute: 30, scope: "*/join" },
  {
    key: "write",
    label: "Writes per account",
    perMinute: 120,
    scope: "POST /api/reports|/api/projects/*",
  },
  { key: "state", label: "State polls per account", perMinute: 120, scope: "/api/state" },
  { key: "cve", label: "Connector lookups per IP", perMinute: 120, scope: "/api/connectors/*" },
  { key: "health", label: "Health checks per account", perMinute: 30, scope: "/api/health" },
  {
    key: "test",
    label: "Connection tests/runs per account",
    perMinute: 20,
    scope: "POST */test|*/run",
  },
];

// Bounded so a caller cannot grow the map by rotating the key; the numbers are
// what the limiter would allow, not a live probe of anyone's bucket.
on("GET", "/api/rate-limit/policy", async () => ({
  ok: true,
  windowMs: rateWindowMs,
  maxBuckets: rateMaxKeys,
  activeBuckets: rateBuckets.size,
  policy: RATE_POLICY,
  note: "Counters are in-memory per server instance: a fleet of N instances allows up to N x these limits.",
}));

const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });

// The path alone, for logging: query strings can carry a share token.
// A short id for one request, echoed in the response of a 500 so a user can
// quote it and the log line can be found. No secret, no token, no body.
const requestIdOf = (request) => {
  try {
    const h = request?.headers?.get?.("x-request-id");
    if (h) return String(h).slice(0, 64);
  } catch {
    /* ignore */
  }
  return Math.random().toString(36).slice(2, 10);
};

/**
 * Log one server-side failure: method, path, id and the error's own code and
 * message. Never the request body and never a header value, so a log line can
 * be shared while debugging without leaking a token or a password.
 */
const logServerError = (request, e, requestId) => {
  console.error(
    `[Mitigo] api error id=${requestId} ${request.method} ${pathOf(request)} code=${e?.code || ""} message=${e?.message || ""}`,
  );
};

const pathOf = (request) => {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "";
  }
};

export async function handleApi(request) {
  try {
    const urlObj = new URL(request.url);
    const path = urlObj.pathname.replace(/\/$/, "");
    let params;
    const route = routes.find((r) => r.method === request.method && (params = r.regex.exec(path)));
    if (!route) return json({ error: "Not found" }, 404);

    const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");

    // Coarse per-IP ceiling applied BEFORE the auth lookup and body read, so a
    // flood of garbage tokens cannot make the server call Supabase Auth on every
    // request (that is a cheap way to burn CPU and a bill). 600 requests a minute
    // is far above any real client and far below what a loop can do.
    const ip0 = clientIpOf(request) || "unknown";
    if (rateHit("gate:" + ip0, 600)) return json({ error: "Too many requests - slow down" }, 429);

    let authUser = null,
      keyProject = null,
      keyProfile = null,
      authFailed = null,
      keyScope = "full";
    if (!token) authFailed = json({ error: "Sign in required" }, 401);
    else if (token.startsWith("mtg_")) {
      const key = await one(T("api_keys").select("*").eq("token_hash", sha256(token)));
      const reqIp = clientIpOf(request);
      if (key?.expires_at && new Date(key.expires_at).getTime() < Date.now())
        authFailed = json({ error: "API key has expired - create a new one in the project" }, 401);
      else if (
        key &&
        String(key.allowed_ips || "").trim() &&
        !String(key.allowed_ips)
          .split(/[\s,]+/)
          .filter(Boolean)
          .includes(reqIp)
      )
        authFailed = json({ error: "API key is not allowed from this IP" }, 403);
      else if (!key) authFailed = json({ error: "Invalid API key" }, 401);
      else if ((await rulesFor(key.project_id)).allowApiKeys === false)
        authFailed = json({ error: "API keys are disabled for this project" }, 403);
      else {
        keyProfile = await one(T("profiles").select("*").eq("id", key.created_by));
        if (!keyProfile) authFailed = json({ error: "Invalid API key" }, 401);
        else {
          authUser = { id: key.created_by, email: keyProfile.email, keyProject: key.project_id };
          keyProject = key.project_id;
          keyScope = key.scopes || "full";
          const lastUsedMs = key.last_used_at ? new Date(key.last_used_at).getTime() : 0;
          if (!lastUsedMs || Date.now() - lastUsedMs > 300000)
            void q(T("api_keys").update({ last_used_at: now() }).eq("id", key.id)).catch(() => {});
        }
      }
    } else {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (error || !data.user) authFailed = json({ error: "Sign in required" }, 401);
      else authUser = data.user;
    }
    if (authFailed) {
      if (!route.public) return authFailed;
      authUser = null;
      keyProject = null;
      keyProfile = null;
    }

    let body = {};
    if (["POST", "PATCH", "DELETE"].includes(request.method)) {
      const text = await request.text();
      if (text.length > 4_000_000) return json({ error: "Request is too large" }, 413);
      try {
        body = JSON.parse(text || "{}") || {};
      } catch {
        return json({ error: "Invalid request" }, 400);
      }
    }
    const profile = keyProfile || (authUser ? await ensureProfile(authUser) : null);

    const ip = ip0;
    if (authUser && !keyProject) {
      const lastLogin = loginSeen.get(authUser.id) || 0;
      if (Date.now() - lastLogin > 3600000) {
        loginSeen.set(authUser.id, Date.now());
        const ua = String(request.headers.get("user-agent") || "").slice(0, 200);
        void q(
          T("login_events").insert({
            id: uid("le"),
            user_id: authUser.id,
            kind: "sign-in",
            ip_hash: sha256(ip).slice(0, 32),
            ua,
            device_name: deviceLabelOf(ua),
          }),
        ).catch(() => {});
      }
    }
    const who = authUser?.id ? "u:" + authUser.id : "ip:" + ip;
    const limited =
      (path === "/api/invites/accept" && rateHit("invite:" + ip, 10)) ||
      (path.endsWith("/join") && rateHit("join:" + ip, 30)) ||
      (request.method === "POST" &&
        (path.endsWith("/test") || path.endsWith("/run")) &&
        rateHit("test:" + who, 20)) ||
      (path.startsWith("/api/connectors/") && rateHit("cve:" + ip, 120)) ||
      (path === "/api/health" && rateHit("health:" + who, 30)) ||
      (route.public && rateHit("pub:" + ip, 300)) ||
      (path.startsWith("/api/public/") && rateHit("pubx:" + ip, 60)) ||
      ((path.startsWith("/api/reports/") || path.startsWith("/api/projects/")) &&
        request.method === "POST" &&
        rateHit("write:" + who, 120)) ||
      (path === "/api/state" && rateHit("state:" + who, 120));
    if (limited) return json({ error: "Too many requests - wait a minute and try again" }, 429);
    const params_ = Object.fromEntries(
      Object.entries(params.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]),
    );

    // The report's project by id, or by reference only when the reference is
    // unique across projects. An ambiguous reference (MTG-0001 in two
    // projects) returns null so the archived/maintenance gate is not applied
    // to the wrong project; the handler's own loadReport then refuses with a
    // 409 naming the ambiguity.
    const projectOfRef = async (ref) => {
      const byId = await one(T("reports").select("project_id").eq("id", ref));
      if (byId) return byId.project_id;
      const rows = await q(T("reports").select("project_id").eq("ref_id", ref));
      const pids = [...new Set((rows || []).map((r) => r.project_id))];
      return pids.length === 1 ? pids[0] : null;
    };
    // The report's project, but only when the report is inside `pid`: used for
    // API keys so a ref shared by two projects can never resolve across them.
    const projectOfRefPinned = async (ref, pid) =>
      (await one(T("reports").select("project_id").eq("id", ref).eq("project_id", pid)))
        ?.project_id ||
      (await one(T("reports").select("project_id").eq("ref_id", ref).eq("project_id", pid)))
        ?.project_id ||
      null;
    const projectOfId = async (table, id) =>
      (await one(T(table).select("project_id").eq("id", id)))?.project_id || null;

    // Public routes answer the same to a key as to anyone else, so the project
    // allowlist applies to authenticated routes only.
    if (keyProject && !route.public) {
      // Default deny: the route must be on the key's scope allowlist, and it
      // must address the key's own project. The old check only looked at the
      // HTTP method, so a comment-scoped key could write anything in the
      // project, and any key could mint or revoke other credentials.
      const denial = apiKeyDenial(route.key, keyScope);
      if (denial) return json({ error: denial }, 403);
      let targetPid = params_.pid || null;
      // A report ref is only unique inside one project (two projects both hand
      // out MTG-0001), so a key's ref lookup is pinned to the key's project
      // and cannot resolve to another tenant's report. A ref that has no match
      // inside the key's project leaves the target unresolved and the handler
      // answers 404, which is what it should do.
      if (!targetPid && params_.ref) targetPid = await projectOfRefPinned(params_.ref, keyProject);
      // The project a key addresses either through the path, an object id or
      // the request body. Anything that resolves to a different project is
      // refused, whatever route it came in on.
      if (!targetPid && params_.id && path.startsWith("/api/files/"))
        targetPid = await projectOfId("files", params_.id);
      if (!targetPid && params_.id && path.startsWith("/api/members/"))
        targetPid = await projectOfId("members", params_.id);
      if (!targetPid && params_.id && path.startsWith("/api/keys/"))
        targetPid = await projectOfId("api_keys", params_.id);
      if (!targetPid && params_.id && path.startsWith("/api/webhooks/"))
        targetPid = await projectOfId("webhooks", params_.id);
      if (!targetPid && params_.id && path.startsWith("/api/assets/"))
        targetPid = await projectOfId("assets", params_.id);
      if (!targetPid && body.projectId) targetPid = String(body.projectId) || null;
      if (targetPid && targetPid !== keyProject)
        return json({ error: "This API key belongs to a different project" }, 403);
    }

    if (["POST", "PATCH", "DELETE"].includes(request.method)) {
      let apid = params_.pid && /(assets|reports)$/.test(path) ? params_.pid : null;
      if (!apid && params_.ref) apid = await projectOfRef(params_.ref);
      if (!apid && params_.id && path.startsWith("/api/files/"))
        apid = await projectOfId("files", params_.id);
      if (!apid && params_.id && path.startsWith("/api/assets/"))
        apid = await projectOfId("assets", params_.id);
      if (apid) {
        const rr = await rulesFor(apid);
        if (rr.admin?.archived)
          return json(
            { error: "This project is archived - a manager can unarchive it in Project settings" },
            403,
          );
        if (
          rr.maintenanceUntil &&
          new Date(rr.maintenanceUntil).getTime() > Date.now() &&
          !(
            authUser &&
            (await permsOf(apid, authUser.id).catch(() => [])).includes("manage_settings")
          )
        )
          return json(
            {
              error:
                "This project is in a maintenance window until " +
                rr.maintenanceUntil +
                " - editing is paused (managers can still make changes)",
            },
            403,
          );
      }
    }

    const out = await route.handler({
      user: authUser,
      profile,
      token,
      params: params_,
      body,
      url: urlObj,
      // The original request, for handlers that need the client address (the
      // signup cap) without threading a separate parameter through the router.
      request,
    });
    // An account-scoped activity line for anything that mutated state, recorded
    // after the handler succeeded so the log never claims an action that failed.
    if (authUser && !keyProject && !(out instanceof Response)) {
      const kind = ACTIVITY_KINDS[`${request.method} ${route.pattern}`];
      if (kind) {
        const target =
          params_.pid ||
          params_.id ||
          params_.ref ||
          String(body?.name || body?.email || "").slice(0, 60);
        recordActivity(authUser.id, kind, target);
      }
    }
    return out instanceof Response ? out : json(out);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    const requestId = requestIdOf(request);
    logServerError(request, e, requestId);
    const res = json({ error: "Server error - please try again", requestId, retryable: true }, 500);
    res.headers.set("X-Request-Id", requestId);
    return res;
  }
}
