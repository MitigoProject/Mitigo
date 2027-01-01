import { packDetails, parseDetails, sanitizeDetails } from "./details.js";
import { ROLE_PERMS, PERMS } from "./roles.js";
import {
  DEFAULT_ACCESS,
  JOIN_POLICY_LABELS,
  VISIBILITY_LABELS,
  accessOf,
  canViewNonMember,
  normalizeAccess,
  publicReportSummary,
  sameAccess,
} from "./access.js";
import { toggleReaction } from "./reactions.js";
import { normalizeWebhookFormat } from "./webhook-format.js";
import { detectAnomalies } from "./detect.js";
import { normalizePocLinks, STORAGE_FULL_HELP } from "./poc-links.js";
import { PROJECT_FILE_DEFAULTS, storageCapsSummary } from "./storage-caps.js";

let connectorsMod = null;
let cvssMod = null;
const loadConnectors = async () => (connectorsMod ??= await import("./connectors.js"));
const loadCvss = async () => (cvssMod ??= await import("./cvss.js"));

export const GUEST_SESSION_KEY = "mitigo-guest-session";
const GUEST_DATA_KEY = "mitigo-guest-data";
const GUEST_DATA_PREFIX = "mitigo-guest-data:"; // older per-account keys, kept for lookup only
const SEVS = ["Critical", "High", "Medium", "Low", "Info"];
const SIDE = ["Reopened", "Risk Accepted", "Duplicate", "False Positive"];
const CLOSED_SET = ["Closed", "Risk Accepted", "Duplicate", "False Positive"];
const WEBHOOK_EVENTS = [
  "status change",
  "closure",
  "report created",
  "comment",
  "sla breach",
  "audit",
];
const EMAIL_OK = (e) => /^\S+@\S+\.\S+$/.test(e);

// Guest-account quotas: a guest workspace is local-only (no account, no server),
// so these are the limits of what one guest can keep in this browser. They are
// deliberately low so guests stay a try-it-out path and a real account is the
// way to do real work. Counted across everything the guest owns.
export const GUEST_LIMITS = {
  maxProjects: 3,
  maxReports: 20,
  maxGuestAccounts: 3,
  maxStoragePerProjectMb: 25,
};

const store = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};

// A guest's own free AI provider key. Guest workspaces live in this browser
// only, so the key does too - it is never sent anywhere except the provider's
// own endpoint. Stored under its own key so switching guest accounts does not
// lose it, and cleared by the same Settings button that saves it.
const GUEST_AI_KEY = "mitigo-guest-ai";
const guestAiKey = () => {
  try {
    const raw = store()?.getItem(GUEST_AI_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && v.provider && v.apiKey ? v : null;
  } catch {
    return null;
  }
};
const storeGuestAiKey = (v) => {
  try {
    store()?.setItem(GUEST_AI_KEY, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
};
const clearGuestAiKey = () => {
  try {
    store()?.removeItem(GUEST_AI_KEY);
  } catch {
    /* storage unavailable: nothing was stored */
  }
};

const nowISO = () => new Date().toISOString();
const uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
const randFrom = (n, alpha) => {
  const buf = new Uint32Array(n);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(buf);
  else for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 4294967295);
  return [...buf].map((v) => alpha[v % alpha.length]).join("");
};

export const newGuestId = () => "GUEST-" + randFrom(6, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");

export const normalizeGuestId = (v) => {
  const s = String(v || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  const core = s.replace(/^GUEST-?/, "");
  return core ? `GUEST-${core}` : "";
};

export const defaultGuestRules = () => ({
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
  digest: { to: "", every: "", lastSent: "" },
  admin: { archived: false, code: "", timezone: "", defaultAssigneeId: "" },
  access: { ...DEFAULT_ACCESS },
});

const tzGuess = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const makeGuestUser = (id, name) => ({
  id,
  email: "",
  name:
    String(name || "")
      .trim()
      .slice(0, 80) || "Guest",
  jobRole: "Guest",
  org: "",
  tz: tzGuess(),
  skills: "",
  theme: "Dark",
  prefs: {},
  avatarUrl: "",
  onboarded: false,
  createdAt: nowISO(),
  isGuest: true,
});

export const emptyGuestWorkspace = (user) => ({
  v: 2,
  users: user ? { [user.id]: user } : {},
  projects: [],
  members: [],
  assets: [],
  reports: [],
  rules: {},
  roles: {},
  invites: [],
  audit: [],
  notifications: [],
  apiKeys: [],
  webhooks: [],
  connections: [],
  watchers: [],
  orgs: [],
  announcements: [],
  shareLinks: [],
  projectWatchers: [],
});

// Guest mode keeps ONE shared workspace per browser so several guest accounts
// can be members of the same project, invite each other and see each other in
// the member list. Each account is a user row in blob.users and the session
// picks which one is signed in. Older single-account blobs still load.
const saveBlob = (blob) => {
  const ls = store();
  if (!ls) throw new Error("This browser blocks local storage - guest mode needs it");
  try {
    ls.setItem(GUEST_DATA_KEY, JSON.stringify(blob));
  } catch {
    throw new Error(
      "Guest storage is full in this browser - delete large attachments or erase guest data, then try again",
    );
  }
};
const loadBlob = () => {
  const ls = store();
  if (!ls) return null;
  try {
    const raw = ls.getItem(GUEST_DATA_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
/** Find a guest account row in the shared workspace, tolerating older blobs. */
const userOf = (blob, id) => {
  if (!blob || !id) return null;
  if (blob.users && blob.users[id]) return blob.users[id];
  if (blob.user && blob.user.id === id) return blob.user;
  return null;
};
const setSession = (guestId) => {
  try {
    store()?.setItem(GUEST_SESSION_KEY, JSON.stringify({ guestId, at: nowISO() }));
  } catch {}
};

/** All guest accounts that live in this browser. */
export function listGuestAccounts() {
  const blob = loadBlob();
  if (!blob) return [];
  const out = [];
  if (blob.users)
    for (const u of Object.values(blob.users))
      out.push({
        id: u.id,
        name: u.name || "",
        email: u.email || "",
        createdAt: u.createdAt || "",
      });
  else if (blob.user)
    out.push({
      id: blob.user.id,
      name: blob.user.name || "",
      email: blob.user.email || "",
      createdAt: blob.user.createdAt || "",
    });
  return out;
}

function addGuestUser(guestId, name) {
  const blob = loadBlob() || emptyGuestWorkspace(null);
  blob.users = blob.users || {};
  blob.users[guestId] = makeGuestUser(guestId, name);
  saveBlob(blob);
}

// A single static browser should not be able to mint unlimited guest
// workspaces: each one is a full set of projects and reports in local
// storage, which multiplies both the storage footprint and the trial
// allowance. Three per browser is the cap; the id itself still transfers
// (resuming an existing id on another device creates it there).
const GUEST_CAP_MESSAGE = (action) =>
  `This browser has reached its guest workspace allowance for now. Sign in with a real account to keep working, or erase a guest workspace on the Profile page before ${action}.`;

const guestUserCount = (blob) => {
  if (!blob) return 0;
  if (blob.users) return Object.keys(blob.users).length;
  return blob.user ? 1 : 0;
};

export function createGuestSession(name) {
  const blob = loadBlob();
  if (guestUserCount(blob) >= GUEST_LIMITS.maxGuestAccounts)
    throw new Error(GUEST_CAP_MESSAGE("creating another"));
  const guestId = newGuestId();
  addGuestUser(guestId, name);
  setSession(guestId);
  return { guestId, resumed: false, created: true };
}

export function resumeGuestSession(input, name) {
  const guestId = normalizeGuestId(input);
  if (guestId.length < 10) throw new Error("Enter the full guest ID (like GUEST-AB12CD)");
  const blob = loadBlob();
  const existing = userOf(blob, guestId);
  if (existing) {
    // A resumed id that was never created in this browser starts fresh, the
    // same way the old single-account path did.
    setSession(guestId);
    return { guestId, resumed: true, created: false };
  }
  // A resumed id that is not already in this browser's workspace is a new
  // workspace here: it counts against the same per-browser cap as a fresh one.
  if (guestUserCount(blob) >= GUEST_LIMITS.maxGuestAccounts)
    throw new Error(GUEST_CAP_MESSAGE("resuming another"));
  addGuestUser(guestId, name);
  setSession(guestId);
  return { guestId, resumed: false, created: true };
}

export function getGuestSession() {
  const ls = store();
  if (!ls) return null;
  try {
    const raw = ls.getItem(GUEST_SESSION_KEY);
    if (!raw) return null;
    const { guestId } = JSON.parse(raw);
    const blob = loadBlob();
    const u = userOf(blob, guestId);
    return u ? { guestId, user: u } : null;
  } catch {
    return null;
  }
}

export const clearGuestSession = () => {
  try {
    store()?.removeItem(GUEST_SESSION_KEY);
  } catch {}
};

export function eraseGuestData() {
  const ls = store();
  if (ls) {
    try {
      ls.removeItem(GUEST_DATA_KEY);
    } catch {}
  }
  clearGuestSession();
}

const publicUser = (u) => ({
  id: u.id,
  email: u.email || "",
  name: u.name,
  jobRole: u.jobRole,
  org: u.org,
  tz: u.tz,
  skills: u.skills,
  theme: u.theme,
  prefs: { ...(u.prefs || {}), backupConnections: [] },
  onboarded: !!u.onboarded,
  hasAvatar: !!u.avatarUrl,
  avatarUrl: u.avatarUrl || "",
  createdAt: u.createdAt,
  isGuest: true,
});

export function guestStateForUi(blob, activeUserId) {
  const me = activeUserId || blob.user?.id || Object.keys(blob.users || {})[0] || "";
  const teammateIds = [
    ...new Set(
      blob.members.filter((m) => m.status === "active" && m.userId !== me).map((m) => m.userId),
    ),
  ];
  // A trashed project is Owner-only: drop its id for every member except the
  // creator, so its reports, assets and audit rows stay out of that account's
  // state blob (the Projects page shows nothing for them either).
  const pids = blob.members
    .filter((m) => m.userId === me && m.status === "active")
    .map((m) => m.projectId)
    .filter((pid) => {
      const p = blob.projects.find((x) => x.id === pid);
      return !(p && p.deletedAt && p.ownerId !== me);
    });
  const inScope = (rows) => rows.filter((r) => pids.includes(r.projectId));
  // Mirrors the server's managePids: only a manager/integration role sees the
  // invite list (tokens), API key metadata, webhooks and join requests. A read-
  // only Viewer must not be able to read an invite token and self-escalate.
  const permsForMe = (pid) => {
    const m = blob.members.find(
      (x) => x.projectId === pid && x.userId === me && x.status === "active",
    );
    if (!m) return [];
    return m.role === "custom"
      ? (blob.roles[pid] || []).find((r) => r.name === m.customRole)?.perms || []
      : ROLE_PERMS[m.role] || [];
  };
  const managePids = pids.filter((pid) => {
    const p = permsForMe(pid);
    return p.includes("manage_members") || p.includes("manage_integrations");
  });
  const managed = (rows) => rows.filter((r) => managePids.includes(r.projectId));
  const userCard = (u, id) => ({
    id,
    name: u.name || u.email || id,
    email: u.email || "",
    jobRole: u.jobRole || "",
    org: u.org || "",
    tz: u.tz || "",
    skills: u.skills || "",
    hasAvatar: !!u.avatarUrl,
    avatarUrl: u.avatarUrl || "",
  });
  const meUser = userOf(blob, me);
  return {
    projects: blob.projects
      .filter((p) => pids.includes(p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        prefix: p.prefix,
        ownerId: p.ownerId,
        orgId: p.orgId || "",
        deletedAt: p.deletedAt || null,
      })),
    members: inScope(blob.members).map((m) => ({
      id: m.id,
      projectId: m.projectId,
      userId: m.userId,
      role: m.role,
      customRole: m.customRole,
      status: m.status,
    })),
    users: Object.fromEntries(
      [me, ...teammateIds].filter(Boolean).map((id) => {
        const u = userOf(blob, id);
        return [
          id,
          u
            ? userCard(u, id)
            : {
                id,
                name: id,
                email: "",
                jobRole: "",
                org: "",
                tz: "",
                skills: "",
                hasAvatar: false,
                avatarUrl: "",
              },
        ];
      }),
    ),
    assets: inScope(blob.assets).map((a) => ({
      id: a.id,
      projectId: a.projectId,
      parentId: a.parentId,
      name: a.name,
      type: a.type,
      url: a.url,
      env: a.env,
      ownerId: a.ownerId,
      criticality: a.criticality,
      stack: a.stack,
      scope: a.scope,
      creds: a.creds || "",
    })),
    reports: inScope(blob.reports)
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((r) => {
        const pd = parseDetails(r.description);
        return {
          id: r.id,
          refId: r.refId,
          seq: r.seq,
          projectId: r.projectId,
          title: r.title,
          assetId: r.assetId,
          endpoint: r.endpoint,
          type: r.type,
          cwe: r.cwe,
          owasp: r.owasp,
          cve: r.cve,
          cvss: r.cvss,
          cvssVersion: r.cvssVersion,
          cvssVector: r.cvssVector,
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
          reporterId: r.reporterId,
          assigneeId: r.assigneeId,
          discoveryDate: r.discoveryDate,
          dueDate: r.dueDate,
          fix: r.fix,
          reval: r.reval,
          closedAt: r.closedAt,
          createdAt: r.createdAt,
          deletedAt: r.deletedAt || null,
          updatedAt: r.updatedAt || null,
          updatedBy: r.updatedBy || "",
          approvals: r.approvals || null,
          commentsDisabled: !!r.commentsDisabled,
          history: r.history || [],
          comments: (r.comments || []).map((c) => ({
            ...c,
            authorId: c.who,
            kind: c.kind || "comment",
            parentId: c.parentId || null,
            actions: c.actions || null,
            editedAt: c.editedAt || null,
          })),
          files: (r.files || []).map((f) => ({
            id: f.id,
            name: f.name,
            mime: f.mime,
            size: f.size,
            uploadedBy: f.uploadedBy,
            at: f.at,
          })),
        };
      }),
    rules: Object.fromEntries(
      pids.map((pid) => [pid, { ...defaultGuestRules(), ...(blob.rules[pid] || {}) }]),
    ),
    roles: Object.fromEntries(pids.map((pid) => [pid, blob.roles[pid] || []])),
    invites: [
      ...managed(blob.invites).filter((i) => i.status === "pending"),
      ...blob.invites.filter(
        (i) =>
          i.status === "pending" &&
          meUser &&
          i.email &&
          String(i.email).toLowerCase() === String(meUser.email || "").toLowerCase() &&
          !managePids.includes(i.projectId),
      ),
    ].map((i) => ({
      id: i.id,
      projectId: i.projectId,
      email: i.email,
      role: i.role,
      token: i.token,
      expiresAt: i.expiresAt,
      status: i.status,
      invitedBy: i.invitedBy,
      kind: i.email ? "invite" : "link",
      forMe:
        !!meUser &&
        !!i.email &&
        String(i.email).toLowerCase() === String(meUser.email || "").toLowerCase(),
    })),
    joinRequests: managed(blob.members)
      .filter((m) => m.status === "requested" && permsForMe(m.projectId).includes("manage_members"))
      .map((m) => ({
        id: m.id,
        projectId: m.projectId,
        userId: m.userId,
        role: m.role,
        status: "requested",
        at: m.invitedAt,
      })),
    // Audit rows are per-project and carry report titles and project names, so
    // they must be scoped like every other project-scoped list. Returning the
    // whole log showed one guest account another's activity on the dashboard.
    // Same role gate as the server: only projects whose role grants view_audit
    // or export show their audit rows in state.
    audit: blob.audit
      .filter((a) => {
        const p = permsForMe(a.projectId);
        return p.includes("view_audit") || p.includes("export");
      })
      .slice()
      .reverse()
      .slice(0, 300)
      .map((a) => ({
        id: a.id,
        at: a.at,
        who: a.who,
        action: a.action,
        item: a.item,
        projectId: a.projectId,
      })),
    notifications: blob.notifications
      .filter((n) => n.userId === me)
      .slice()
      .reverse()
      .slice(0, 100)
      .map((n) => ({
        id: n.id,
        userId: n.userId,
        text: n.text,
        reportId: n.reportId,
        kind: n.kind,
        read: n.read,
        at: n.at,
      })),
    apiKeys: managed(blob.apiKeys).map((k) => ({
      id: k.id,
      project_id: k.projectId,
      name: k.name,
      prefix: k.prefix,
      created_at: k.createdAt,
      last_used_at: k.lastUsedAt || null,
      expires_at: k.expiresAt || null,
      scopes: k.scopes || "full",
      allowed_ips: k.allowedIps || "",
    })),
    webhooks: managed(blob.webhooks).map((w) => ({
      id: w.id,
      url: w.url,
      events: w.events,
      projectId: w.projectId,
      format: w.format || "generic",
      hasSigningSecret: !!w.signingSecret,
    })),
    watchedIds: (blob.watchers || []).filter((w) => w.userId === me).map((w) => w.reportId),
    watchedProjectIds: (blob.projectWatchers || [])
      .filter((w) => w.userId === me)
      .map((w) => w.projectId),
    storage: {
      byProject: Object.fromEntries(
        pids.map((pid) => {
          const bytes = (blob.reports || [])
            .filter((r) => r.projectId === pid)
            .reduce((n, r) => n + (r.files || []).reduce((m, f) => m + Number(f.size || 0), 0), 0);
          const pr = { ...defaultGuestRules(), ...(blob.rules[pid] || {}) };
          const q =
            Number(pr.storageQuotaMb) > 0
              ? Number(pr.storageQuotaMb)
              : GUEST_LIMITS.maxStoragePerProjectMb;
          return [
            pid,
            {
              bytes,
              quotaMb: q,
              maxFileSizeMb:
                Number(pr.maxFileSizeMb) > 0
                  ? Number(pr.maxFileSizeMb)
                  : PROJECT_FILE_DEFAULTS.maxFileSizeMb,
            },
          ];
        }),
      ),
      totalBytes: (blob.reports || []).reduce(
        (n, r) => n + (r.files || []).reduce((m, f) => m + Number(f.size || 0), 0),
        0,
      ),
      // Guest attachments live in this browser, not in the deployment store, so
      // these ceilings describe the server - shown for consistency only.
      caps: storageCapsSummary({}, "supabase"),
      driver: "local",
    },
    organizations: (blob.orgs || [])
      .filter(
        (o) =>
          o.createdBy === me ||
          blob.projects.some((pr) => pids.includes(pr.id) && pr.orgId === o.id),
      )
      .map((o) => ({
        id: o.id,
        name: o.name,
        color: o.color || "",
        archived: !!o.archived,
        createdBy: o.createdBy,
      })),
    // Same scoping as GET /api/announcements: workspace-wide posts plus the ones
    // for projects this account belongs to.
    announcements: (blob.announcements || [])
      .filter((a) => !a.projectId || pids.includes(a.projectId))
      .slice()
      .reverse()
      .slice(0, 20)
      .map((a) => ({
        id: a.id,
        text: a.text,
        kind: a.kind || "info",
        projectId: a.projectId || "",
        createdBy: a.createdBy,
        at: a.at,
      })),
  };
}

/** Look an invite token up in this browser's guest workspace. */
export function guestInviteByToken(token) {
  const blob = loadBlob();
  const want = String(token || "");
  if (!blob || !want) return null;
  const inv = (blob.invites || []).find((i) => i.token === want);
  if (!inv) return null;
  const project = (blob.projects || []).find((p) => p.id === inv.projectId);
  const access = project ? accessOf(blob.rules?.[project.id] || {}) : null;
  return { blob, inv, project, access };
}

export const guestFileBlob = (fileId) => {
  const blob = getGuestSession() ? loadBlob() : null;
  const report = blob?.reports.find((r) => (r.files || []).some((f) => f.id === fileId));
  const f = report?.files.find((x) => x.id === fileId);
  if (!f) throw new Error(`Could not download ${fileId}`);
  const bin = atob(f.b64 || "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: f.mime || "application/octet-stream" });
};

let kevCache = { at: 0, vulns: [] };
let guestHealthSamples = [];
let guestHealthLast = 0;
const guestProbe = async (url) => {
  const t0 = Date.now();
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(timer);
    return { ok: r.status < 500, ms: Date.now() - t0, status: r.status };
  } catch {
    return { ok: false, ms: Date.now() - t0, status: 0 };
  }
};
async function guestHealth(probe) {
  if (probe && Date.now() - guestHealthLast > 5000) {
    const t0 = Date.now();
    let dbOk = false;
    try {
      localStorage.setItem("mitigo-health-probe", "1");
      localStorage.removeItem("mitigo-health-probe");
      dbOk = true;
    } catch {}
    const [osv, nvd] = await Promise.all([
      guestProbe("https://api.osv.dev/v1/vulns/CVE-2024-3094"),
      guestProbe("https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=1"),
    ]);
    guestHealthSamples.push({
      at: new Date().toISOString(),
      services: { database: { ok: dbOk, ms: Date.now() - t0, status: dbOk ? 200 : 0 }, osv, nvd },
    });
    if (guestHealthSamples.length > 120)
      guestHealthSamples.splice(0, guestHealthSamples.length - 120);
    guestHealthLast = Date.now();
  }
  const services = {};
  for (const name of ["database", "osv", "nvd"]) {
    const series = guestHealthSamples.map((s) => s.services[name]).filter(Boolean);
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
  return {
    status: Object.values(services).every((s) => s.ok) ? "operational" : "degraded",
    at: guestHealthSamples.length ? guestHealthSamples[guestHealthSamples.length - 1].at : null,
    services,
    guest: true,
  };
}
async function guestConnector(method, path, params) {
  const { normCveId, isCveId, mapOsvVuln, mapNvdCve, findKev, parseEpss } = await loadConnectors();
  if (method === "GET" && path.startsWith("/api/connectors/cve/")) {
    const id = normCveId(params.id);
    if (!isCveId(id)) throw new Error("Enter a CVE id like CVE-2024-3094");
    let vuln;
    try {
      const r = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`);
      if (!r.ok)
        throw new Error(
          r.status === 404 ? "No OSV record found for " + id : `OSV answered HTTP ${r.status}`,
        );
      vuln = mapOsvVuln(await r.json());
    } catch (e) {
      throw new Error(
        e.message.startsWith("No OSV") ? e.message : "CVE lookup failed: " + e.message,
      );
    }
    if (!vuln) throw new Error("No OSV record found for " + id);
    let kev = null;
    try {
      if (!kevCache.vulns.length || Date.now() - kevCache.at > 6 * 3600e3) {
        const r = await fetch(
          "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
        );
        if (r.ok) {
          const cat = await r.json();
          kevCache = { at: Date.now(), vulns: cat.vulnerabilities || [] };
        }
      }
      kev = findKev({ vulnerabilities: kevCache.vulns }, id);
    } catch {}
    let epss = null;
    try {
      const r = await fetch(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(id)}`);
      if (r.ok) epss = parseEpss(await r.json());
    } catch {}
    return { vuln, kev, epss };
  }
  if (method === "GET" && path === "/api/connectors/recent") {
    const limit = Math.min(30, Math.max(1, Number(params.get("n")) || 15));
    const days = Math.min(30, Math.max(1, Number(params.get("days")) || 7));
    const keyword = String(params.get("q") || "")
      .trim()
      .slice(0, 120);
    const end = new Date();
    const start = new Date(end.getTime() - days * 864e5);
    const qs = new URLSearchParams({
      pubStartDate: start.toISOString(),
      pubEndDate: end.toISOString(),
      resultsPerPage: String(limit),
      startIndex: "0",
    });
    if (keyword) qs.set("keywordSearch", keyword);
    let data;
    try {
      const r = await fetch("https://services.nvd.nist.gov/rest/json/cves/2.0?" + qs.toString());
      if (!r.ok) throw new Error(`NVD answered HTTP ${r.status}`);
      data = await r.json();
    } catch (e) {
      throw new Error(
        "NVD is unavailable right now (rate-limited - try again in a minute): " + e.message,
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
  }
  if (method === "GET" && path === "/api/connectors/latest") {
    const n = Math.min(30, Math.max(1, Number(params.get("n")) || 20));
    const start = new Date(Date.now() - 7 * 864e5).toISOString();
    const end = new Date().toISOString();
    const q = `?lastModStartDate=${encodeURIComponent(start)}&lastModEndDate=${encodeURIComponent(end)}&resultsPerPage=${n}`;
    let data;
    try {
      const r = await fetch("https://services.nvd.nist.gov/rest/json/cves/2.0" + q);
      if (!r.ok) throw new Error(`NVD answered HTTP ${r.status}`);
      data = await r.json();
    } catch (e) {
      throw new Error(
        "NVD feed is unavailable right now (rate-limited - try again in a minute): " + e.message,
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
  }
  return null;
}

export async function guestRequest(method, url, body = {}) {
  const parsed = new URL(url, "http://guest.local");
  const path = parsed.pathname.replace(/\/$/, "") || "/";
  if (path.startsWith("/api/connectors/")) {
    const out = await guestConnector(
      method,
      path,
      path.startsWith("/api/connectors/cve/")
        ? { id: decodeURIComponent(path.split("/").pop()) }
        : parsed.searchParams,
    );
    if (out) return out;
    throw new Error("Not found");
  }
  if (method === "GET" && path === "/api/health")
    return guestHealth(parsed.searchParams.get("probe") === "1");
  {
    const invPub = /^\/api\/public\/invite\/([^/]+)$/.exec(path);
    if (method === "GET" && invPub) {
      const found = guestInviteByToken(decodeURIComponent(invPub[1]));
      if (!found || found.inv.status !== "pending") {
        // Guest workspaces live in this browser's localStorage, so a link created
        // on a real account (Supabase) or in another browser is not here at all.
        // Say that plainly instead of calling a perfectly good link invalid.
        const anyWorkspace = !!loadBlob() || listGuestAccounts().length > 0;
        throw new Error(
          (anyWorkspace
            ? "This invite link is not in this browser's guest workspace - it may have been created on a real account, in another browser, or already used or revoked. "
            : "This browser has no guest workspace yet, so it cannot open a guest invite link. ") +
            "Links made while signed in to a real account work on any device. Or ask the project manager to add you by email.",
        );
      }
      if (new Date(found.inv.expiresAt) < new Date())
        throw new Error("This invite link has expired - ask a project manager for a new one");
      // A trashed project's invite link must behave like an invalid one, so a
      // deleted project cannot be previewed or joined through an old link.
      if (found.project?.deletedAt)
        throw new Error("This invite link is invalid, already used or revoked");
      return {
        ok: true,
        kind: found.inv.email ? "invite" : "link",
        project: found.project
          ? { name: found.project.name, description: found.project.description || "" }
          : null,
        role: found.inv.role,
        email: found.inv.email || "",
        expiresAt: found.inv.expiresAt,
      };
    }
  }
  if (method === "POST" && path === "/api/auth/signout-everywhere") {
    clearGuestSession();
    return { ok: true };
  }

  const sess = getGuestSession();
  const blob = sess ? loadBlob() : null;
  const meUserRow = blob ? userOf(blob, sess.guestId) : null;
  if (!blob || !meUserRow) throw new Error("No guest session in this browser");
  const me = meUserRow.id;
  const fail = (msg) => {
    throw new Error(msg);
  };
  const audit = (pid, action, item) => {
    blob.audit.push({
      id: uid("a"),
      at: nowISO(),
      who: me,
      action,
      item: String(item ?? ""),
      projectId: pid,
    });
    if (blob.audit.length > 5000) blob.audit = blob.audit.slice(-5000);
  };
  const notify = (userId, text, reportId = null, kind = "status") => {
    if (!userId) return;
    blob.notifications.push({
      id: uid("n"),
      userId,
      text,
      reportId,
      kind,
      read: false,
      at: nowISO(),
    });
  };
  const memberOf = (pid, userId = me) =>
    blob.members.find((m) => m.projectId === pid && m.userId === userId && m.status === "active");
  const assertAssetOwner = (pid, ownerId) => {
    const o = String(ownerId || "");
    if (o && !memberOf(pid, o)) fail("Asset owner must be a member of this project");
    return o;
  };
  const ownsProject = (pid, userId = me) => {
    const p = blob.projects.find((x) => x.id === pid);
    if (!p) return false;
    if (p.ownerId === userId) return true;
    return memberOf(pid, userId)?.role === "Owner";
  };
  const permsOf = (pid, userId = me) => {
    const m = memberOf(pid, userId);
    if (!m) return [];
    const perms =
      m.role === "custom"
        ? (blob.roles[pid] || []).find((r) => r.name === m.customRole)?.perms || []
        : ROLE_PERMS[m.role] || [];
    // The project creator keeps the Owner-only delete right even when they hold
    // a lower seat (the red-team case: the owner is invited as a Pentester).
    if (!perms.includes("delete_report") && ownsProject(pid, userId))
      return [...perms, "delete_report"];
    // A trashed project is Owner-only, matching the server: everyone else
    // loses every permission until it is restored, so a deleted project
    // cannot still be read or written through a "is this person a member"
    // check. The creator keeps full rights, which lets them restore it.
    const proj = blob.projects.find((x) => x.id === pid);
    if (proj?.deletedAt && proj.ownerId !== userId) return [];
    return perms;
  };
  // Same rule as the server: a project may only be filed under an
  // organisation this account can reach (it created the org, or a project it
  // is an active member of already belongs to it). Otherwise a guest could set
  // an arbitrary orgId and then see that organisation's name in the sidebar.
  const orgReachable = (userId, orgId) => {
    if (!orgId) return false;
    const org = (blob.orgs || []).find((o) => o.id === orgId);
    if (!org) return false;
    if (org.createdBy === userId) return true;
    const myPids = new Set(
      blob.members
        .filter((m) => m.userId === userId && m.status === "active")
        .map((m) => m.projectId),
    );
    return blob.projects.some((pr) => myPids.has(pr.id) && pr.orgId === orgId);
  };
  // You cannot hand out a permission you do not hold yourself (a Project
  // Manager has manage_members but not delete_report, so they must not be able
  // to mint a custom role with delete_report and assign it to themselves).
  const refuseOverGrant = (pid, perms, what) => {
    const mine = permsOf(pid);
    const bad = (perms || []).filter((p) => !mine.includes(p));
    if (bad.length) fail("You cannot " + what + " a permission you do not have: " + bad.join(", "));
  };
  const need = (perm, pid, msg) => {
    if (!permsOf(pid).includes(perm)) fail(msg);
  };
  const needAny = (list, pid, msg) => {
    if (!list.some((p) => permsOf(pid).includes(p))) fail(msg);
  };
  const rulesOf = (pid) => ({ ...defaultGuestRules(), ...(blob.rules[pid] || {}) });
  const projectOf = (pid) => {
    const p = blob.projects.find((x) => x.id === pid);
    if (!p) fail("Project not found");
    return p;
  };
  const managersOf = (pid) =>
    blob.members
      .filter(
        (m) =>
          m.projectId === pid &&
          m.status === "active" &&
          permsOf(pid, m.userId).includes("manage_members"),
      )
      .map((m) => m.userId);
  const roleExists = (pid, role) =>
    !!ROLE_PERMS[role] || (blob.roles[pid] || []).some((r) => r.name === role);
  const userName = (id) => userOf(blob, id)?.name || id;
  const meName = () => userOf(blob, me)?.name || "Someone";
  const reportOf = (ref, includeDeleted = false) => {
    // Internal row id first (unique), then the reference. Two guest projects
    // both start at MTG-0001, so a reference that matches more than one report
    // the caller can see is refused instead of silently resolving to the
    // first one in the workspace.
    let matches = blob.reports.filter((x) => x.id === ref);
    if (!matches.length) matches = blob.reports.filter((x) => x.refId === ref);
    matches = matches
      .filter((x) => !x.deletedAt || includeDeleted)
      .filter((x) => permsOf(x.projectId).includes("view"));
    if (!matches.length) fail("Report not found in your guest workspace");
    if (matches.length > 1) {
      fail(
        `Reference ${ref} exists in more than one of your guest projects - open the report from its project, or use the report id (${matches.map((x) => x.id).join(" or ")})`,
      );
    }
    return matches[0];
  };
  const needReport = (ref, perm) => {
    const r = reportOf(ref);
    if (!permsOf(r.projectId).includes(perm)) fail(`Your role cannot do this (needs ${perm})`);
    return r;
  };
  const setStatus = (r, status) => {
    r.status = status;
    r.closedAt = CLOSED_SET.includes(status) ? nowISO() : null;
    r.history.push({ status, who: me, at: nowISO() });
    audit(r.projectId, "Changed status to " + status, r.refId);
    const rules = rulesOf(r.projectId);
    if (rules.notifyStatus) {
      if (r.assigneeId && r.assigneeId !== me)
        notify(r.assigneeId, `${userName(me)} moved ${r.refId} to ${status}`, r.id);
      if (r.reporterId && r.reporterId !== me && r.reporterId !== r.assigneeId)
        notify(r.reporterId, `${r.refId} is now ${status}`, r.id);
    }
  };
  const seg = (re) => {
    const m = path.match(re);
    return m ? m.slice(1).map(decodeURIComponent) : null;
  };
  const b = body || {};
  // Quota helpers, scoped to this account's own projects (not the shared blob).
  const ownedProjectIds = () => blob.projects.filter((pr) => pr.ownerId === me).map((pr) => pr.id);
  const guestQuota = (kind) => {
    if (kind === "projects") {
      const owned = ownedProjectIds().length;
      if (owned >= GUEST_LIMITS.maxProjects)
        fail(
          `Guest accounts can keep ${GUEST_LIMITS.maxProjects} projects. Sign in with an account to create more.`,
        );
    }
    if (kind === "reports") {
      // Count reports this guest account created, wherever they live.
      const count = blob.reports.filter((r) => r.reporterId === me && !r.deletedAt).length;
      if (count >= GUEST_LIMITS.maxReports)
        fail(
          `Guest accounts can keep ${GUEST_LIMITS.maxReports} reports. Sign in with an account to create more.`,
        );
    }
  };

  if (method === "GET" && path === "/api/me") {
    saveBlob(blob);
    return { user: publicUser(meUserRow) };
  }
  if (method === "PATCH" && path === "/api/me") {
    const u = meUserRow;
    if (b.name !== undefined) u.name = String(b.name).trim().slice(0, 80);
    if (b.jobRole !== undefined) u.jobRole = String(b.jobRole).slice(0, 40);
    if (b.org !== undefined) u.org = String(b.org).slice(0, 80);
    if (b.tz !== undefined) u.tz = String(b.tz).slice(0, 60);
    if (b.skills !== undefined) u.skills = String(b.skills).slice(0, 200);
    if (b.theme !== undefined) u.theme = String(b.theme).slice(0, 10);
    if (b.prefs !== undefined) {
      const p = { ...b.prefs };
      delete p.backupConnections;
      delete p.connections;
      u.prefs = { ...p };
    }
    if (b.onboarded) u.onboarded = true;
    if (b.avatar !== undefined) {
      const m = /^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/.exec(String(b.avatar));
      if (!m) fail("Avatar must be a PNG, JPG, GIF or WebP image");
      if (m[2].length * 0.75 > 300000) fail("Avatar must be under 300 KB");
      u.avatarUrl = String(b.avatar);
    }
    saveBlob(blob);
    return { ok: true, user: publicUser(u) };
  }
  if (method === "GET" && path === "/api/state") return guestStateForUi(blob, me);

  if (method === "POST" && path === "/api/projects") {
    const name = String(b.name || "").trim();
    if (!name) fail("Project name is required");
    const wantOrg = String(b.orgId || "").slice(0, 64);
    if (wantOrg && !orgReachable(me, wantOrg))
      fail("That organisation is not available to your account");
    guestQuota("projects");
    const id = uid("p");
    blob.projects.push({
      id,
      name: name.slice(0, 80),
      description: String(b.description || "").slice(0, 400),
      prefix: "MTG",
      ownerId: me,
      orgId: wantOrg,
      createdAt: nowISO(),
    });
    blob.members.push({
      id: uid("m"),
      projectId: id,
      userId: me,
      role: "Project Manager",
      customRole: "",
      status: "active",
      invitedAt: nowISO(),
    });
    blob.rules[id] = defaultGuestRules();
    blob.roles[id] = [];
    audit(id, "Created project", name);
    saveBlob(blob);
    return { ok: true, id };
  }
  {
    const p1 = seg(/^\/api\/projects\/([^/]+)$/);
    if (method === "PATCH" && p1) {
      needAny(
        ["manage_settings", "manage_members"],
        p1[0],
        "Your role cannot change project settings",
      );
      const proj = projectOf(p1[0]);
      if (b.name !== undefined) {
        const n = String(b.name).trim().slice(0, 80);
        if (!n) fail("Project name cannot be empty");
        proj.name = n;
      }
      if (b.description !== undefined) proj.description = String(b.description).slice(0, 400);
      if (b.orgId !== undefined) {
        const wantOrg = String(b.orgId || "").slice(0, 64);
        if (wantOrg && !orgReachable(me, wantOrg))
          fail("That organisation is not available to your account");
        proj.orgId = wantOrg;
      }
      if (b.prefix !== undefined) {
        const prefix = String(b.prefix)
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "")
          .slice(0, 6);
        if (prefix.length < 2) fail("Reference prefix needs at least 2 letters or numbers");
        proj.prefix = prefix;
      }
      audit(proj.id, "Updated project settings", proj.name);
      saveBlob(blob);
      return {
        ok: true,
        project: {
          id: proj.id,
          name: proj.name,
          description: proj.description,
          prefix: proj.prefix,
          ownerId: proj.ownerId,
        },
      };
    }
    const pTransfer = seg(/^\/api\/projects\/([^/]+)\/transfer$/);
    if (method === "POST" && pTransfer) {
      const mine = memberOf(pTransfer[0]);
      if (!mine || !ownsProject(pTransfer[0]))
        fail("Only the project Owner can transfer ownership");
      const targetId = String(b.userId || "");
      if (!targetId || targetId === me) fail("Pick a different member to transfer ownership to");
      const target = memberOf(pTransfer[0], targetId);
      if (!target) fail("That user is not an active member of this project");
      projectOf(pTransfer[0]).ownerId = targetId;
      target.role = "Owner";
      target.customRole = "";
      mine.role = "Project Manager";
      mine.customRole = "";
      audit(pTransfer[0], "Transferred ownership to " + userName(targetId), "Project");
      saveBlob(blob);
      return { ok: true };
    }
    const pInvite = seg(/^\/api\/projects\/([^/]+)\/invite$/);
    if (method === "POST" && pInvite) {
      need("manage_members", pInvite[0], "Your role cannot manage members");
      const role = String(b.role || "Developer");
      if (!roleExists(pInvite[0], role)) fail("Unknown role");
      if (role === "Owner" && !ownsProject(pInvite[0]))
        fail(
          "Only the project Owner can invite someone as Owner - invite as another role, then transfer ownership",
        );
      const access = accessOf(rulesOf(pInvite[0]));
      if (b.openLink === true) {
        if (access.joinPolicy !== "link")
          fail(
            "This project is set to " +
              (JOIN_POLICY_LABELS[access.joinPolicy] || "invite only") +
              '. Change "How people join" in Project settings to allow join links.',
          );
        const token = randFrom(
          16,
          "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
        );
        blob.invites.push({
          id: uid("iv"),
          projectId: pInvite[0],
          email: "",
          role,
          token,
          expiresAt: new Date(Date.now() + 30 * 864e5).toISOString(),
          status: "pending",
          invitedBy: me,
        });
        audit(pInvite[0], `Created a join link (${role})`, "Members");
        saveBlob(blob);
        return { ok: true, token, link: `/invite/${token}`, kind: "join-link" };
      }
      const email = String(b.email || "")
        .toLowerCase()
        .trim();
      if (!EMAIL_OK(email)) fail("Enter a valid email");
      const token = randFrom(16, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789");
      blob.invites.push({
        id: uid("iv"),
        projectId: pInvite[0],
        email,
        role,
        token,
        expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
        status: "pending",
        invitedBy: me,
      });
      audit(pInvite[0], `Invited ${email} as ${role}`, "Members");
      saveBlob(blob);
      return { ok: true, token, link: `/invite/${token}` };
    }
    const pRoles = seg(/^\/api\/projects\/([^/]+)\/roles$/);
    if (method === "POST" && pRoles) {
      need("manage_members", pRoles[0], "Your role cannot manage members");
      const name = String(b.name || "")
        .trim()
        .slice(0, 40);
      const perms = (Array.isArray(b.perms) ? b.perms : []).filter((p) => PERMS.includes(p));
      if (!name) fail("Role name is required");
      if (!perms.includes("view")) fail("Custom roles must include View");
      refuseOverGrant(pRoles[0], perms, "create a role with");
      blob.roles[pRoles[0]] = blob.roles[pRoles[0]] || [];
      if (blob.roles[pRoles[0]].some((r) => r.name === name))
        fail("A role with that name already exists");
      const role = { id: uid("cr"), name, perms };
      blob.roles[pRoles[0]].push(role);
      audit(pRoles[0], "Created custom role", name);
      saveBlob(blob);
      return { ok: true, role };
    }
    const pRole1 = seg(/^\/api\/projects\/([^/]+)\/roles\/([^/]+)$/);
    if (method === "PATCH" && pRole1) {
      need("manage_members", pRole1[0], "Your role cannot manage members");
      const role = (blob.roles[pRole1[0]] || []).find((r) => r.id === pRole1[1]);
      if (!role) fail("Custom role not found");
      const oldName = role.name;
      if (b.name !== undefined) role.name = String(b.name).trim().slice(0, 40) || role.name;
      if (Array.isArray(b.perms)) {
        const perms = b.perms.filter((p) => PERMS.includes(p));
        if (!perms.includes("view")) fail("Custom roles must include View");
        refuseOverGrant(pRole1[0], perms, "create a role with");
        role.perms = perms;
      }
      if (role.name !== oldName)
        blob.members.forEach((m) => {
          if (m.projectId === pRole1[0] && m.role === "custom" && m.customRole === oldName)
            m.customRole = role.name;
        });
      audit(pRole1[0], "Edited custom role", role.name);
      saveBlob(blob);
      return { ok: true, role };
    }
    if (method === "DELETE" && pRole1) {
      need("manage_members", pRole1[0], "Your role cannot manage members");
      const role = (blob.roles[pRole1[0]] || []).find((r) => r.id === pRole1[1]);
      if (!role) fail("Custom role not found");
      if (
        blob.members.some(
          (m) => m.projectId === pRole1[0] && m.role === "custom" && m.customRole === role.name,
        )
      )
        fail("Role is used by member(s) - reassign them first");
      blob.roles[pRole1[0]] = blob.roles[pRole1[0]].filter((r) => r.id !== role.id);
      audit(pRole1[0], "Deleted custom role", role.name);
      saveBlob(blob);
      return { ok: true };
    }
    const pAssets = seg(/^\/api\/projects\/([^/]+)\/assets$/);
    if (method === "POST" && pAssets) {
      need("manage_assets", pAssets[0], "Your role cannot manage assets");
      const name = String(b.name || "").trim();
      if (!name) fail("Asset name is required");
      const a = {
        id: uid("a"),
        projectId: pAssets[0],
        parentId: b.parentId || null,
        name: name.slice(0, 80),
        type: String(b.type || "Other"),
        url: String(b.url || "").slice(0, 200),
        env: String(b.env || "Production"),
        ownerId: assertAssetOwner(pAssets[0], b.ownerId),
        criticality: String(b.criticality || "Medium"),
        stack: String(b.stack || ""),
        scope: String(b.scope || ""),
        creds: String(b.creds || ""),
      };
      blob.assets.push(a);
      audit(pAssets[0], "Created asset " + name, "Assets");
      saveBlob(blob);
      return { ok: true, id: a.id };
    }
    const pReports = seg(/^\/api\/projects\/([^/]+)\/reports$/);
    if (method === "POST" && pReports) {
      const pid = pReports[0];
      const perms = permsOf(pid);
      if (!perms.includes("view")) fail("Not a member of this project");
      guestQuota("reports");
      const rules = rulesOf(pid);
      if (rules.admin?.archived)
        fail("This project is archived - a manager can unarchive it in Project settings");
      const draft = !!b.draft;
      if (draft && rules.allowDrafts === false)
        fail("Drafts are turned off in this project settings - submit the report directly");
      if (!perms.includes("create_report") && !draft) fail("Your role cannot create reports");
      const details = sanitizeDetails(b.details);
      const links = normalizePocLinks(details.pocLinks || "");
      if (!links.ok) fail(links.error);
      details.pocLinks = links.value;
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
      const missing = (rules.required || [])
        .filter((x) => keys[x] && !String(b[keys[x]] || "").trim())
        .map((x) => x.replace(" required", ""));
      if (
        (rules.required || []).includes("Affected versions required") &&
        !details.affectedVersions.trim()
      )
        missing.push("Affected versions");
      if (!draft)
        for (const cf of rules.customFields || [])
          if (cf.required && !String(details.custom[cf.key] || "").trim())
            missing.push(cf.label || cf.key);
      if (!draft && missing.length) fail("Required fields missing: " + missing.join(", "));
      let severity = SEVS.includes(b.severity) ? b.severity : "Medium";
      if (!draft && rules.severityFromCvss) {
        const sc = Number(b.cvss);
        if (Number.isFinite(sc) && sc >= 0 && sc <= 10)
          severity = (await loadCvss()).severityOf(sc);
      }
      if (!draft && rules.whoCanReport === "Pentesters") {
        const m = memberOf(pid);
        const pentLike =
          ["Pentester", "Security Lead", "Project Manager", "Owner"].includes(m?.role) ||
          (m?.role === "custom" && perms.includes("edit_report"));
        if (!pentLike)
          fail("Project rules: only pentesters can submit reports here (drafts are still allowed)");
      }
      let assignee = b.assigneeId || "";
      if (!assignee && rules.autoAssign === "Asset owner" && b.assetId) {
        assignee =
          blob.assets.find((a) => a.id === b.assetId && a.projectId === pid)?.ownerId || "";
      }
      if (!assignee && rules.autoAssign === "Project Manager") assignee = managersOf(pid)[0] || "";
      if (
        !assignee &&
        rules.admin?.defaultAssigneeId &&
        memberOf(pid, rules.admin.defaultAssigneeId)
      )
        assignee = rules.admin.defaultAssigneeId;
      if (assignee && !memberOf(pid, assignee)) assignee = "";
      const proj = projectOf(pid);
      const seq =
        blob.reports
          .filter((r) => r.projectId === pid)
          .reduce((mx, r) => Math.max(mx, r.seq || 0), 0) + 1;
      const refId = proj.prefix + "-" + String(seq).padStart(4, "0");
      const s = (v) => String(v || "");
      const status = draft ? "Draft" : "Reported";
      const report = {
        id: uid("r"),
        refId,
        seq,
        projectId: pid,
        title: s(b.title).trim().slice(0, 140),
        assetId: s(b.assetId),
        endpoint: s(b.endpoint),
        type: s(b.type),
        cwe: s(b.cwe),
        owasp: s(b.owasp),
        cve: s(b.cve),
        cvss: s(b.cvss),
        cvssVersion: s(b.cvssVersion) || "3.1",
        cvssVector: s(b.cvssVector),
        severity,
        status,
        description: packDetails(s(b.description), details),
        impact: s(b.impact),
        steps: s(b.steps),
        poc: s(b.poc),
        remediation: s(b.remediation),
        refs: s(b.refs),
        tags: s(b.tags),
        reporterId: me,
        assigneeId: assignee,
        discoveryDate: b.discoveryDate || null,
        dueDate: b.dueDate || null,
        fix: null,
        reval: null,
        closedAt: null,
        createdAt: nowISO(),
        history: [{ status, who: me, at: nowISO() }],
        comments: [],
        files: [],
      };
      blob.reports.push(report);
      audit(pid, draft ? "Saved draft" : "Created report", refId);
      if (!draft) {
        const title = String(b.title || "").slice(0, 60);
        if (assignee && assignee !== me)
          notify(assignee, `${refId} reported: ${title}`, report.id, "assignment");
      }
      saveBlob(blob);
      return { ok: true, id: report.id, refId };
    }
    const pRules = seg(/^\/api\/projects\/([^/]+)\/rules$/);
    if (method === "PATCH" && pRules) {
      need("edit_rules", pRules[0], "Your role cannot edit rules");
      const cur = rulesOf(pRules[0]);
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
            .map(([kk, v]) => [
              String(kk).slice(0, 40),
              Array.isArray(v) ? v.map((x) => String(x).slice(0, 40)).slice(0, 12) : [],
            ]),
        );
      if (b.branding && typeof b.branding === "object")
        next.branding = {
          name: String(b.branding.name || "").slice(0, 80),
          color: /^#[0-9a-fA-F]{3,8}$/.test(String(b.branding.color || "").trim())
            ? String(b.branding.color).trim()
            : "",
          footer: String(b.branding.footer || "").slice(0, 200),
          logoUrl: /^https?:\/\//i.test(String(b.branding.logoUrl || ""))
            ? String(b.branding.logoUrl).slice(0, 500)
            : "",
        };
      if (b.digest && typeof b.digest === "object")
        next.digest = {
          to: String(b.digest.to || "").slice(0, 200),
          every: ["weekly", "monthly", ""].includes(b.digest.every) ? b.digest.every : "",
          lastSent: String(b.digest.lastSent || "").slice(0, 40),
        };
      if (Array.isArray(b.customFields))
        next.customFields = b.customFields
          .slice(0, 30)
          .map((f) => ({
            key: String(f.key || "").slice(0, 30),
            label: String(f.label || f.key || "").slice(0, 60),
            type: ["text", "textarea", "number", "select"].includes(f.type) ? f.type : "text",
            options: String(f.options || "").slice(0, 500),
            required: !!f.required,
          }))
          .filter((f) => f.key);
      if (Array.isArray(b.templates))
        next.templates = b.templates
          .slice(0, 50)
          .map((t) => ({
            name: String(t.name || "").slice(0, 60),
            fields: t.fields && typeof t.fields === "object" ? t.fields : {},
          }))
          .filter((t) => t.name);
      if (b.admin && typeof b.admin === "object")
        next.admin = {
          ...cur.admin,
          archived: !!b.admin.archived,
          code: String(b.admin.code || "").slice(0, 40),
          timezone: String(b.admin.timezone || "").slice(0, 60),
          defaultAssigneeId: String(b.admin.defaultAssigneeId || ""),
        };
      let accessChanged = false;
      if (b.access !== undefined) {
        const wanted = normalizeAccess(b.access, cur.access);
        if (!sameAccess(wanted, cur.access)) {
          need(
            "manage_settings",
            pRules[0],
            "Only members who can change project settings may change who can see this project",
          );
          next.access = wanted;
          accessChanged = true;
        }
      }
      blob.rules[pRules[0]] = next;
      audit(pRules[0], "Changed project rules", projectOf(pRules[0]).name);
      if (accessChanged)
        audit(
          pRules[0],
          `Changed project access to ${VISIBILITY_LABELS[next.access.visibility]}`,
          "Access",
        );
      saveBlob(blob);
      return { ok: true };
    }

    if (method === "GET" && path === "/api/public/projects") {
      const projects = [];
      // Signed-in viewers see signed_in and public projects, and never their
      // own projects (they already have them in state).
      const myPids = new Set(
        blob.members
          .filter((m) => m.userId === me && m.status === "active")
          .map((m) => m.projectId),
      );
      for (const p of blob.projects) {
        if (myPids.has(p.id)) continue;
        const access = accessOf(rulesOf(p.id));
        if (!canViewNonMember(access, { signedIn: !!me })) continue;
        const reps = blob.reports.filter((r) => r.projectId === p.id);
        const counts = { total: reps.length, open: 0, closed: 0, bySeverity: {} };
        for (const r of reps) {
          if (CLOSED_SET.includes(r.status)) counts.closed++;
          else counts.open++;
          counts.bySeverity[r.severity] = (counts.bySeverity[r.severity] || 0) + 1;
        }
        projects.push({
          id: p.id,
          name: p.name,
          description: p.description,
          prefix: p.prefix,
          visibility: access.visibility,
          confidentiality: access.confidentiality,
          guestAccess: access.guestAccess,
          joinPolicy: access.joinPolicy,
          canAskToJoin: access.joinPolicy !== "invite" && !!me,
          createdAt: p.createdAt,
          counts,
        });
      }
      return { projects };
    }
    const pPublic = seg(/^\/api\/public\/projects\/([^/]+)$/);
    if (method === "GET" && pPublic) {
      const p = blob.projects.find((x) => x.id === pPublic[0]);
      if (!p) fail("Project not found");
      const access = accessOf(rulesOf(p.id));
      if (!canViewNonMember(access, { signedIn: false })) fail("Project not found");
      return {
        project: {
          id: p.id,
          name: p.name,
          description: p.description,
          prefix: p.prefix,
          visibility: access.visibility,
          confidentiality: access.confidentiality,
          guestAccess: access.guestAccess,
          ownerName: userName(p.ownerId),
          createdAt: p.createdAt,
        },
        reports: blob.reports
          .filter((r) => r.projectId === p.id)
          .map((r) => publicReportSummary(r)),
        members: blob.members
          .filter((m) => m.projectId === p.id && m.status === "active")
          .map((m) => ({
            name: userName(m.userId),
            role: m.role === "custom" ? m.customRole : m.role,
          })),
        assets: blob.assets
          .filter((a) => a.projectId === p.id)
          .map((a) => ({ name: a.name, type: a.type, env: a.env, criticality: a.criticality })),
      };
    }
    const pKeys = seg(/^\/api\/projects\/([^/]+)\/keys$/);
    if (method === "POST" && pKeys) {
      needAny(
        ["manage_integrations", "manage_members"],
        pKeys[0],
        "Only managers can create API keys",
      );
      if (rulesOf(pKeys[0]).allowApiKeys === false)
        fail("API keys are disabled in this project settings");
      const name = String(b.name || "")
        .trim()
        .slice(0, 60);
      if (!name) fail("Key name required");
      const token = "mtg_" + randFrom(40, "abcdef0123456789");
      const key = {
        id: uid("k"),
        projectId: pKeys[0],
        name,
        prefix: token.slice(0, 10),
        hash: "local-only",
        createdBy: me,
        createdAt: nowISO(),
        expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : null,
        scopes: ["full", "read", "comment"].includes(b.scopes) ? b.scopes : "full",
        allowedIps: String(b.allowedIps || "").slice(0, 500),
      };
      blob.apiKeys.push(key);
      audit(pKeys[0], "Created API key", name);
      saveBlob(blob);
      return { ok: true, id: key.id, token };
    }
    const pAudit = seg(/^\/api\/projects\/([^/]+)\/audit$/);
    if (method === "GET" && pAudit) {
      needAny(
        ["view_audit", "export"],
        pAudit[0],
        "Your role cannot view the audit log for this project",
      );
      return {
        audit: blob.audit
          .filter((a) => a.projectId === pAudit[0])
          .slice()
          .reverse()
          .map((a) => ({
            id: a.id,
            at: a.at,
            who: a.who,
            action: a.action,
            item: a.item,
            projectId: a.projectId,
          })),
      };
    }
  }

  if (method === "POST" && path === "/api/invites/accept") {
    const inv = blob.invites.find(
      (i) => i.token === String(b.token || "") && i.status === "pending",
    );
    if (!inv) fail("This invite is invalid or already used");
    if (new Date(inv.expiresAt) < new Date()) fail("This invite has expired");
    // A trashed project cannot be joined: the invite preview refuses the link
    // and accept must refuse it too, or the link would still grant a seat on a
    // project its owner deleted.
    if (blob.projects.find((x) => x.id === inv.projectId)?.deletedAt)
      fail("This invite is invalid or already used");
    if (inv.email) {
      // Guest workspaces have no mailbox to verify, so an email invite is
      // redeemable by whoever holds the link in guest mode. A real account is
      // checked against the invited address on the server.
      const myEmail = String(meUserRow.email || "").toLowerCase();
      if (myEmail && String(inv.email).toLowerCase() !== myEmail)
        fail("This invite was sent to " + inv.email + ". Sign in with that address to accept it.");
    } else {
      const access = accessOf(rulesOf(inv.projectId));
      if (access.joinPolicy !== "link")
        fail(
          "This project is set to " +
            (JOIN_POLICY_LABELS[access.joinPolicy] || "invite only") +
            ". Ask a project manager for an invite or to change the join setting.",
        );
    }
    if (!memberOf(inv.projectId, me)) {
      const row = blob.members.find((m) => m.projectId === inv.projectId && m.userId === me);
      if (row) {
        row.status = "active";
        row.role = inv.role;
        row.customRole = "";
      } else
        blob.members.push({
          id: uid("m"),
          projectId: inv.projectId,
          userId: me,
          role: inv.role,
          customRole: "",
          status: "active",
          invitedAt: nowISO(),
        });
    }
    inv.status = "accepted";
    audit(inv.projectId, "Joined with an invite link", `${meName()} as ${inv.role}`);
    saveBlob(blob);
    return { ok: true, projectId: inv.projectId };
  }

  // Join by policy, without a token: request to join, or open join when the
  // project manager selected "anyone with the link".
  {
    const pJoin = seg(/^\/api\/projects\/([^/]+)\/join$/);
    if (method === "GET" && pJoin) {
      const p = blob.projects.find((x) => x.id === pJoin[0]);
      if (!p) fail("Project not found");
      const mineRow = blob.members.find((m) => m.projectId === p.id && m.userId === me);
      const access = accessOf(rulesOf(p.id));
      // Mirror the server: a non-member only learns an invite-only project's
      // name if the access rules already expose the project or it is open to
      // join requests.
      const canSee =
        !!mineRow || canViewNonMember(access, { signedIn: true }) || access.joinPolicy !== "invite";
      return {
        ok: true,
        project: canSee
          ? { id: p.id, name: p.name, description: p.description || "" }
          : { id: p.id, name: "", description: "" },
        joinPolicy: access.joinPolicy,
        status: mineRow?.status || "none",
        ...(canSee ? {} : { hidden: true }),
      };
    }
    if (method === "POST" && pJoin) {
      const pid = pJoin[0];
      if (!blob.projects.find((p) => p.id === pid)) fail("Project not found");
      if (memberOf(pid, me)) return { ok: true, status: "member", projectId: pid };
      const access = accessOf(rulesOf(pid));
      if (access.joinPolicy === "invite")
        fail("This project is invite only - ask a project manager to send you an invite link.");
      const existing = blob.members.find((m) => m.projectId === pid && m.userId === me);
      // A suspended seat is a manager decision: never let the account re-admit
      // itself by calling join (mirrors the server route).
      if (existing?.status === "suspended")
        fail(
          "Your access to this project was suspended by a manager. Ask a project manager to reactivate your seat.",
        );
      if (access.joinPolicy === "link") {
        if (existing) {
          existing.status = "active";
          existing.role = existing.role || "Developer";
        } else
          blob.members.push({
            id: uid("m"),
            projectId: pid,
            userId: me,
            role: "Developer",
            customRole: "",
            status: "active",
            invitedAt: nowISO(),
          });
        audit(pid, "Joined with the join link", "Members");
        saveBlob(blob);
        return { ok: true, status: "member", projectId: pid };
      }
      if (existing?.status === "requested")
        return { ok: true, status: "requested", projectId: pid };
      // A rejected request is the manager's answer: the same account may not
      // flip it back to requested on its own.
      if (existing?.status === "rejected")
        fail("Your earlier request to join was declined - ask a project manager for an invite.");
      if (existing) {
        existing.status = "requested";
        existing.role = "Developer";
      } else
        blob.members.push({
          id: uid("m"),
          projectId: pid,
          userId: me,
          role: "Developer",
          customRole: "",
          status: "requested",
          invitedAt: nowISO(),
        });
      audit(pid, "Requested to join", "Members");
      saveBlob(blob);
      return { ok: true, status: "requested", projectId: pid };
    }
    const pApprove = seg(/^\/api\/invites\/([^/]+)\/approve$/);
    const pReject = seg(/^\/api\/invites\/([^/]+)\/reject$/);
    if (method === "POST" && (pApprove || pReject)) {
      const id = (pApprove || pReject)[0];
      const m = blob.members.find((x) => x.id === id);
      if (!m) fail("Join request not found");
      need("manage_members", m.projectId, "Your role cannot manage members");
      if (m.status !== "requested") fail("That is not a pending join request");
      m.status = pApprove ? "active" : "rejected";
      audit(
        m.projectId,
        pApprove ? "Approved a join request" : "Rejected a join request",
        "Members",
      );
      saveBlob(blob);
      return { ok: true };
    }
  }
  {
    const invDecline = seg(/^\/api\/invites\/([^/]+)\/decline$/);
    if (method === "POST" && invDecline) {
      const inv = blob.invites.find((i) => i.id === invDecline[0]);
      if (!inv) fail("Invite not found");
      inv.status = "declined";
      saveBlob(blob);
      return { ok: true };
    }
    const invDel = seg(/^\/api\/invites\/([^/]+)$/);
    if (method === "DELETE" && invDel) {
      const inv = blob.invites.find((i) => i.id === invDel[0]);
      if (!inv) fail("Invite not found");
      need("manage_members", inv.projectId, "Your role cannot manage members");
      inv.status = "revoked";
      audit(
        inv.projectId,
        inv.email ? "Revoked invite for " + inv.email : "Revoked a join link",
        "Members",
      );
      saveBlob(blob);
      return { ok: true };
    }
    const mem1 = seg(/^\/api\/members\/([^/]+)$/);
    const memberRow = () => blob.members.find((m) => m.id === mem1?.[0]);
    if (mem1 && (method === "PATCH" || method === "DELETE")) {
      const m = memberRow();
      if (!m) fail("Member not found");
      need("manage_members", m.projectId, "Your role cannot manage members");
      const caller = memberOf(m.projectId, me);
      const isOwnerRecord = (x) =>
        !!x && (x.role === "Owner" || ownsProject(m.projectId, x.userId));
      if (isOwnerRecord(m) && caller?.role !== "Owner" && !ownsProject(m.projectId))
        fail("Only the project Owner can change an Owner member - use Transfer ownership instead");
      const otherOwner = () =>
        blob.members.some(
          (x) =>
            x.projectId === m.projectId &&
            x.status === "active" &&
            x.id !== m.id &&
            isOwnerRecord(x),
        );
      if (method === "DELETE") {
        if (isOwnerRecord(m) && m.status === "active" && !otherOwner())
          fail("This is the last active Owner - transfer ownership first");
        blob.members = blob.members.filter((x) => x.id !== m.id);
        audit(m.projectId, "Removed member", userName(m.userId));
        saveBlob(blob);
        return { ok: true };
      }
      if (b.status !== undefined) {
        if (!["active", "suspended"].includes(b.status)) fail("Status must be active or suspended");
        if (b.status === "suspended" && m.userId === me)
          fail("You cannot suspend yourself - ask another manager");
        if (b.status === "suspended" && isOwnerRecord(m) && !otherOwner())
          fail("This is the last active Owner - transfer ownership first");
        m.status = b.status;
        audit(
          m.projectId,
          b.status === "suspended" ? "Suspended member" : "Reactivated member",
          userName(m.userId),
        );
      }
      if (b.role !== undefined) {
        const role = String(b.role);
        if (role !== "custom" && !roleExists(m.projectId, role)) fail("Unknown role");
        if (role === "Owner" && caller?.role !== "Owner" && !ownsProject(m.projectId))
          fail("Only the project Owner can grant the Owner role - use Transfer ownership instead");
        // Do not let a manager place a seat on a custom role that holds
        // permissions the manager does not have (e.g. delete_report).
        if (role === "custom") {
          const cr = (blob.roles[m.projectId] || []).find(
            (r) => r.name === String(b.customRole || ""),
          );
          if (!cr) fail("Unknown custom role");
          refuseOverGrant(m.projectId, cr.perms || [], "assign a role with");
        }
        if (isOwnerRecord(m) && role !== "Owner" && !otherOwner())
          fail("This is the last Owner - transfer ownership first");
        m.role = role;
        if (b.customRole !== undefined) m.customRole = String(b.customRole || "");
        if (role !== "custom") m.customRole = "";
        audit(m.projectId, "Changed member role to " + role, userName(m.userId));
      }
      saveBlob(blob);
      return { ok: true };
    }
    const asset1 = seg(/^\/api\/assets\/([^/]+)$/);
    if (asset1 && (method === "PATCH" || method === "DELETE")) {
      const a = blob.assets.find((x) => x.id === asset1[0]);
      if (!a) fail("Asset not found");
      need("manage_assets", a.projectId, "Your role cannot manage assets");
      if (method === "DELETE") {
        const gone = new Set([a.id]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const x of blob.assets)
            if (x.parentId && gone.has(x.parentId) && !gone.has(x.id)) {
              gone.add(x.id);
              grew = true;
            }
        }
        blob.assets = blob.assets.filter((x) => !gone.has(x.id));
        audit(a.projectId, "Deleted asset", a.name);
      } else {
        a.name = String(b.name || a.name)
          .trim()
          .slice(0, 80);
        a.type = String(b.type || a.type);
        a.url = String(b.url ?? a.url).slice(0, 200);
        a.env = String(b.env || a.env);
        a.ownerId = b.ownerId !== undefined ? assertAssetOwner(a.projectId, b.ownerId) : a.ownerId;
        a.criticality = String(b.criticality || a.criticality);
        a.stack = String(b.stack ?? a.stack);
        a.scope = String(b.scope ?? a.scope);
        if (b.creds !== undefined) a.creds = String(b.creds);
        audit(a.projectId, "Updated asset", a.name);
      }
      saveBlob(blob);
      return { ok: true };
    }
  }

  {
    const rep = seg(/^\/api\/reports\/([^/]+)$/);
    if (method === "PATCH" && rep) {
      const r = needReport(rep[0], "edit_report");
      const columns = {
        title: 140,
        assetId: 4000,
        endpoint: 4000,
        type: 4000,
        cwe: 4000,
        owasp: 4000,
        cve: 4000,
        cvss: 4000,
        cvssVersion: 4000,
        cvssVector: 4000,
        description: 4000,
        impact: 4000,
        steps: 4000,
        poc: 4000,
        remediation: 4000,
        refs: 4000,
        tags: 4000,
        discoveryDate: 4000,
        dueDate: 4000,
        commentsDisabled: 4000,
        scope: 4000,
      };
      for (const [key, max] of Object.entries(columns))
        if (b[key] !== undefined) r[key] = b[key] == null ? "" : String(b[key]).slice(0, max);
      if (b.details !== undefined) {
        const cur = parseDetails(r.description).details;
        const merged = { ...cur, ...b.details };
        if (b.details.pocLinks === undefined) merged.pocLinks = cur.pocLinks || "";
        const links = normalizePocLinks(merged.pocLinks || "");
        if (!links.ok) fail(links.error);
        merged.pocLinks = links.value;
        r.description = packDetails(parseDetails(r.description).clean, merged);
      }
      if (SEVS.includes(b.severity)) r.severity = b.severity;
      r.updatedAt = nowISO();
      r.updatedBy = me;
      audit(r.projectId, "Updated report", r.refId);
      saveBlob(blob);
      return { ok: true };
    }
    if (method === "DELETE" && rep) {
      const r = needReport(rep[0], "delete_report");
      r.versions = r.versions || [];
      // Snapshot a copy without the version history itself, or every trash
      // doubles the blob until browser storage gives out.
      const { versions: _v, ...bare } = r;
      r.versions.push({ id: uid("rv"), at: nowISO(), by: me, snapshot: bare });
      r.deletedAt = nowISO();
      r.updatedBy = me;
      r.updatedAt = nowISO();
      audit(r.projectId, "Trashed report", r.refId);
      saveBlob(blob);
      return { ok: true };
    }
    const reactM = seg(/^\/api\/reports\/([^/]+)\/comments\/([^/]+)\/react$/);
    if (method === "POST" && reactM) {
      const r = needReport(reactM[0], "comment");
      const c = (r.comments || []).find((x) => x.id === reactM[1]);
      if (!c) fail("Comment not found");
      c.reactions = toggleReaction(c.reactions, me, String(b.emoji || ""));
      saveBlob(blob);
      return { ok: true, reactions: c.reactions };
    }
    const cEdit = seg(/^\/api\/reports\/([^/]+)\/comments\/([^/]+)\/edit$/);
    if (method === "POST" && cEdit) {
      const r = needReport(cEdit[0], "comment");
      const c = (r.comments || []).find((x) => x.id === cEdit[1]);
      if (!c) fail("Comment not found");
      if (c.who !== me && !permsOf(r.projectId).includes("manage_assets"))
        fail("Only the author (or a manager) can edit this comment");
      const text = String(b.text || "")
        .trim()
        .slice(0, 4000);
      if (!text) fail("Comment text required");
      c.text = text;
      c.editedAt = nowISO();
      saveBlob(blob);
      return { ok: true };
    }
    const cDel = seg(/^\/api\/reports\/([^/]+)\/comments\/([^/]+)$/);
    if (method === "DELETE" && cDel) {
      const r = needReport(cDel[0], "comment");
      const c = (r.comments || []).find((x) => x.id === cDel[1]);
      if (!c) fail("Comment not found");
      if (c.who !== me && !permsOf(r.projectId).includes("manage_assets"))
        fail("Only the author (or a manager) can delete this comment");
      r.comments = r.comments.filter((x) => x.id !== c.id);
      saveBlob(blob);
      return { ok: true };
    }
    const repSub = seg(
      /^\/api\/reports\/([^/]+)\/(comments|files|fix|closure|revalidation|reval-result|approve|reject|side|assign|severity|watch|restore|actions|share|versions)$/,
    );
    if (repSub) {
      const [ref, action] = repSub;
      if (method === "POST" && action === "comments") {
        const r = needReport(ref, "comment");
        if (r.commentsDisabled) fail("Comments are disabled on this report");
        const text = String(b.text || "").trim();
        if (!text) fail("Message is empty");
        const parentId = String(b.parentId || "") || null;
        const parent = parentId ? (r.comments || []).find((c) => c.id === parentId) : null;
        r.comments.push({
          id: uid("c"),
          who: me,
          text: text.slice(0, 4000),
          at: nowISO(),
          reactions: [],
          kind: b.kind === "note" ? "note" : "comment",
          parentId,
          actions: null,
          editedAt: null,
        });
        audit(r.projectId, "Commented on", r.refId);
        if (rulesOf(r.projectId).notifyOnComment !== false) {
          // Whoever the conversation is with hears about it: the replied-to
          // author first, then the assignee or reporter, never yourself.
          const targets = [
            ...new Set([parent?.who, r.assigneeId, r.reporterId].filter((id) => id && id !== me)),
          ];
          if (targets.length)
            notify(
              targets[0],
              `${meName()} ${parent ? "replied to your comment on" : "commented on"} ${r.refId}`,
              r.id,
              "comment",
            );
        }
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "files") {
        const r = needReport(ref, "comment");
        const rules = rulesOf(r.projectId);
        const maxMb =
          Number(rules.maxFileSizeMb) > 0
            ? Number(rules.maxFileSizeMb)
            : PROJECT_FILE_DEFAULTS.maxFileSizeMb;
        const maxFiles =
          Number(rules.maxFilesPerReport) > 0
            ? Number(rules.maxFilesPerReport)
            : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
        const clean = String(b.b64 || "").replace(/^data:[^,]*,/, "");
        const size = Math.floor((clean.length * 3) / 4);
        if (!size) fail("Empty file");
        if (size > maxMb * 1024 * 1024) fail(`Files must be under ${maxMb} MB (project setting)`);
        const quotaMb =
          Number(rules.storageQuotaMb) > 0
            ? Number(rules.storageQuotaMb)
            : GUEST_LIMITS.maxStoragePerProjectMb;
        const usedBytes = (blob.reports || [])
          .filter((x) => x.projectId === r.projectId)
          .reduce((n, x) => n + (x.files || []).reduce((m, f) => m + Number(f.size || 0), 0), 0);
        if (usedBytes + size > quotaMb * 1024 * 1024)
          fail(
            `Guest projects hold ${quotaMb} MB of attachments. Delete a file, or sign in with a real account for larger storage. ` +
              STORAGE_FULL_HELP,
          );
        if ((r.files || []).length >= maxFiles)
          fail(`Max ${maxFiles} files per report (project setting)`);
        r.files.push({
          id: uid("f"),
          name: String(b.name || "file").slice(0, 120),
          mime: String(b.mime || "application/octet-stream").slice(0, 100),
          b64: clean,
          size,
          uploadedBy: me,
          at: nowISO(),
        });
        audit(r.projectId, "Uploaded file " + String(b.name || "").slice(0, 40), r.refId);
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "fix") {
        const r = needReport(ref, "change_status");
        const rules = rulesOf(r.projectId);
        const commit = String(b.commit || "");
        if (rules.commitRequired && !commit.trim())
          fail("Project rules require a commit or PR link");
        if (rules.requireAssigneeBeforeFix && !r.assigneeId)
          fail(
            "Project rules: this finding has no assignee - assign someone before marking it fixed",
          );
        r.fix = { commit, notes: String(b.notes || ""), at: nowISO(), by: me };
        setStatus(r, "Fixed");
        if (r.reporterId !== me) notify(r.reporterId, `${meName()} marked ${r.refId} fixed`, r.id);
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "closure") {
        const r = needReport(ref, "change_status");
        const rules = rulesOf(r.projectId);
        if (rules.retestMandatory && r.status !== "Fixed" && r.reval?.status !== "passed")
          fail("Project rules require retest before closure");
        const evidence = String(b.evidence || "").trim();
        if (r.severity === "Critical" && rules.criticalEvidenceMb > 0 && evidence.length < 20)
          fail("Rules require evidence for Critical findings before closure");
        r.approvals = {
          needed: rules.approvalQuorum || 1,
          by: [],
          requestedAt: nowISO(),
          requestedBy: me,
        };
        setStatus(r, "Closure Requested");
        audit(r.projectId, "Requested closure", r.refId);
        managersOf(r.projectId)
          .filter((id) => id !== me)
          .forEach((id) =>
            notify(id, `${meName()} requested closure of ${r.refId}`, r.id, "closure"),
          );
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "revalidation") {
        const r = needReport(ref, "comment");
        const rules = rulesOf(r.projectId);
        const reason = String(b.reason || "");
        const note = String(b.note || "").trim();
        if (
          ![
            "Fix is deployed",
            "Cannot reproduce",
            "Severity looks wrong",
            "Closed issue needs another check",
          ].includes(reason)
        )
          fail("Pick a valid reason");
        if (!note) fail("Add a note for the pentester");
        if (
          rules.revalWho === "Developers only" &&
          !["Developer", "Project Manager", "Owner"].includes(memberOf(r.projectId)?.role)
        )
          fail("Project rules: only developers can request revalidation here");
        if (
          r.reval?.at &&
          rules.revalCooldownDays > 0 &&
          Date.now() - new Date(r.reval.at).getTime() < rules.revalCooldownDays * 864e5
        )
          fail(
            `Project rules allow one revalidation request every ${rules.revalCooldownDays} days`,
          );
        r.reval = {
          reason,
          note,
          build: String(b.build || ""),
          evidence: String(b.evidence || ""),
          at: nowISO(),
          by: me,
          status: "waiting",
        };
        setStatus(r, "Revalidation Requested");
        // The reporter and the project managers are the people who can act on a
        // revalidation request, so both hear about it, never the requester.
        const revalTargets = [
          ...new Set([r.reporterId, ...managersOf(r.projectId)].filter((id) => id && id !== me)),
        ];
        revalTargets.forEach((id) =>
          notify(id, `${meName()} requested revalidation of ${r.refId} (${reason})`, r.id, "reval"),
        );
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "reval-result") {
        const r = needReport(ref, "change_status");
        const passed = !!b.passed;
        const rules = rulesOf(r.projectId);
        if (
          passed &&
          rules.evidenceRequired &&
          !String(b.evidence || "").trim() &&
          !r.reval?.evidence
        )
          fail("Project rules require retest evidence");
        r.reval = {
          ...(r.reval || {}),
          status: passed ? "passed" : "failed",
          resultNote: String(b.evidence || ""),
          resultBy: me,
        };
        setStatus(r, passed ? "Fixed" : "Reopened");
        if (r.reval.by && r.reval.by !== me)
          notify(
            r.reval.by,
            `Revalidation ${r.reval.status} for ${r.refId}`,
            r.id,
            passed ? "status" : "sla",
          );
        audit(r.projectId, `Revalidation ${r.reval.status}`, r.refId);
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "approve") {
        const r = needReport(ref, "approve_closure");
        if (r.status !== "Closure Requested") fail("This finding is not awaiting closure");
        if (rulesOf(r.projectId).preventSelfApprove && [r.assigneeId, r.reporterId].includes(me))
          fail(
            "Project rules: the assignee or reporter cannot approve closure of their own finding - another approver must do it",
          );
        r.approvals =
          r.approvals && typeof r.approvals === "object"
            ? r.approvals
            : { needed: rulesOf(r.projectId).approvalQuorum || 1, by: [] };
        r.approvals.by = Array.isArray(r.approvals.by) ? r.approvals.by : [];
        if (!r.approvals.by.includes(me)) r.approvals.by.push(me);
        if (r.approvals.by.length < (r.approvals.needed || 1)) {
          saveBlob(blob);
          return { ok: true, approvals: r.approvals };
        }
        setStatus(r, "Closed");
        if (r.assigneeId !== me)
          notify(r.assigneeId, `Closure approved for ${r.refId}`, r.id, "closure");
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "reject") {
        const r = needReport(ref, "approve_closure");
        const reason = String(b.reason || "").trim();
        if (!reason) fail("Give a reason for rejection");
        r.approvals = {
          ...(r.approvals || {}),
          by: [],
          needed: rulesOf(r.projectId).approvalQuorum || 1,
        };
        setStatus(r, "In Progress");
        audit(r.projectId, "Rejected closure: " + reason.slice(0, 80), r.refId);
        if (r.assigneeId !== me)
          notify(
            r.assigneeId,
            `Closure rejected for ${r.refId}: ${reason.slice(0, 80)}`,
            r.id,
            "closure",
          );
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "side") {
        const r = needReport(ref, "approve_closure");
        const action2 = String(b.action || "");
        const allowedSide = [...SIDE, ...(rulesOf(r.projectId).customStatuses || [])];
        if (!allowedSide.includes(action2)) fail("Unknown action");
        setStatus(r, action2);
        if (String(b.reason || "").trim())
          audit(r.projectId, `${action2}: ${String(b.reason).slice(0, 80)}`, r.refId);
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "assign") {
        const r = needReport(ref, "assign");
        const userId = String(b.userId || "");
        if (userId && !memberOf(r.projectId, userId))
          fail("That user is not a member of this project");
        r.assigneeId = userId;
        r.history.push({ status: "Assigned", who: me, at: nowISO() });
        audit(r.projectId, "Assigned to " + (userId ? userName(userId) : "nobody"), r.refId);
        if (userId && userId !== me)
          notify(userId, `You were assigned ${r.refId}`, r.id, "assignment");
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "severity") {
        const r = needReport(ref, "edit_report");
        const sev = String(b.severity || "");
        if (!SEVS.includes(sev)) fail("Unknown severity");
        r.severity = sev;
        audit(r.projectId, "Changed severity to " + sev, r.refId);
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "watch") {
        const r = needReport(ref, "view");
        blob.watchers = blob.watchers || [];
        const on = b.watch !== false;
        blob.watchers = blob.watchers.filter((w) => !(w.reportId === r.id && w.userId === me));
        if (on) blob.watchers.push({ reportId: r.id, userId: me });
        saveBlob(blob);
        return { ok: true, watching: on };
      }
      if (method === "POST" && action === "restore") {
        const r = reportOf(ref, true);
        if (!permsOf(r.projectId).includes("delete_report"))
          fail("Your role cannot do this (needs delete_report)");
        if (!r.deletedAt) fail("Report is not in trash");
        r.deletedAt = null;
        r.updatedAt = nowISO();
        r.updatedBy = me;
        audit(r.projectId, "Restored report from trash", r.refId);
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "actions") {
        const r = needReport(ref, "comment");
        const title = String(b.title || "")
          .trim()
          .slice(0, 200);
        if (!title) fail("Action title required");
        r.comments = r.comments || [];
        r.comments.push({
          id: uid("c"),
          who: me,
          text: title,
          at: nowISO(),
          reactions: [],
          kind: "action",
          parentId: null,
          actions: { owner: String(b.owner || "").slice(0, 64), done: false },
          editedAt: null,
        });
        saveBlob(blob);
        return { ok: true };
      }
      if (method === "POST" && action === "share") {
        const r = needReport(ref, "view");
        blob.shareLinks = blob.shareLinks || [];
        const token = randFrom(24, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789-_");
        const days = Math.max(1, Math.min(90, Number(b.days || 7)));
        const link = {
          id: uid("sl"),
          token,
          projectId: r.projectId,
          kind: "report",
          refId: r.refId,
          createdBy: me,
          expiresAt: new Date(Date.now() + days * 864e5).toISOString(),
          createdAt: nowISO(),
        };
        blob.shareLinks.push(link);
        saveBlob(blob);
        return { ok: true, token, url: "/share/" + token, expires: link.expiresAt };
      }
      if (method === "POST" && action === "versions") {
        const r = needReport(ref, "edit_report");
        r.versions = r.versions || [];
        const { versions: _v, ...bare } = r;
        r.versions.push({
          id: uid("rv"),
          at: nowISO(),
          by: me,
          snapshot: JSON.parse(JSON.stringify(bare)),
        });
        if (r.versions.length > 20) r.versions = r.versions.slice(-20);
        saveBlob(blob);
        return { ok: true };
      }
    }
    const file1 = seg(/^\/api\/files\/([^/]+)$/);
    if (method === "DELETE" && file1) {
      const report = blob.reports.find((r) => (r.files || []).some((f) => f.id === file1[0]));
      if (!report) fail("File not found");
      const f = report.files.find((x) => x.id === file1[0]);
      const perms = permsOf(report.projectId);
      if (!perms.includes("view") || (!perms.includes("manage_assets") && f.uploadedBy !== me))
        fail("Only the uploader or a manager can delete files");
      report.files = report.files.filter((x) => x.id !== f.id);
      saveBlob(blob);
      return { ok: true };
    }
  }

  if (method === "GET" && path === "/api/audit") {
    // Mirror the server: the audit log is only visible for projects this account
    // is a member of AND whose role grants view_audit or export. Returning the
    // whole blob let any guest account read every other tenant's activity.
    const mine = blob.members
      .filter((m) => m.userId === me && m.status === "active")
      .map((m) => m.projectId);
    const allowed = mine.filter((pid) => {
      const p = permsOf(pid);
      return p.includes("view_audit") || p.includes("export");
    });
    const only = parsed.searchParams.get("projectId") || "";
    if (only) {
      if (!mine.includes(only)) fail("Not a member of this project");
      if (!allowed.includes(only)) fail("Your role cannot view the audit log for this project");
    }
    const scope = only ? [only] : allowed;
    const limit = Math.min(10000, Math.max(1, Number(parsed.searchParams.get("limit")) || 2000));
    const offset = Math.max(0, Number(parsed.searchParams.get("offset")) || 0);
    const rows = blob.audit
      .filter((a) => scope.includes(a.projectId))
      .slice()
      .reverse()
      .slice(offset, offset + limit);
    return {
      audit: rows.map((a) => ({
        id: a.id,
        at: a.at,
        who: a.who,
        action: a.action,
        item: a.item,
        projectId: a.projectId,
      })),
    };
  }
  if (method === "POST" && path === "/api/notifications/read-all") {
    blob.notifications.forEach((n) => {
      if (n.userId === me) n.read = true;
    });
    saveBlob(blob);
    return { ok: true };
  }
  {
    const nRead = seg(/^\/api\/notifications\/([^/]+)\/read$/);
    if (method === "POST" && nRead) {
      const n = blob.notifications.find((x) => x.id === nRead[0] && x.userId === me);
      if (n) n.read = true;
      saveBlob(blob);
      return { ok: true };
    }
    const keyDel = seg(/^\/api\/keys\/([^/]+)$/);
    if (method === "DELETE" && keyDel) {
      const k = blob.apiKeys.find((x) => x.id === keyDel[0]);
      if (
        !k ||
        !["manage_integrations", "manage_members"].some((p) => permsOf(k.projectId).includes(p))
      )
        fail("Not allowed");
      blob.apiKeys = blob.apiKeys.filter((x) => x.id !== k.id);
      saveBlob(blob);
      return { ok: true };
    }
    if (method === "POST" && path === "/api/webhooks") {
      const url = String(b.url || "");
      if (!/^https:\/\/.+/.test(url)) fail("Enter a valid https URL");
      const pid = String(b.projectId || "");
      needAny(["manage_integrations", "manage_members"], pid, "Only managers can add webhooks");
      if (rulesOf(pid).allowWebhooks === false)
        fail("Webhooks are disabled in this project settings");
      const events = Array.isArray(b.events)
        ? b.events.filter((e) => WEBHOOK_EVENTS.includes(e))
        : [];
      const hook = {
        id: uid("w"),
        url,
        events: (events.length ? events : ["status change", "closure"]).join(", "),
        projectId: pid,
        createdBy: me,
        format: normalizeWebhookFormat(b.format),
        signingSecret: String(b.signingSecret || "").slice(0, 200),
      };
      blob.webhooks.push(hook);
      audit(pid, "Added webhook", url.slice(0, 60));
      saveBlob(blob);
      return { ok: true, id: hook.id };
    }
    const hook1 = seg(/^\/api\/webhooks\/([^/]+)$/);
    if (method === "DELETE" && hook1) {
      const h = blob.webhooks.find((x) => x.id === hook1[0]);
      if (!h) fail("Webhook not found");
      if (
        h.createdBy !== me &&
        !["manage_integrations", "manage_members"].some((p) => permsOf(h.projectId).includes(p))
      )
        fail("Not allowed");
      blob.webhooks = blob.webhooks.filter((x) => x.id !== h.id);
      saveBlob(blob);
      return { ok: true };
    }
    const hookTest = seg(/^\/api\/webhooks\/([^/]+)\/test$/);
    if (method === "POST" && hookTest) {
      const h = blob.webhooks.find((x) => x.id === hookTest[0]);
      if (!h) fail("Webhook not found");
      // Same gate as the server: only the webhook's creator or a manager may
      // test it. Response is a "not delivered" note for guests, but the
      // authorization must still hold so a stranger cannot probe it.
      if (
        h.createdBy !== me &&
        !permsOf(h.projectId).some((p) => p === "manage_integrations" || p === "manage_members")
      )
        fail("Not allowed");
      return {
        ok: false,
        latencyMs: 0,
        message:
          "Webhook test needs a real account - guest webhooks are saved in this browser only and are not delivered.",
      };
    }
  }
  // ---- feature routes (parity with api.server.js) ----
  blob.orgs = blob.orgs || [];
  blob.announcements = blob.announcements || [];
  blob.shareLinks = blob.shareLinks || [];
  blob.projectWatchers = blob.projectWatchers || [];

  if (method === "GET" && path === "/api/me/login-history")
    return {
      ok: true,
      events: [
        {
          id: "guest",
          kind: "sign-in",
          at: meUserRow.createdAt || nowISO(),
          ua: "Guest browser session",
          ip_hash: "",
        },
      ],
    };
  if (method === "GET" && path === "/api/me/activity")
    return {
      ok: true,
      events: [
        {
          id: "guest",
          kind: "sign-in",
          detail: "Guest browser session",
          at: meUserRow.createdAt || nowISO(),
        },
      ],
      guest: true,
    };
  if (method === "GET" && path === "/api/me/security-signals") {
    // Guest workspaces live in this browser, so there is one local session and
    // no server login history; hand the detector that minimal, honest input
    // rather than inventing signals that would show as findings.
    const logins = [
      {
        kind: "sign-in",
        device_name: "This browser (guest mode)",
        ip_hash: "",
        at: meUserRow.createdAt || nowISO(),
      },
    ];
    return { ok: true, guest: true, ...detectAnomalies({ logins, actions: [] }) };
  }
  if (method === "GET" && path === "/api/me/sessions")
    return {
      ok: true,
      sessions: [
        { current: true, note: "This device - guest session in this browser", userId: me },
      ],
    };
  if (method === "POST" && path === "/api/me/signout-everywhere") {
    clearGuestSession();
    return { ok: true };
  }
  if (method === "POST" && path === "/api/me/export")
    return {
      ok: true,
      exportedAt: nowISO(),
      profile: meUserRow,
      memberships: blob.members.filter((m) => m.userId === me),
      reports: blob.reports.filter((r) => r.reporterId === me),
      comments: blob.reports.flatMap((r) => (r.comments || []).filter((c) => c.who === me)),
    };
  if (method === "POST" && path === "/api/me/delete") {
    if (!/\b(INFO|DELETE)\b/.test(String(b.confirm || "").toUpperCase()))
      fail("Type DELETE to confirm");
    return {
      ok: true,
      message:
        'Guest data lives only in this browser - use "Erase guest data" on the login page to remove it permanently.',
    };
  }
  if (method === "POST" && path === "/api/me/digest/test")
    return {
      ok: true,
      mail: {
        skipped: true,
        reason:
          "Guest mode has no mailer - digests need a real account with SMTP/Resend configured",
      },
    };
  if (method === "GET" && path === "/api/passkeys")
    return {
      ok: true,
      enabled: false,
      implemented: false,
      note: "Passkey sign-in is not implemented in this build. Email code and magic-link sign-in are the supported methods.",
      serverTime: nowISO(),
    };
  if (method === "GET" && path === "/api/auth/providers")
    return {
      email: true,
      google: false,
      microsoft: false,
      passkeys: false,
      codeFlow: false,
      signup: false,
      known: false,
      oauth: [],
    };
  if (method === "GET" && path === "/api/rate-limit/policy")
    return {
      ok: true,
      windowMs: 60000,
      maxBuckets: 20000,
      activeBuckets: 0,
      policy: [
        {
          key: "gate",
          label: "Connections per IP (pre-auth)",
          perMinute: 600,
          scope: "any request",
        },
        { key: "pubx", label: "Public API per IP", perMinute: 60, scope: "/api/public/*" },
        {
          key: "pub",
          label: "Public / unauthenticated routes",
          perMinute: 300,
          scope: "route.public",
        },
        {
          key: "invite",
          label: "Invite accept per IP",
          perMinute: 10,
          scope: "/api/invites/accept",
        },
        { key: "join", label: "Join per IP", perMinute: 30, scope: "*/join" },
        {
          key: "write",
          label: "Writes per account",
          perMinute: 120,
          scope: "POST /api/reports|/api/projects/*",
        },
        { key: "state", label: "State polls per account", perMinute: 120, scope: "/api/state" },
        {
          key: "cve",
          label: "Connector lookups per IP",
          perMinute: 120,
          scope: "/api/connectors/*",
        },
        { key: "health", label: "Health checks per account", perMinute: 30, scope: "/api/health" },
        {
          key: "test",
          label: "Connection tests/runs per account",
          perMinute: 20,
          scope: "POST */test|*/run",
        },
      ],
      note: "Guest mode runs entirely in this browser; the server applies these limits to real accounts.",
    };
  if (method === "GET" && path === "/api/openapi.json") {
    const m = await import("./openapi.js");
    return m.OPENAPI_SPEC;
  }
  if (method === "GET" && path === "/api/orgs") {
    // Mirror the server: only orgs this account created or shares through a
    // project it is an active member of, and only its own projects inside.
    const myPids = blob.members
      .filter((m) => m.userId === me && m.status === "active")
      .map((m) => m.projectId);
    const myProjects = blob.projects.filter((pr) => myPids.includes(pr.id));
    const reachable = new Set(myProjects.map((pr) => pr.orgId).filter(Boolean));
    return {
      ok: true,
      orgs: blob.orgs
        .filter((o) => o.createdBy === me || reachable.has(o.id))
        .map((o) => ({
          ...o,
          projects: myProjects
            .filter((pr) => pr.orgId === o.id)
            .map((pr) => ({ id: pr.id, name: pr.name })),
        })),
    };
  }
  if (method === "POST" && path === "/api/orgs") {
    const name = String(b.name || "")
      .trim()
      .slice(0, 80);
    if (!name) fail("Organisation name required");
    const org = { id: uid("org"), name, createdBy: me, archived: false, createdAt: nowISO() };
    blob.orgs.push(org);
    saveBlob(blob);
    return { ok: true, id: org.id };
  }
  {
    const orgArch = seg(/^\/api\/orgs\/([^/]+)\/archive$/);
    if (method === "POST" && orgArch) {
      const o = blob.orgs.find((x) => x.id === orgArch[0]);
      if (!o) fail("Organisation not found");
      if (o.createdBy !== me) fail("Only the organisation creator can archive it");
      o.archived = b.archived !== false;
      saveBlob(blob);
      return { ok: true, archived: o.archived };
    }
    if (method === "GET" && path === "/api/announcements") {
      // Mirror the server's scoping: workspace-wide posts plus the ones for
      // projects this account is an active member of.
      const myPids = new Set(
        blob.members
          .filter((m) => m.userId === me && m.status === "active")
          .map((m) => m.projectId),
      );
      return {
        ok: true,
        announcements: blob.announcements
          .filter((a) => !a.projectId || myPids.has(a.projectId))
          .reverse()
          .slice(0, 20),
      };
    }
    if (method === "POST" && path === "/api/announcements") {
      const text = String(b.text || "")
        .trim()
        .slice(0, 500);
      if (!text) fail("Announcement text required");
      const a = {
        id: uid("an"),
        text,
        kind: String(b.kind || "info").slice(0, 20),
        projectId: String(b.projectId || "").slice(0, 64),
        createdBy: me,
        at: nowISO(),
      };
      blob.announcements.push(a);
      saveBlob(blob);
      return { ok: true, id: a.id };
    }
    const pubShare = seg(/^\/api\/public\/share\/([^/]+)$/);
    if (method === "GET" && pubShare) {
      const row = blob.shareLinks.find((x) => x.token === pubShare[0]);
      if (!row) fail("Share link not found");
      if (row.expiresAt && new Date(row.expiresAt).getTime() < Date.now())
        fail("This share link has expired");
      const proj = blob.projects.find((x) => x.id === row.projectId);
      if (row.kind === "report") {
        const r = blob.reports.find(
          (x) => x.refId === row.refId && x.projectId === row.projectId && !x.deletedAt,
        );
        if (!r) fail("Shared report not found");
        return {
          ok: true,
          kind: "report",
          project: proj ? { name: proj.name } : null,
          report: {
            refId: r.refId,
            title: r.title,
            severity: r.severity,
            status: r.status,
            endpoint: r.endpoint,
            description: r.description,
            createdAt: r.createdAt,
          },
        };
      }
      return {
        ok: true,
        kind: "project",
        project: proj ? { name: proj.name, description: proj.description } : null,
        reports: blob.reports
          .filter((r) => r.projectId === row.projectId && !r.deletedAt)
          .map((r) => ({
            refId: r.refId,
            title: r.title,
            severity: r.severity,
            status: r.status,
            created_at: r.createdAt,
          })),
      };
    }
    const pWatch = seg(/^\/api\/projects\/([^/]+)\/watchers$/);
    if (pWatch && method === "GET") {
      need("view", pWatch[0], "No access");
      return {
        ok: true,
        watcherIds: blob.projectWatchers
          .filter((w) => w.projectId === pWatch[0])
          .map((w) => w.userId),
      };
    }
    if (pWatch && method === "POST") {
      need("view", pWatch[0], "No access");
      const watch = b.watch !== false;
      blob.projectWatchers = blob.projectWatchers.filter(
        (w) => !(w.projectId === pWatch[0] && w.userId === me),
      );
      if (watch) blob.projectWatchers.push({ projectId: pWatch[0], userId: me });
      saveBlob(blob);
      return { ok: true, watch };
    }
    const pShares = seg(/^\/api\/projects\/([^/]+)\/share-links$/);
    if (pShares && method === "GET") {
      need("view", pShares[0], "No access");
      // Mirror the server: the share-link token is deliberately not listed,
      // otherwise a read-only member could copy a link and use it externally.
      return {
        ok: true,
        links: blob.shareLinks
          .filter((x) => x.projectId === pShares[0])
          .map((l) => ({
            id: l.id,
            projectId: l.projectId,
            kind: l.kind,
            refId: l.refId,
            createdBy: l.createdBy,
            expiresAt: l.expiresAt,
            createdAt: l.createdAt,
          })),
      };
    }
    if (pShares && method === "POST") {
      needAny(
        ["manage_settings", "manage_assets"],
        pShares[0],
        "Only managers can create share links",
      );
      const token = randFrom(24, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789-_");
      const days = Math.max(1, Math.min(90, Number(b.days || 7)));
      const kind = b.kind === "project" ? "project" : "report";
      const link = {
        id: uid("sl"),
        token,
        projectId: pShares[0],
        kind,
        refId: kind === "report" ? String(b.refId || "").slice(0, 40) : "",
        createdBy: me,
        expiresAt: new Date(Date.now() + days * 864e5).toISOString(),
        createdAt: nowISO(),
      };
      blob.shareLinks.push(link);
      audit(pShares[0], "Created share link", link.refId || "project");
      saveBlob(blob);
      return { ok: true, token, url: "/share/" + token, expires: link.expiresAt };
    }
    const slDel = seg(/^\/api\/share-links\/([^/]+)$/);
    if (method === "DELETE" && slDel) {
      const row = blob.shareLinks.find((x) => x.id === slDel[0]);
      if (!row) fail("Share link not found");
      blob.shareLinks = blob.shareLinks.filter((x) => x.id !== row.id);
      saveBlob(blob);
      return { ok: true };
    }
    const pClone = seg(/^\/api\/projects\/([^/]+)\/clone$/);
    if (method === "POST" && pClone) {
      need("manage_settings", pClone[0], "Only managers can clone a project");
      guestQuota("projects");
      const src = projectOf(pClone[0]);
      const id = uid("p");
      blob.projects.push({
        id,
        name: String(b.name || src.name + " (clone)").slice(0, 80),
        description: src.description || "",
        prefix: src.prefix || "MTG",
        ownerId: me,
        orgId: src.orgId || "",
        createdAt: nowISO(),
      });
      blob.members.push({
        id: uid("m"),
        projectId: id,
        userId: me,
        role: "Project Manager",
        customRole: "",
        status: "active",
        invitedAt: nowISO(),
      });
      blob.rules[id] = JSON.parse(JSON.stringify(rulesOf(pClone[0])));
      blob.roles[id] = [];
      for (const a of blob.assets.filter((x) => x.projectId === pClone[0]))
        blob.assets.push({ ...JSON.parse(JSON.stringify(a)), id: uid("as"), projectId: id });
      audit(id, "Cloned project", src.name);
      saveBlob(blob);
      return { ok: true, id };
    }
    const pRestore = seg(/^\/api\/projects\/([^/]+)\/restore$/);
    if (method === "POST" && pRestore) {
      const proj = blob.projects.find((p) => p.id === pRestore[0]);
      if (!proj) fail("Project not found");
      if (proj.ownerId !== me) fail("Only the project Owner can restore a project");
      if (!proj.deletedAt) fail("Project is not in the trash");
      proj.deletedAt = null;
      audit(proj.id, "Restored project", proj.name);
      saveBlob(blob);
      return { ok: true };
    }
    const pDelete = seg(/^\/api\/projects\/([^/]+)$/);
    if (method === "DELETE" && pDelete) {
      const proj = blob.projects.find((p) => p.id === pDelete[0]);
      if (!proj) fail("Project not found");
      if (proj.ownerId !== me) fail("Only the project Owner can delete a project");
      proj.deletedAt = nowISO();
      audit(proj.id, "Deleted project", proj.name);
      saveBlob(blob);
      return { ok: true };
    }
    const pArchT = seg(/^\/api\/projects\/([^/]+)\/archive-toggle$/);
    if (method === "POST" && pArchT) {
      need("manage_settings", pArchT[0], "Only managers can archive a project");
      const rr = { ...rulesOf(pArchT[0]) };
      rr.admin = { ...(rr.admin || {}), archived: !!b.archived };
      blob.rules[pArchT[0]] = rr;
      saveBlob(blob);
      return { ok: true };
    }
    const pWebhookDel = seg(/^\/api\/projects\/([^/]+)\/webhooks\/([^/]+)\/deliveries$/);
    if (method === "GET" && pWebhookDel) {
      needAny(
        ["manage_integrations", "manage_members"],
        pWebhookDel[0],
        "Only integration managers can view webhook deliveries",
      );
      return { ok: true, deliveries: [] };
    }
    const pVers1 = seg(/^\/api\/projects\/([^/]+)\/versions\/([^/]+)$/);
    const pVers2 = seg(/^\/api\/projects\/([^/]+)\/reports\/([^/]+)\/versions$/);
    const pVers = pVers1 || pVers2;
    if (method === "GET" && pVers) {
      need("view", pVers[0], "No access");
      const r = blob.reports.find((x) => x.refId === pVers[1] && x.projectId === pVers[0]);
      return { ok: true, versions: r ? (r.versions || []).slice().reverse() : [] };
    }
    const pAssetsImp = seg(/^\/api\/projects\/([^/]+)\/assets-import$/);
    if (method === "POST" && pAssetsImp) {
      need("manage_assets", pAssetsImp[0], "Only asset managers can import assets");
      const m = await import("./importers.js");
      const rows = m.parseAssetsCsv(String(b.text || ""));
      let created = 0;
      for (const a of rows) {
        blob.assets.push({
          id: uid("as"),
          projectId: pAssetsImp[0],
          parentId: "",
          name: a.name,
          env: a.env,
          criticality: a.criticality,
          ownerName: a.ownerName,
          type: a.type,
          url: a.url,
        });
        created++;
      }
      audit(pAssetsImp[0], "Imported assets", created + " rows");
      saveBlob(blob);
      return { ok: true, created };
    }
    const pCompliance = seg(/^\/api\/projects\/([^/]+)\/compliance\/([^/]+)$/);
    if (method === "GET" && pCompliance) {
      need("view", pCompliance[0], "No access");
      const m = await import("./compliance.js");
      const pack = m.buildEvidencePack({
        reports: blob.reports.filter((r) => r.projectId === pCompliance[0] && !r.deletedAt),
        audit: blob.audit.filter((a) => a.projectId === pCompliance[0]),
        memberCount: blob.members.filter((x) => x.projectId === pCompliance[0]).length,
        projectCount: 1,
        framework: ["soc2", "iso27001", "pci"].includes(pCompliance[1]) ? pCompliance[1] : "soc2",
      });
      return { ok: true, ...pack };
    }
    const pBranding = seg(/^\/api\/projects\/([^/]+)\/branding$/);
    if (method === "GET" && pBranding) {
      need("view", pBranding[0], "No access");
      return { ok: true, branding: rulesOf(pBranding[0]).branding || {} };
    }
    if (method === "POST" && pBranding) {
      need("manage_settings", pBranding[0], "Only managers can change branding");
      const rr = { ...rulesOf(pBranding[0]) };
      rr.branding = {
        name: String(b.name || "").slice(0, 80),
        color: /^#[0-9a-fA-F]{3,8}$/.test(String(b.color || "").trim())
          ? String(b.color).trim()
          : "",
        footer: String(b.footer || "").slice(0, 200),
        logoUrl: /^https?:\/\//i.test(String(b.logoUrl || ""))
          ? String(b.logoUrl).slice(0, 500)
          : "",
      };
      blob.rules[pBranding[0]] = rr;
      saveBlob(blob);
      return { ok: true };
    }
    const pDigestSend = seg(/^\/api\/projects\/([^/]+)\/digest\/send$/);
    if (method === "POST" && pDigestSend)
      return { ok: true, mail: { skipped: true, reason: "Guest mode has no mailer configured" } };
    const pEvidence = seg(/^\/api\/projects\/([^/]+)\/evidence-zip$/);
    if (method === "GET" && pEvidence) {
      need("export", pEvidence[0], "Your role cannot export evidence");
      const reports = blob.reports.filter((r) => r.projectId === pEvidence[0] && !r.deletedAt);
      return {
        ok: true,
        manifest: reports.map((r) => ({
          ref: r.refId,
          title: r.title,
          severity: r.severity,
          status: r.status,
          files: (r.files || []).map((f) => f.name),
        })),
        note: "Evidence manifest (guest).",
      };
    }
  }
  // Free AI assistance in guest mode. A guest workspace has no server, so
  // there is no deployment key to borrow - and the browser must never hold
  // one. The assistant still works if the guest pastes their own free
  // provider key, stored in this browser only; with no key the request is
  // refused with the plain "not configured" message the UI turns into a
  // manual-entry hint.
  if (path === "/api/ai/status" && method === "GET") {
    const m = await import("./ai.js");
    const saved = guestAiKey();
    const provider = saved
      ? m.providerFromKey(saved.provider, saved.apiKey, {
          model: saved.model,
          accountId: saved.accountId,
        })
      : null;
    return {
      ok: true,
      ...m.aiStatusView({
        provider,
        envFlags: {},
        stored: { hasKey: !!saved, provider: saved?.provider || "", model: saved?.model || "" },
      }),
      guestMode: true,
    };
  }
  if (path === "/api/ai/suggest" && method === "POST") {
    const m = await import("./ai.js");
    const taskId = String(b?.task || "").trim();
    if (!m.AI_TASK_IDS.includes(taskId)) fail("Pick an AI task: " + m.AI_TASK_IDS.join(", "));
    const finding = b?.finding;
    if (!finding || typeof finding !== "object") fail("Send the finding to work from");
    if (!String(finding.title || "").trim())
      fail("Add a title to the finding before asking for a suggestion");
    // Same guard as the server route (ai-guard.js): a request that is trying to
    // override Migi's instructions is refused with a plain message before any
    // key is used or any provider is called.
    const guard = m.checkSuggestionInput(finding);
    if (!guard.ok) fail(guard.reason);
    const saved = guestAiKey();
    if (!saved)
      fail(
        "AI is not configured in guest mode. Paste your own free provider key below - it is stored in this browser only - or sign in to use the deployment's key.",
      );
    const provider = m.providerFromKey(saved.provider, saved.apiKey, {
      model: saved.model,
      accountId: saved.accountId,
    });
    if (!provider) fail("Unknown AI provider");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    let reply = "";
    try {
      const r = await fetch(provider.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + provider.key },
        body: JSON.stringify(m.buildChatRequest(taskId, finding, provider)),
        signal: ctl.signal,
      });
      if (!r.ok) {
        // The provider's body is dropped, never forwarded: it can carry the
        // request, a masked key or an internal host. Same rule as the server.
        await r.text().catch(() => "");
        if (r.status === 401 || r.status === 403)
          fail(provider.label + " refused the key - check it in Settings -> AI");
        if (r.status === 429)
          fail(provider.label + " free-tier limit reached - wait a minute and try again");
        fail(
          provider.label +
            " answered HTTP " +
            r.status +
            " - try again, or pick another provider in Settings -> AI",
        );
      }
      reply = m.chatText(await r.json().catch(() => null));
    } catch (e) {
      if (String(e?.message || "").match(/refused the key|limit reached|answered HTTP/)) throw e;
      fail(
        "Could not reach " +
          provider.label +
          (e?.name === "AbortError" ? " - it took too long" : " - try again in a moment"),
      );
    } finally {
      clearTimeout(timer);
    }
    const out = m.applySuggestion(taskId, reply, finding, { force: !!b?.force });
    return {
      ok: true,
      task: taskId,
      provider: provider.label,
      model: provider.model,
      trainsOnFree: !!provider.trainsOnFree,
      ...out,
    };
  }
  if (path === "/api/me/ai-key" && (method === "PATCH" || method === "DELETE")) {
    if (method === "DELETE") {
      clearGuestAiKey();
      return { ok: true, ownKey: false };
    }
    const m = await import("./ai.js");
    const providerId = String(b?.provider || "")
      .trim()
      .toLowerCase();
    const apiKey = String(b?.apiKey || "").trim();
    if (!apiKey) fail("Paste the provider's API key first");
    if (!m.AI_PROVIDERS[providerId]) fail("Unknown AI provider");
    const accountId = String(b?.accountId || "").trim();
    if (m.AI_PROVIDERS[providerId].accountEnv && !accountId)
      fail(m.AI_PROVIDERS[providerId].label + " needs the account id as well as the token");
    storeGuestAiKey({
      provider: providerId,
      apiKey,
      model: String(b?.model || "")
        .trim()
        .slice(0, 80),
      accountId: accountId.slice(0, 80),
    });
    return {
      ok: true,
      ownKey: true,
      provider: m.AI_PROVIDERS[providerId].label,
      model: String(b?.model || "").trim() || m.AI_PROVIDERS[providerId].model,
    };
  }

  // Whole-report drafting in guest mode: same contract as the signed-in route,
  // using the browser-held key. With no key the guest is told where to add one.
  if (path === "/api/ai/report" && method === "POST") {
    const m = await import("./ai-whole.js");
    const brief = String(b?.brief || "").trim();
    if (!brief) fail("Describe the finding in a sentence or two first");
    if (brief.length > 4000) fail("Keep the brief under 4000 characters");
    const template = String(b?.template || "");
    // The finding on the form, when the editor sends it: used to split the
    // draft into fill-vs-propose and to keep the reporter's own title. Read
    // only - this path writes nothing to the guest blob.
    const existing = b?.finding && typeof b.finding === "object" ? m.reportContext(b.finding) : {};
    const guard = m.checkReportInput(brief, { template });
    if (!guard.ok) fail(guard.reason);
    const saved = guestAiKey();
    if (!saved)
      fail(
        "AI is not configured in guest mode. Paste your own free provider key in Settings -> AI - it is stored in this browser only - or sign in to use the deployment's key.",
      );
    const mod = await import("./ai.js");
    const provider = mod.providerFromKey(saved.provider, saved.apiKey, {
      model: saved.model,
      accountId: saved.accountId,
    });
    if (!provider) fail("Unknown AI provider");
    const body = m.buildReportRequest(brief, provider, { template });
    if (!body) fail("Describe the finding in a sentence or two first");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    let reply = "";
    try {
      const r = await fetch(provider.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + provider.key },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      if (!r.ok) {
        await r.text().catch(() => "");
        if (r.status === 401 || r.status === 403)
          fail(provider.label + " refused the key - check it in Settings -> AI");
        if (r.status === 429)
          fail(provider.label + " free-tier limit reached - wait a minute and try again");
        fail(
          provider.label +
            " answered HTTP " +
            r.status +
            " - try again, or pick another provider in Settings -> AI",
        );
      }
      reply = mod.chatText(await r.json().catch(() => null));
    } catch (e) {
      if (String(e?.message || "").match(/refused the key|limit reached|answered HTTP/)) throw e;
      fail(
        "Could not reach " +
          provider.label +
          (e?.name === "AbortError" ? " - it took too long" : " - try again in a moment"),
      );
    } finally {
      clearTimeout(timer);
    }
    const out = m.parseReportDraft(reply, existing);
    const { fill, proposals } = m.reportProposal(out.draft, existing);
    return {
      ok: true,
      provider: provider.label,
      model: provider.model,
      trainsOnFree: !!provider.trainsOnFree,
      draft: out.draft,
      filled: out.filled,
      fill,
      proposals,
    };
  }

  // Docs guidance in guest mode. The guide content ships in the bundle, so the
  // degraded answer (matching topics) needs no key and no network at all.
  if (path === "/api/docs/ask" && method === "POST") {
    const m = await import("./ai-whole.js");
    const question = String(b?.question || "").trim();
    if (!question) fail("Ask a question about Mitigo's docs");
    if (question.length > 1000) fail("Keep the question under 1000 characters");
    const guard = m.checkQuestionInput(question);
    if (!guard.ok) fail(guard.reason);
    const saved = guestAiKey();
    const topics = m.docsSearch(question);
    if (!topics.length) return { ok: true, ...m.answerFromDocs(question), noMatch: true };
    if (!saved) return { ok: true, ...m.answerFromDocs(question), configured: false };
    const mod = await import("./ai.js");
    const provider = mod.providerFromKey(saved.provider, saved.apiKey, {
      model: saved.model,
      accountId: saved.accountId,
    });
    if (!provider) return { ok: true, ...m.answerFromDocs(question), configured: false };
    const body = m.buildGuidanceRequest(question, topics, provider);
    if (!body) return { ok: true, ...m.answerFromDocs(question) };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    let reply = "";
    try {
      const r = await fetch(provider.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + provider.key },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      if (!r.ok) {
        await r.text().catch(() => "");
        if (r.status === 401 || r.status === 403)
          fail(provider.label + " refused the key - check it in Settings -> AI");
        if (r.status === 429)
          fail(provider.label + " free-tier limit reached - wait a minute and try again");
        fail(
          provider.label +
            " answered HTTP " +
            r.status +
            " - try again, or pick another provider in Settings -> AI",
        );
      }
      reply = mod.chatText(await r.json().catch(() => null));
    } catch (e) {
      if (String(e?.message || "").match(/refused the key|limit reached|answered HTTP/)) throw e;
      fail(
        "Could not reach " +
          provider.label +
          (e?.name === "AbortError" ? " - it took too long" : " - try again in a moment"),
      );
    } finally {
      clearTimeout(timer);
    }
    const out = m.parseGuidance(reply, topics);
    if (!out.answer) return { ok: true, ...m.answerFromDocs(question), provider: provider.label };
    return {
      ok: true,
      ...out,
      docsOnly: false,
      provider: provider.label,
      model: provider.model,
      trainsOnFree: !!provider.trainsOnFree,
    };
  }

  if (method === "POST" && path === "/api/importers/nuclei") {
    const m = await import("./importers.js");
    const rows = m.parseNucleiJsonl(String(b.text || ""));
    return { ok: true, count: rows.length, rows };
  }
  if (method === "POST" && path === "/api/importers/burp") {
    const m = await import("./importers.js");
    const rows = m.parseBurpXml(String(b.text || ""));
    return { ok: true, count: rows.length, rows };
  }
  if (method === "POST" && path === "/api/importers/dependabot") {
    const m = await import("./importers.js");
    const rows = m.parseDependabotJson(String(b.text || ""));
    return { ok: true, count: rows.length, rows };
  }
  if (method === "POST" && path === "/api/importers/sarif") {
    const m = await import("./importers.js");
    let rows;
    try {
      rows = m.parseSarif(String(b.text || ""));
    } catch (e) {
      fail(e?.message || "Could not read that file");
    }
    return { ok: true, count: rows.length, rows };
  }

  if (path === "/api/me/connections" || path.startsWith("/api/me/connections/")) {
    if (method === "GET") return { connections: [] };
    fail("Backup destinations need a real Mitigo account - guest data stays in this browser only");
  }

  throw new Error("Not found");
}
