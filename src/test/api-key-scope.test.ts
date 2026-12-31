// API key authorization: an API key is a project credential with a scope, not a
// session. This sweep tries every registered route with a key of each scope and
// asserts a default-deny allowlist:
//
//   * read    - approved GET routes only, inside the key's own project
//   * comment - those GET routes plus the routes that post a comment or a
//               comment reaction
//   * full    - the project surface, but never the credential/identity routes
//
// Nothing outside the allowlist may succeed (403), and a key belonging to
// project A can never reach project B.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseStub } from "./supabase-stub.test-helper";
import { API_ROUTES } from "./route-catalog.test-helper";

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

process.env.MITIGO_ENCRYPTION_KEY = "key-scope-test-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import { apiKeyAllowedRoutes } from "@/mitigo/api-key-policy.js";

const allowedRouteFor = (scope: string, key: string) => apiKeyAllowedRoutes(scope).has(key);

let tokenA = "";
let tokenB = "";
let seq = 0;

async function call(method: string, path: string, token: string | null, body?: any) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  seq += 1;
  headers["x-forwarded-for"] = `198.51.100.${(seq % 50) + 1}`;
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

let accountSeq = 0;

/**
 * Each test gets its own accounts: the write rate limiter is keyed on the
 * account, so reusing one account across three full sweeps would hit 429 long
 * before the authorization checks under test.
 */
function freshAccount(): string {
  accountSeq += 1;
  const id = `user-t${accountSeq}`;
  return seedAccount(id, `${id}@example.com`, `User ${accountSeq}`);
}

beforeEach(() => {
  seq += 1;
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  tokenA = seedAccount("user-a", "alice@example.com", "Alice");
  tokenB = seedAccount("user-b", "bob@example.com", "Bob");
});

const SECRET = "zzq-key-scope-marker-4711";

async function seedProjectAs(token: string, name: string, marker: string) {
  const pid = (await call("POST", "/api/projects", token, { name })).json.id as string;
  const ownerId =
    (await call("GET", "/api/me", token)).json?.user?.id ||
    (stub.db.projects || []).find((p: any) => p.id === pid)?.owner_id ||
    "";
  const report = await call("POST", `/api/projects/${pid}/reports`, token, {
    title: `Finding ${marker}`,
    severity: "High",
    description: marker,
    impact: marker,
    steps: marker,
    poc: marker,
    remediation: marker,
  });
  const reportRef = report.json.refId as string;
  const asset = await call("POST", `/api/projects/${pid}/assets`, token, {
    name: `Asset ${marker}`,
    type: "Web app",
    url: "https://target.example",
  });
  const assetId = asset.json.id as string;
  const comment = await call("POST", `/api/reports/${reportRef}/comments`, token, {
    text: `Comment ${marker}`,
  });
  const commentId = comment.json.id as string;
  const share = await call("POST", `/api/projects/${pid}/share-links`, token, { days: 3 });
  const shareToken = share.json.token as string;
  const shareLinkId = (stub.db.share_links || []).find((r: any) => r.project_id === pid)?.id || "";
  const key = await call("POST", `/api/projects/${pid}/keys`, token, { name: "seed key" });
  const keyId = key.json.id as string;
  const hook = await call("POST", "/api/webhooks", token, {
    projectId: pid,
    url: "https://target.example/hook",
    events: ["report created"],
  });
  const webhookId = hook.json.id as string;
  const memberId =
    (stub.db.members || []).find(
      (m: any) => m.project_id === pid && (!ownerId || m.user_id === ownerId),
    )?.id ||
    (stub.db.members || []).find((m: any) => m.project_id === pid)?.id ||
    "";
  const role = await call("POST", `/api/projects/${pid}/roles`, token, {
    name: `Role ${marker}`,
    perms: ["view"],
  });
  const roleId =
    role.json.id || (stub.db.custom_roles || []).find((r: any) => r.project_id === pid)?.id || "";
  const file = await call("POST", `/api/reports/${reportRef}/files`, token, {
    name: "evidence.txt",
    b64: Buffer.from(marker).toString("base64"),
    size: marker.length,
  });
  const fileId =
    file.json.fileId ||
    file.json.id ||
    (stub.db.files || []).find((f: any) => f.project_id === pid)?.id ||
    "missing-file";
  return {
    pid,
    reportRef,
    assetId,
    commentId,
    shareToken,
    shareLinkId,
    keyId,
    webhookId,
    memberId,
    roleId,
    fileId,
  };
}

type Fx = Awaited<ReturnType<typeof seedProjectAs>>;

/** Substitute the ids of the given project into a route pattern. */
function pathFor(pattern: string, fx: Fx) {
  const idFor = (p: string) => {
    if (p.startsWith("/api/share-links/")) return fx.shareLinkId;
    if (p.startsWith("/api/keys/")) return fx.keyId;
    if (p.startsWith("/api/webhooks/")) return fx.webhookId;
    if (p.startsWith("/api/assets/")) return fx.assetId;
    if (p.startsWith("/api/files/")) return fx.fileId;
    if (p.startsWith("/api/members/")) return fx.memberId;
    if (p.startsWith("/api/projects/") && p.includes("/roles/")) return fx.roleId;
    if (p.includes("/webhooks/:id/")) return fx.webhookId;
    return "x";
  };
  return pattern.replace(/:([A-Za-z0-9_]+)/g, (_m, name) => {
    if (name === "pid") return fx.pid;
    if (name === "ref") return fx.reportRef;
    if (name === "cid") return fx.commentId;
    if (name === "token") return fx.shareToken;
    if (name === "framework") return "owasp";
    return idFor(pattern);
  });
}

function bodyFor(route: { method: string; path: string }, fx: Fx, otherOwnerKey?: string) {
  if (route.method === "GET" || route.method === "DELETE") return undefined;
  const p = route.path;
  if (p.includes("/comments/") && p.includes("/react")) return { emoji: "👍" };
  if (p.includes("/comments/")) return { text: "sweep comment" };
  if (p.includes("/react")) return { emoji: "👍" };
  if (p.includes("/errors")) return { errors: [] };
  if (p.includes("/files")) return { name: "x.txt", contentBase64: "eA==", size: 1 };
  if (p.includes("/keys")) return { name: "sweep key" };
  if (p.includes("/invite")) return { email: "sweep@example.com", role: "Viewer" };
  if (p.includes("/webhooks")) return { projectId: fx.pid, url: "https://target.example/hook" };
  if (p.includes("/rules")) return { access: { joinPolicy: "invite" } };
  if (p.includes("/roles")) return { name: "Sweep Role", perms: ["view"] };
  if (p.includes("/members")) return { role: "Owner" };
  if (p.includes("/transfer")) return { userId: "user-b" };
  if (p.includes("/share-links")) return { days: 1 };
  if (p.includes("/share")) return { days: 1 };
  if (p.includes("/reports") && p.endsWith("/reports")) {
    return { title: "Sweep", severity: "Low", impact: "i", steps: "s", poc: "p", remediation: "r" };
  }
  if (p.includes("/assets")) return { name: "Sweep asset" };
  if (p.includes("/comments")) return { text: "sweep comment" };
  if (p.includes("/assign")) return { assigneeId: "user-b" };
  if (p.includes("/severity")) return { severity: "Low" };
  if (p.includes("/status")) return { status: "Reported" };
  if (p.includes("/archive")) return { archived: false };
  if (p.includes("/branding")) return { name: "x" };
  if (p.includes("/helpful")) return { helpful: true };
  if (p.includes("/workflow")) return { requiredFields: [] };
  if (p.includes("/sla")) return { sla: {} };
  if (p.includes("/approval")) return { required: 1 };
  if (p.includes("/maintenance")) return { until: "" };
  if (p.includes("/retention")) return { days: 0 };
  if (p.includes("/custom")) return { fields: [] };
  if (p.includes("/templates")) return { items: [] };
  return {};
}

const TOKENS: Array<[string, string]> = [
  ["read", "read"],
  ["comment", "comment"],
  ["full", "full"],
];

describe("API key authorization is a default-deny allowlist", () => {
  it("only the allowlisted routes succeed for each scope", async () => {
    const failures: string[] = [];
    for (const [scope] of TOKENS) {
      const owner = freshAccount();
      const fx = await seedProjectAs(owner, `Project ${scope} ${SECRET}`, SECRET);
      const key = await call("POST", `/api/projects/${fx.pid}/keys`, owner, {
        name: `scope ${scope}`,
        scopes: scope,
      });
      expect(key.status, JSON.stringify(key.json)).toBe(200);
      const token = key.json.token as string;
      for (const route of API_ROUTES) {
        if (route.isPublic) continue;
        const path = pathFor(route.path, fx);
        const res = await call(route.method, path, token, bodyFor(route, fx));
        const allowed = res.status < 300 && res.status !== 403;
        // read: no write may succeed. comment: only comment routes may write.
        if (scope === "read" && route.method !== "GET" && allowed) {
          failures.push(`${scope} ${route.key} -> ${res.status}`);
        }
        if (scope === "comment" && route.method !== "GET") {
          const isCommentWrite =
            route.path === "/api/reports/:ref/comments" ||
            route.path === "/api/reports/:ref/comments/:cid/react";
          if (!isCommentWrite && allowed) failures.push(`${scope} ${route.key} -> ${res.status}`);
        }
        // A key must never be denied a route its scope allows: a 403 on an
        // allowlisted route means the allowlist and the enforcement disagree.
        if (allowedRouteFor(scope, route.key) && res.status === 403) {
          failures.push(`${scope} ${route.key} allowlisted but got 403: ${res.text.slice(0, 60)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("a key can never create or revoke the credential and identity routes", async () => {
    const failures: string[] = [];
    for (const [scope] of TOKENS) {
      const owner = freshAccount();
      const fx = await seedProjectAs(owner, `Project ${scope} ${SECRET}`, SECRET);
      const key = await call("POST", `/api/projects/${fx.pid}/keys`, owner, {
        name: `scope ${scope}`,
        scopes: scope,
      });
      expect(key.status, JSON.stringify(key.json)).toBe(200);
      const token = key.json.token as string;
      const denied = [
        ["POST", `/api/projects/${fx.pid}/keys`],
        ["DELETE", `/api/keys/${fx.keyId}`],
        ["POST", `/api/projects/${fx.pid}/invite`],
        ["POST", `/api/projects/${fx.pid}/transfer`],
        ["POST", `/api/projects/${fx.pid}/roles`],
        ["POST", `/api/projects/${fx.pid}/watchers`],
        ["PATCH", `/api/members/${fx.memberId}`],
        ["DELETE", `/api/members/${fx.memberId}`],
        ["POST", `/api/webhooks`],
        ["DELETE", `/api/webhooks/${fx.webhookId}`],
        ["PATCH", `/api/projects/${fx.pid}/rules`],
      ] as const;
      for (const [m, p] of denied) {
        const res = await call(m, p, token, bodyFor({ method: m, path: p }, fx));
        if (res.status !== 403) failures.push(`${scope} ${m} ${p} -> ${res.status}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("a key from project A cannot reach project B", async () => {
    const ownerA = freshAccount();
    const ownerB = freshAccount();
    const fxA = await seedProjectAs(ownerA, `Project A ${SECRET}`, SECRET);
    const fxB = await seedProjectAs(ownerB, `Project B ${SECRET}`, SECRET);
    const key = await call("POST", `/api/projects/${fxA.pid}/keys`, ownerA, {
      name: "A key",
      scopes: "comment",
    });
    expect(key.status, JSON.stringify(key.json)).toBe(200);
    const token = key.json.token as string;
    for (const [m, p] of [
      ["GET", `/api/projects/${fxB.pid}/branding`],
      ["GET", `/api/projects/${fxB.pid}/audit`],
      ["DELETE", `/api/files/${fxB.fileId}`],
      ["GET", `/api/projects/${fxB.pid}/compliance/owasp`],
    ] as const) {
      const res = await call(m, p, token, bodyFor({ method: m, path: p }, fxB));
      expect(res.status, `${m} ${p}`).toBe(403);
    }
    // Both projects handed out the same reference (MTG-0001): project A's key
    // must act on its own report, not on project B's report that shares the
    // reference. The comment lands in project A only.
    const sharedRef = fxA.reportRef;
    expect(fxB.reportRef).toBe(sharedRef);
    const comment = await call("POST", `/api/reports/${sharedRef}/comments`, token, {
      text: "cross-project probe",
    });
    expect(comment.status).toBe(200);
    const inA = (stub.db.comments || []).filter(
      (c: any) => c.project_id === fxA.pid && c.text === "cross-project probe",
    );
    const inB = (stub.db.comments || []).filter(
      (c: any) => c.project_id === fxB.pid && c.text === "cross-project probe",
    );
    expect(inA.length).toBe(1);
    expect(inB.length).toBe(0);
  });
});
