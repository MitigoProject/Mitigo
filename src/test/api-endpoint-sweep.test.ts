// Exhaustive endpoint sweep: every /api route in the router, called in the ways
// an attacker would call it.
//
// The route list is generated from the router source (src/test/route-catalog.test-helper.ts),
// so a newly added endpoint is swept on the next test run and cannot quietly
// skip the checks below.
//
// For each route the sweep asserts:
//   1. Anonymous: a request with no credentials must not succeed. Public
//      routes may answer 200/400/404 for a bad id; everything else must be
//      401/403 (never 200, never 500).
//   2. Stranger with a valid session: a signed-in account that is not a member
//      of the victim's project must not be able to drive the route. Public
//      routes are exempt; all others must answer 401/403/404 (404 is the
//      correct answer for "does not exist for you"), never 200 and never 500.
//   3. Confidentiality: with a secret marker planted in the victim's rows, no
//      response to the stranger may contain that marker.
//   4. No 500s: an unhandled exception in a handler is a bug in itself (it
//      leaks stack traces in some deployments and hides a validation gap).
//
// Both accounts use the same stub database, so a missing membership check
// shows up as the stranger reading or mutating the victim's data, not as a
// network error.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseStub } from "./supabase-stub.test-helper";
import { API_ROUTES, DUPLICATE_ROUTES, SELF_SERVICE_ROUTES } from "./route-catalog.test-helper";

const SELF_SERVICE = new Set(SELF_SERVICE_ROUTES);
/** Routes that must refuse a caller who is not a member of the victim project. */
const isVictimScoped = (route: { key: string; isPublic: boolean }) =>
  !route.isPublic && !SELF_SERVICE.has(route.key);

const stub = makeSupabaseStub();

vi.mock("@/integrations/supabase/client.server", () => ({
  get supabaseAdmin() {
    return stub.client;
  },
  get supabasePublic() {
    return stub.client;
  },
}));

vi.mock("@/mitigo/mailer.server.js", () => ({
  mailConfigured: () => true,
  sendMail: async () => ({ ok: true }),
}));

import { handleApi } from "@/mitigo/api.server.js";

let tokenA = "";
let tokenB = "";
let clientSeq = 0;

async function call(method: string, path: string, token: string | null, body?: any) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  // Fresh client address per call so the per-IP limiter never interferes.
  clientSeq += 1;
  headers["x-forwarded-for"] = `198.51.100.${(clientSeq % 50) + 1}`;
  const res = await handleApi(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json, text: JSON.stringify(json ?? "") };
}

function seedAccount(id: string, email: string, name: string) {
  stub.db.profiles = stub.db.profiles || [];
  stub.db.profiles.push({
    id,
    email,
    name,
    job_role: "",
    org: "",
    tz: "UTC",
    skills: "",
    theme: "Dark",
    prefs: {},
    onboarded: true,
    created_at: new Date().toISOString(),
  });
  return stub.addUser(id, email, { full_name: name });
}

const SECRET = "zzq-secret-marker-4711";

beforeEach(() => {
  clientSeq += 1;
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  tokenA = seedAccount("user-a", "alice@example.com", "Alice");
  tokenB = seedAccount("user-b", "bob@example.com", "Bob");
});

/** Every id-like object the victim owns, so a sweep can try to reach it. */
type Fixture = {
  pid: string;
  reportId: string;
  reportRef: string;
  assetId: string;
  commentId: string;
  shareLinkId: string;
  shareToken: string;
  inviteId: string;
  inviteToken: string;
  keyId: string;
  webhookId: string;
  memberId: string;
  roleId: string;
  fileId: string;
  connectionId: string;
  orgId: string;
  notifyId: string;
};

async function seedVictim(): Promise<Fixture> {
  const pid = (await call("POST", "/api/projects", tokenA, { name: "Victim Project" })).json
    .id as string;
  const report = await call("POST", `/api/projects/${pid}/reports`, tokenA, {
    title: `Finding ${SECRET}`,
    severity: "High",
    description: SECRET,
    impact: SECRET,
    steps: SECRET,
    poc: SECRET,
    remediation: SECRET,
  });
  const reportId = report.json.id as string;
  const reportRef = report.json.refId as string;

  const asset = await call("POST", `/api/projects/${pid}/assets`, tokenA, {
    name: `Asset ${SECRET}`,
    type: "Web app",
    url: "https://victim.example",
  });
  const assetId = asset.json.id as string;

  const comment = await call("POST", `/api/reports/${reportRef}/comments`, tokenA, {
    text: `Comment ${SECRET}`,
  });
  const commentId = comment.json.id as string;

  const share = await call("POST", `/api/projects/${pid}/share-links`, tokenA, { days: 3 });
  const shareToken = share.json.token as string;
  const shareRow = (stub.db.share_links || []).find((r: any) => r.project_id === pid);
  const shareLinkId = (shareRow?.id as string) || "";

  const invite = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
    email: "victim-invite@example.com",
    role: "Developer",
  });
  const inviteToken = invite.json.token as string;
  const inviteRow = (stub.db.invites || []).find((r: any) => r.token === inviteToken);
  const inviteId = (inviteRow?.id as string) || "";

  const key = await call("POST", `/api/projects/${pid}/keys`, tokenA, { name: "Victim key" });
  const keyId = key.json.id as string;

  const hook = await call("POST", "/api/webhooks", tokenA, {
    projectId: pid,
    url: "https://victim.example/hook",
    events: ["report created"],
  });
  const webhookId = hook.json.id as string;

  const notifyId = (stub.db.notifications || [])[0]?.id || "n_missing";
  const memberRow = (stub.db.members || []).find((m: any) => m.project_id === pid);
  const memberId = (memberRow?.id as string) || "";

  const role = await call("POST", `/api/projects/${pid}/roles`, tokenA, {
    name: "Victim Role",
    perms: ["view"],
  });
  const roleId = (stub.db.custom_roles || [])[0]?.id || "";

  const fileUpload = await call("POST", `/api/reports/${reportRef}/files`, tokenA, {
    name: "evidence.txt",
    contentBase64: Buffer.from(SECRET).toString("base64"),
    size: SECRET.length,
  });
  const fileId = fileUpload.json.fileId || fileUpload.json.id || (stub.db.files || [])[0]?.id || "";

  const conn = await call("POST", "/api/me/connections", tokenA, {
    name: "Victim backup",
    type: "s3",
    endpoint: "https://s3.example",
    bucket: "victim",
    accessKeyId: "AKIATEST",
    secret: SECRET,
  });
  const connectionId = conn.json.id || (stub.db.backup_connections || [])[0]?.id || "";

  const org = await call("POST", "/api/orgs", tokenA, { name: `Org ${SECRET}` });
  const orgId = (org.json.id as string) || "";

  return {
    pid,
    reportId,
    reportRef,
    assetId,
    commentId,
    shareLinkId,
    shareToken,
    inviteId,
    inviteToken,
    keyId,
    webhookId,
    memberId,
    roleId,
    fileId,
    connectionId,
    orgId,
    notifyId,
  };
}

/** Substitute a real victim id for each parameter in a route pattern. */
function concretePath(pattern: string, fx: Fixture): string {
  return pattern.replace(/:([A-Za-z0-9_]+)/g, (_m, name) => {
    const map: Record<string, string> = {
      pid: fx.pid,
      id: pickId(name, pattern, fx),
      ref: fx.reportRef,
      cid: fx.commentId,
      token: fx.shareToken,
      framework: "owasp",
    };
    return encodeURI(map[name] ?? "x");
  });
}

function pickId(_name: string, pattern: string, fx: Fixture): string {
  // The `id` parameter means a different table depending on the path; send the
  // id of the object that path would actually address so the request gets past
  // "not found" and reaches the authorization check.
  if (pattern.startsWith("/api/share-links/")) return fx.shareLinkId;
  if (pattern.startsWith("/api/invites/")) return fx.inviteId;
  if (pattern.startsWith("/api/keys/")) return fx.keyId;
  if (pattern.startsWith("/api/members/")) return fx.memberId;
  if (pattern.startsWith("/api/webhooks/")) return fx.webhookId;
  if (pattern.startsWith("/api/assets/")) return fx.assetId;
  if (pattern.startsWith("/api/files/")) return fx.fileId;
  if (pattern.startsWith("/api/me/connections/")) return fx.connectionId;
  if (pattern.startsWith("/api/orgs/")) return fx.orgId;
  if (pattern.startsWith("/api/notifications/")) return fx.notifyId;
  if (pattern.startsWith("/api/connectors/cve/")) return "CVE-2024-3400";
  if (pattern.startsWith("/api/connectors/cve/")) return "CVE-2024-3400";
  if (pattern.startsWith("/api/public/share/")) return fx.shareToken;
  if (pattern.startsWith("/api/public/invite/")) return fx.inviteToken;
  if (pattern.startsWith("/api/public/projects/")) return fx.pid;
  if (pattern.startsWith("/api/projects/")) return fx.roleId;
  if (pattern.includes("/roles/")) return fx.roleId;
  return fx.reportId;
}

const encodeURI = (s: string) => encodeURIComponent(s);

/** A plausible body, so handlers get past shape validation to the auth checks. */
function bodyFor(route: { method: string; path: string }, fx: Fixture): any | undefined {
  if (route.method === "GET" || route.method === "DELETE") return undefined;
  const p = route.path;
  if (p.includes("/comments/")) return { text: "x" };
  if (p.includes("/react")) return { emoji: "👍" };
  if (p.includes("/share")) return { days: 1 };
  if (p.includes("/files")) return { name: "x.txt", contentBase64: "eA==", size: 1 };
  if (p.includes("/roles")) return { name: "Sweep Role", perms: ["view"] };
  if (p.includes("/invite")) return { email: "x@example.com", role: "Viewer" };
  if (p.includes("/keys")) return { name: "Sweep key" };
  if (p.includes("/webhooks")) return { projectId: fx.pid, url: "https://x.example/hook" };
  if (p.includes("/assets")) return { name: "Sweep asset" };
  if (p.includes("/reports") && p.endsWith("/reports")) {
    return { title: "Sweep", severity: "Low", impact: "i", steps: "s", poc: "p", remediation: "r" };
  }
  if (p.includes("/connections"))
    return { name: "Sweep", type: "s3", endpoint: "https://x.example", bucket: "b" };
  if (p.includes("/orgs")) return { name: "Sweep" };
  if (p.includes("/announcements")) return { text: "Sweep" };
  if (p.includes("/transfer")) return { userId: "user-b" };
  if (p.includes("/members")) return { role: "Owner" };
  if (p.includes("/rules")) return { access: { joinPolicy: "link" } };
  if (p.includes("/branding")) return { name: "x" };
  if (p.includes("/digest")) return { to: "x@example.com" };
  if (p.includes("/states") || p.includes("/accept")) return { token: fx.inviteToken };
  if (p.includes("/severity")) return { severity: "Critical" };
  if (p.includes("/assign")) return { assigneeId: "user-b" };
  if (p.includes("/approve")) return { note: "x" };
  if (p.includes("/reject")) return { reason: "x" };
  if (p.includes("/closure")) return { status: "Closed", resolution: "Fixed" };
  if (p.includes("/fix")) return { note: "x" };
  if (p.includes("/restore")) return {};
  if (p.includes("/revalidation")) return { note: "x" };
  if (p.includes("/reval-result")) return { result: "Passed" };
  if (p.includes("/side")) return { side: "Reopened" };
  if (p.includes("/actions")) return { title: "Sweep action" };
  if (p.includes("/watch")) return { watch: true };
  if (p.includes("/me/delete")) return { confirm: "DELETE" };
  if (p.includes("/me")) return { name: "Sweep" };
  if (p.includes("/projects")) return { name: "Sweep project" };
  return {};
}

/**
 * Calls a route as a given caller and reports whether the answer is a
 * "the request succeeded" response.
 */
function isSuccess(status: number) {
  return status >= 200 && status < 300;
}

describe("exhaustive /api endpoint sweep", () => {
  it("has no duplicate route registrations (only the first would ever run)", () => {
    expect(DUPLICATE_ROUTES).toEqual([]);
  });

  it("covers every registered route exactly once", () => {
    const keys = API_ROUTES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBeGreaterThan(100);
  });

  it("anonymous callers never get past the gate on any route, and no route 500s", async () => {
    const fx = await seedVictim();
    const failures: string[] = [];

    for (const route of API_ROUTES) {
      const path = concretePath(route.path, fx);
      const res = await call(route.method, path, null, bodyFor(route, fx));

      // No route may throw an unhandled error: a 500 leaks that the handler
      // crashed (and sometimes a stack) instead of rejecting the input.
      if (res.status >= 500) {
        failures.push(
          `${route.key}: anonymous call returned ${res.status} ${res.text.slice(0, 80)}`,
        );
        continue;
      }
      if (!route.isPublic && isSuccess(res.status)) {
        failures.push(`${route.key}: anonymous call succeeded with ${res.status}`);
      }
      // Confidentiality: an anonymous response must not reveal the victim's
      // marker. A share link is *meant* to reveal the single report it points
      // at, so it is exempt - and it is checked separately that it reveals
      // only that report and not the project-wide index.
      if (res.text.includes(SECRET) && route.key !== "GET /api/public/share/:token") {
        failures.push(`${route.key}: anonymous response leaked the victim marker`);
      }
    }

    expect(failures).toEqual([]);
  });

  it("a signed-in stranger is refused on every victim-scoped route", async () => {
    const fx = await seedVictim();
    const failures: string[] = [];
    let checked = 0;

    for (const route of API_ROUTES) {
      const path = concretePath(route.path, fx);
      const res = await call(route.method, path, tokenB, bodyFor(route, fx));

      // 502 from a connector is an upstream outage (the sandbox has no outbound
      // network for OSV/NVD), not an application error: the route authenticated
      // the caller, then the third-party call failed. Only 500 indicates an
      // unhandled exception in our own code.
      const upstream = route.key.startsWith("GET /api/connectors/") && res.status === 502;
      if (res.status >= 500 && !upstream) {
        failures.push(
          `${route.key}: stranger call returned ${res.status} ${res.text.slice(0, 80)}`,
        );
        continue;
      }
      if (route.isPublic) continue;

      if (isVictimScoped(route)) {
        checked += 1;
        // Not a member: 401 (no session), 403 (forbidden) or 404 (not visible
        // to you) are all correct. A 2xx is a missing authorization check.
        if (isSuccess(res.status)) {
          failures.push(
            `${route.key}: stranger succeeded with ${res.status} ${res.text.slice(0, 100)}`,
          );
        }
        if (res.text.includes(SECRET)) {
          failures.push(`${route.key}: stranger response leaked the victim marker`);
        }
      } else {
        // Self-service routes are allowed to answer the stranger, but must
        // never hand them the victim's data.
        if (res.text.includes(SECRET) && route.key !== "GET /api/public/share/:token") {
          failures.push(`${route.key}: self-service response leaked the victim marker`);
        }
      }
    }

    // The sweep must actually be checking most of the surface, not a handful.
    expect(checked).toBeGreaterThan(60);
    expect(failures).toEqual([]);
  });

  it("after the sweep the stranger has not mutated the victim's project", async () => {
    const fx = await seedVictim();
    await call("GET", "/api/state", tokenB);
    for (const route of API_ROUTES) {
      if (route.method === "GET") continue;
      const path = concretePath(route.path, fx);
      await call(route.method, path, tokenB, bodyFor(route, fx));
    }
    // The victim's project, report and asset are still there and unmodified.
    const state = await call("GET", "/api/state", tokenA);
    const proj = (state.json.projects || []).find((p: any) => p.id === fx.pid);
    expect(proj).toBeTruthy();
    const report = (state.json.reports || []).find((r: any) => r.id === fx.reportId);
    expect(report).toBeTruthy();
    expect(report.title).toContain(SECRET);
    const members = (stub.db.members || []).filter((m: any) => m.project_id === fx.pid);
    expect(members.some((m: any) => m.user_id === "user-b" && m.status === "active")).toBe(false);
  });
});

describe("confidentiality regressions found by the sweep", () => {
  it("a join preview does not disclose an invite-only project's name to a stranger", async () => {
    const fx = await seedVictim();
    // Default policy is invite-only and visibility private: the name is the
    // confidential part, and a stranger must not be able to confirm the id.
    const res = await call("GET", `/api/projects/${fx.pid}/join`, tokenB);
    expect(res.status).toBe(200);
    expect(res.json.hidden).toBe(true);
    expect(res.json.project.name).toBe("");
    expect(res.text).not.toContain(SECRET);
    expect(res.text).not.toContain("Victim Project");

    // The owner still sees it, and so does a member.
    const owner = await call("GET", `/api/projects/${fx.pid}/join`, tokenA);
    expect(owner.json.project.name).toBe("Victim Project");
  });

  it("an announcement posted for one project is not readable by another tenant", async () => {
    await seedVictim();
    // A project announcement containing the marker.
    const a = await call("POST", "/api/announcements", tokenA, {
      text: `Notice ${SECRET}`,
      projectId: "pid-not-yet-seeded",
    });
    // The post above targets a project Alice just created; use a real one.
    const state = await call("GET", "/api/state", tokenA);
    const pid = state.json.projects[0].id;
    const posted = await call("POST", "/api/announcements", tokenA, {
      text: `Notice ${SECRET}`,
      projectId: pid,
    });
    expect(posted.status).toBe(200);

    // Bob has no membership in Alice's project, so he must not see it.
    const bobs = await call("GET", "/api/announcements", tokenB);
    expect(bobs.status).toBe(200);
    expect(bobs.json.announcements.some((x: any) => String(x.text).includes(SECRET))).toBe(false);

    // Alice does see her own announcement.
    const alices = await call("GET", "/api/announcements", tokenA);
    expect(alices.json.announcements.some((x: any) => String(x.text).includes(SECRET))).toBe(true);

    // The dashboard state endpoint must apply the same scoping: /api/state used
    // to return every announcement row, so the project notice text leaked to a
    // second tenant through the state payload even though /api/announcements
    // had been fixed.
    const bobState = await call("GET", "/api/state", tokenB);
    expect(JSON.stringify(bobState.json)).not.toContain(SECRET);
    const aliceState = await call("GET", "/api/state", tokenA);
    expect(JSON.stringify(aliceState.json)).toContain(SECRET);
    void a;
  });

  it("a report share link needs a report that belongs to the project", async () => {
    const fx = await seedVictim();
    // No report id: must not silently become a project-wide link.
    const missing = await call("POST", `/api/projects/${fx.pid}/share-links`, tokenA, {
      kind: "report",
      days: 1,
    });
    expect(missing.status).toBe(400);

    // A report id from another project must not be accepted either. Give Bob's
    // project its own reference prefix so the id cannot collide with Alice's
    // (both default to MTG, which would make this assertion pass for the wrong
    // reason - the lookup is scoped by project_id, so a colliding ref would be
    // Alice's own report and legitimately succeed).
    const otherPid = (await call("POST", "/api/projects", tokenB, { name: "Bob project" })).json.id;
    await call("PATCH", `/api/projects/${otherPid}`, tokenB, { prefix: "ZZZ" });
    const otherRef = (
      await call("POST", `/api/projects/${otherPid}/reports`, tokenB, {
        title: "Bob finding",
        severity: "Low",
        impact: "i",
        steps: "s",
        poc: "p",
        remediation: "r",
      })
    ).json.refId;
    const wrong = await call("POST", `/api/projects/${fx.pid}/share-links`, tokenA, {
      kind: "report",
      refId: otherRef,
      days: 1,
    });
    expect(wrong.status).toBe(404);

    // A real report in the project works.
    const good = await call("POST", `/api/projects/${fx.pid}/share-links`, tokenA, {
      kind: "report",
      refId: fx.reportRef,
      days: 1,
    });
    expect(good.status).toBe(200);
    expect(good.json.token).toBeTruthy();
  });

  it("a shared report link reveals only that report, not the project index", async () => {
    const fx = await seedVictim();
    const link = await call("POST", `/api/reports/${fx.reportRef}/share`, tokenA, { days: 1 });
    expect(link.status).toBe(200);
    const pub = await call("GET", `/api/public/share/${link.json.token}`, null);
    expect(pub.status).toBe(200);
    expect(pub.json.kind).toBe("report");
    expect(pub.json.report.title).toContain(SECRET);
    // No project-wide report list in a report-scoped response.
    expect(pub.json.reports).toBeUndefined();
  });

  it("a malformed import file is a 400 with the parser's message, not a 500", async () => {
    const fx = await seedVictim();
    for (const [route, text] of [
      ["/api/importers/nuclei", "not json lines"],
      ["/api/importers/burp", "<not-burp/>"],
      ["/api/importers/dependabot", "{}"],
    ] as const) {
      const res = await call("POST", route, tokenA, { text, projectId: fx.pid });
      expect(res.status, route).toBe(400);
      expect(String(res.json.error || "").length, route).toBeGreaterThan(0);
    }
  });

  it("an importer refuses a project id the caller cannot see", async () => {
    const fx = await seedVictim();
    const res = await call("POST", "/api/importers/nuclei", tokenB, {
      text: "",
      projectId: fx.pid,
    });
    expect(res.status).toBe(403);
  });
});
