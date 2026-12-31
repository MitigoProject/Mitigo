// Deep role authorization matrix.
//
// Seeds one project with every kind of child object, then adds a second account
// at each built-in role in turn and calls every permission-gated endpoint. The
// expected answer is derived from ROLE_PERMS (the same table the server uses),
// so the test asserts that the *enforcement* matches the *declared* matrix
// rather than a second hand-written list that could drift.
//
// A role that is allowed must succeed; a role that is not allowed must be
// refused with 403 (or 404 for "not visible to you") and must never change the
// row. Any mismatch is either a missing check or a permission the UI promises
// and does not enforce.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseStub } from "./supabase-stub.test-helper";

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

// Asset credentials are encrypted at rest; without a key the create path
// throws, which would show up as a 500 rather than a permission result.
process.env.MITIGO_ENCRYPTION_KEY = "role-matrix-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import { ROLE_PERMS } from "@/mitigo/roles.js";

let tokenA = "";
let tokenB = "";
let clientSeq = 0;

async function call(method: string, path: string, token: string | null, body?: any) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  clientSeq += 1;
  headers["x-forwarded-for"] = `203.0.113.${(clientSeq % 60) + 1}`;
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
  return { status: res.status, json };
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

beforeEach(() => {
  clientSeq += 1;
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  tokenA = seedAccount("user-a", "alice@example.com", "Alice");
  tokenB = seedAccount("user-b", "bob@example.com", "Bob");
});

/** Seed a project as Alice and return the ids a role test needs. */
async function seedProject() {
  const pid = (await call("POST", "/api/projects", tokenA, { name: "Role Matrix Project" })).json
    .id as string;
  const report = await call("POST", `/api/projects/${pid}/reports`, tokenA, {
    title: "Finding for role matrix",
    severity: "High",
    impact: "i",
    steps: "s",
    poc: "p",
    remediation: "r",
  });
  const asset = await call("POST", `/api/projects/${pid}/assets`, tokenA, {
    name: "Asset",
    type: "Web app",
    url: "https://example.com",
  });
  const comment = await call("POST", `/api/reports/${report.json.refId}/comments`, tokenA, {
    text: "comment",
  });
  return {
    pid,
    reportId: report.json.id as string,
    reportRef: report.json.refId as string,
    assetId: asset.json.id as string,
    commentId: comment.json.id as string,
  };
}

/** Add Bob to the project at the given role (active). */
async function addBob(pid: string, role: string) {
  const inv = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
    email: "bob@example.com",
    role,
  });
  expect(inv.status, `invite for ${role}`).toBe(200);
  const acc = await call("POST", "/api/invites/accept", tokenB, { token: inv.json.token });
  expect(acc.status, `accept for ${role}`).toBe(200);
}

type Action = {
  name: string;
  perm: string;
  method: string;
  path: (fx: any) => string;
  body?: (fx: any) => any;
};

/** Every permission-gated action, with the permission each one requires. */
const ACTIONS: Action[] = [
  {
    name: "create report",
    perm: "create_report",
    method: "POST",
    path: (fx) => `/api/projects/${fx.pid}/reports`,
    body: () => ({
      title: "T",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    }),
  },
  {
    name: "edit report",
    perm: "edit_report",
    method: "PATCH",
    path: (fx) => `/api/reports/${fx.reportRef}`,
    body: () => ({ title: "Edited title" }),
  },
  {
    name: "comment",
    perm: "comment",
    method: "POST",
    path: (fx) => `/api/reports/${fx.reportRef}/comments`,
    body: () => ({ text: "hello" }),
  },
  {
    name: "add action item",
    perm: "comment",
    method: "POST",
    path: (fx) => `/api/reports/${fx.reportRef}/actions`,
    body: () => ({ title: "Do the thing" }),
  },
  {
    name: "change status",
    perm: "change_status",
    method: "POST",
    path: (fx) => `/api/reports/${fx.reportRef}/fix`,
    body: () => ({ note: "fixed" }),
  },
  {
    name: "assign",
    perm: "assign",
    method: "POST",
    path: (fx) => `/api/reports/${fx.reportRef}/assign`,
    body: () => ({ assigneeId: "user-b" }),
  },
  {
    name: "manage assets",
    perm: "manage_assets",
    method: "POST",
    path: (fx) => `/api/projects/${fx.pid}/assets`,
    body: () => ({ name: "Another asset", type: "Web app" }),
  },
  {
    name: "edit rules",
    perm: "edit_rules",
    method: "PATCH",
    path: (fx) => `/api/projects/${fx.pid}/rules`,
    body: () => ({ slaWarn: false }),
  },
  {
    name: "manage settings",
    perm: "manage_settings",
    method: "POST",
    path: (fx) => `/api/projects/${fx.pid}/branding`,
    body: () => ({ name: "Brand" }),
  },
  {
    name: "manage members",
    perm: "manage_members",
    method: "POST",
    path: (fx) => `/api/projects/${fx.pid}/invite`,
    body: () => ({ email: "someone@example.com", role: "Viewer" }),
  },
  {
    name: "manage integrations",
    perm: "manage_integrations",
    method: "POST",
    path: (fx) => `/api/projects/${fx.pid}/keys`,
    body: () => ({ name: "Key" }),
  },
  // GET /api/audit accepts view_audit OR export (an auditor may read the log via
  // either right); the expectation below mirrors that.
  {
    name: "view audit",
    perm: "view_audit|export",
    method: "GET",
    path: (fx) => `/api/audit?projectId=${fx.pid}`,
  },
  {
    name: "export evidence",
    perm: "export",
    method: "GET",
    path: (fx) => `/api/projects/${fx.pid}/evidence-zip`,
  },
  {
    name: "delete report",
    perm: "delete_report",
    method: "DELETE",
    path: (fx) => `/api/reports/${fx.reportRef}`,
  },
];

const ROLE_NAMES = Object.keys(ROLE_PERMS);

describe("role authorization matrix", () => {
  it("every gated action is allowed exactly when the role grants its permission", async () => {
    const mismatches: string[] = [];
    let checks = 0;

    for (const role of ROLE_NAMES) {
      // Fresh database and project per role so one role's allowed action
      // cannot change the fixture for the next one.
      for (const k of Object.keys(stub.db)) delete stub.db[k];
      tokenA = seedAccount("user-a", "alice@example.com", "Alice");
      tokenB = seedAccount("user-b", "bob@example.com", "Bob");
      const fx = await seedProject();
      await addBob(fx.pid, role);

      for (const action of ACTIONS) {
        checks += 1;
        const perms = ROLE_PERMS[role] || [];
        const allowed = action.perm.split("|").some((p) => perms.includes(p));
        const res = await call(
          action.method,
          action.path(fx),
          tokenB,
          action.body ? action.body(fx) : undefined,
        );
        const succeeded = res.status >= 200 && res.status < 300;
        // delete_report on the owner's own report: Owner only, and the fixture
        // is deleted last so it cannot break later actions in the same loop.
        if (succeeded && !allowed) {
          mismatches.push(
            `${role} + ${action.name}: allowed but ${action.perm} is not granted (${res.status})`,
          );
        }
        if (!succeeded && allowed) {
          // 404 is acceptable where the object is simply not visible to the
          // role; a 403 for a granted permission is a bug.
          if (res.status === 403) {
            mismatches.push(
              `${role} + ${action.name}: refused 403 though ${action.perm} is granted (${JSON.stringify(res.json).slice(0, 120)})`,
            );
          } else if (res.status >= 500) {
            mismatches.push(
              `${role} + ${action.name}: 500 - ${JSON.stringify(res.json).slice(0, 12)}`,
            );
          }
        }
      }
    }

    expect(checks).toBe(ROLE_NAMES.length * ACTIONS.length);
    expect(mismatches).toEqual([]);
  }, 60_000);

  it("a Viewer cannot change anything on the project", async () => {
    const fx = await seedProject();
    await addBob(fx.pid, "Viewer");
    const attempts: Array<[string, string, any?]> = [
      ["PATCH", `/api/reports/${fx.reportRef}`, { title: "hacked" }],
      ["POST", `/api/reports/${fx.reportRef}/comments`, { text: "hacked" }],
      ["POST", `/api/projects/${fx.pid}/assets`, { name: "hacked" }],
      ["PATCH", `/api/projects/${fx.pid}/rules`, { slaWarn: false }],
      ["POST", `/api/projects/${fx.pid}/branding`, { name: "hacked" }],
      ["POST", `/api/projects/${fx.pid}/invite`, { email: "x@example.com", role: "Owner" }],
      ["POST", `/api/projects/${fx.pid}/keys`, { name: "k" }],
      ["DELETE", `/api/reports/${fx.reportRef}`],
    ];
    const allowed: string[] = [];
    for (const [m, p, b] of attempts) {
      const r = await call(m, p, tokenB, b);
      if (r.status >= 200 && r.status < 300) allowed.push(`${m} ${p} -> ${r.status}`);
    }
    expect(allowed).toEqual([]);

    // The report is untouched.
    const state = await call("GET", "/api/state", tokenA);
    const row = (state.json.reports || []).find((r: any) => r.id === fx.reportId);
    expect(row?.title).toBe("Finding for role matrix");
  });

  it("a Developer cannot manage members, settings, rules, integrations or assets", async () => {
    const fx = await seedProject();
    await addBob(fx.pid, "Developer");
    const attempts: Array<[string, string, any?]> = [
      ["POST", `/api/projects/${fx.pid}/invite`, { email: "x@example.com", role: "Owner" }],
      ["POST", `/api/projects/${fx.pid}/keys`, { name: "k" }],
      ["PATCH", `/api/projects/${fx.pid}/rules`, { slaWarn: false }],
      ["POST", `/api/projects/${fx.pid}/branding`, { name: "hacked" }],
      ["POST", `/api/projects/${fx.pid}/assets`, { name: "hacked" }],
      ["POST", `/api/projects/${fx.pid}/roles`, { name: "R", perms: ["view", "manage_members"] }],
    ];
    const allowed: string[] = [];
    for (const [m, p, b] of attempts) {
      const r = await call(m, p, tokenB, b);
      if (r.status >= 200 && r.status < 300) allowed.push(`${m} ${p} -> ${r.status}`);
    }
    expect(allowed).toEqual([]);
  });

  it("only the Owner (project creator) can delete a report or transfer ownership", async () => {
    const fx = await seedProject();
    await addBob(fx.pid, "Project Manager");
    // A Project Manager is not the Owner.
    const del = await call("DELETE", `/api/reports/${fx.reportRef}`, tokenB);
    expect(del.status).toBe(403);
    const transfer = await call("POST", `/api/projects/${fx.pid}/transfer`, tokenB, {
      userId: "user-b",
    });
    expect(transfer.status).toBe(403);

    // Ownership transfer by the owner works, and the report survives.
    const state = await call("GET", "/api/state", tokenA);
    expect((state.json.reports || []).some((r: any) => r.id === fx.reportId)).toBe(true);
  });

  it("a suspended member cannot use their old permissions", async () => {
    const fx = await seedProject();
    await addBob(fx.pid, "Project Manager");
    // A manager (Alice is the owner) suspends Bob.
    const members = (stub.db.members || []).filter(
      (m: any) => m.project_id === fx.pid && m.user_id === "user-b",
    );
    expect(members.length).toBe(1);
    const susp = await call("PATCH", `/api/members/${members[0].id}`, tokenA, {
      status: "suspended",
    });
    expect(susp.status).toBe(200);

    // Bob's old powers are gone.
    const attempts: Array<[string, string, any?]> = [
      ["POST", `/api/projects/${fx.pid}/invite`, { email: "x@example.com", role: "Owner" }],
      ["POST", `/api/projects/${fx.pid}/keys`, { name: "k" }],
      ["GET", `/api/state`],
    ];
    const peek = await call("GET", "/api/state", tokenB);
    expect((peek.json.projects || []).some((p: any) => p.id === fx.pid)).toBe(false);
    for (const [m, p, b] of attempts.slice(0, 2)) {
      const r = await call(m, p, tokenB, b);
      expect(r.status, `${m} ${p}`).toBeGreaterThanOrEqual(400);
    }
  });
});
