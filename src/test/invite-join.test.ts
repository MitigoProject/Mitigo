import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseStub } from "./supabase-stub.test-helper";

const stub = makeSupabaseStub();
const sentMail: Array<{ to: any; subject: any; text: any }> = [];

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
  sendMail: async (m: any) => {
    sentMail.push(m);
    return { ok: true };
  },
}));

import { handleApi } from "@/mitigo/api.server.js";

const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";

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

let tokenA = "";
let tokenB = "";

async function call(
  method: string,
  path: string,
  token: string | null,
  body?: any,
) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  const res = await handleApi(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  const json = await res.json();
  return { status: res.status, json };
}

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  sentMail.length = 0;
  tokenA = seedAccount("user-a", EMAIL_A, "Alice");
  tokenB = seedAccount("user-b", EMAIL_B, "Bob");
});

async function createProject(token: string, name = "Acme") {
  const r = await call("POST", "/api/projects", token, { name });
  expect(r.status).toBe(200);
  return r.json.id as string;
}

describe("two accounts: invite links", () => {
  it("a manager's email invite can be accepted by the matching second account", async () => {
    const pid = await createProject(tokenA);

    // default policy is invite only
    const made = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      email: EMAIL_B.toUpperCase(),
      role: "Developer",
    });
    expect(made.status).toBe(200);
    expect(made.json.token).toBeTruthy();
    expect(made.json.link).toBe(`/invite/${made.json.token}`);
    // mail was attempted, and the token was normalised to lowercase email
    expect(sentMail.length).toBe(1);
    expect(sentMail[0].to).toBe(EMAIL_B);

    // the invited account sees it in its own state
    const stateB1 = await call("GET", "/api/state", tokenB);
    expect(stateB1.json.invites.some((i: any) => i.token === made.json.token && i.forMe)).toBe(true);

    // a third party cannot use it
    const tokenC = seedAccount("user-c", "carol@example.com", "Carol");
    const stolen = await call("POST", "/api/invites/accept", tokenC, { token: made.json.token });
    expect(stolen.status).toBeGreaterThanOrEqual(400);

    // the right account can
    const ok = await call("POST", "/api/invites/accept", tokenB, { token: made.json.token });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ ok: true, projectId: pid });

    // and really is a member with project access
    const stateB2 = await call("GET", "/api/state", tokenB);
    expect(stateB2.json.projects.some((p: any) => p.id === pid)).toBe(true);
    expect(stateB2.json.members.some((m: any) => m.projectId === pid && m.userId === "user-b" && m.status === "active")).toBe(true);

    // replaying the same token fails
    const again = await call("POST", "/api/invites/accept", tokenB, { token: made.json.token });
    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  it("the public invite endpoint describes the link without leaking the token", async () => {
    const pid = await createProject(tokenA);
    const made = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      email: EMAIL_B,
      role: "Developer",
    });

    const pub = await call("GET", `/api/public/invite/${made.json.token}`, null);
    expect(pub.status).toBe(200);
    expect(pub.json.project?.name).toBe("Acme");
    expect(pub.json.role).toBe("Developer");
    expect(pub.json.kind).toBe("invite");
    expect(JSON.stringify(pub.json)).not.toContain(made.json.token);

    const bogus = await call("GET", "/api/public/invite/not-a-real-token", null);
    expect(bogus.status).toBe(404);
  });
});

describe("join policy", () => {
  it("invite only blocks self-join and refuses open join links", async () => {
    const pid = await createProject(tokenA);

    const join = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(join.status).toBe(403);

    const link = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      role: "Developer",
      openLink: true,
    });
    expect(link.status).toBeGreaterThanOrEqual(400);
  });

  it("link policy creates a reusable join link that joins instantly", async () => {
    const pid = await createProject(tokenA);

    const saved = await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { visibility: "private", guestAccess: false, confidentiality: "internal", joinPolicy: "link" },
    });
    expect(saved.status).toBe(200);

    const link = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      role: "Developer",
      openLink: true,
    });
    expect(link.status).toBe(200);
    expect(link.json.link).toBe(`/invite/${link.json.token}`);
    expect(sentMail.length).toBe(0);

    // a stranger opening the link sees it is a join link
    const pub = await call("GET", `/api/public/invite/${link.json.token}`, null);
    expect(pub.json.kind).toBe("link");
    expect(pub.json.email).toBe("");

    // accepting creates a real membership
    const accepted = await call("POST", "/api/invites/accept", tokenB, { token: link.json.token });
    expect(accepted.status).toBe(200);
    const stateB = await call("GET", "/api/state", tokenB);
    expect(stateB.json.projects.some((p: any) => p.id === pid)).toBe(true);

    // and the token is single use
    const tokenC = seedAccount("user-c", "carol@example.com", "Carol");
    const replay = await call("POST", "/api/invites/accept", tokenC, { token: link.json.token });
    expect(replay.status).toBeGreaterThanOrEqual(400);

    // direct /join also works for link policy
    const joined = await call("POST", `/api/projects/${pid}/join`, tokenC, {});
    expect(joined.status).toBe(200);
    expect(joined.json.status).toBe("member");
  });

  it("request policy queues a manager-approvable request and grants nothing until approved", async () => {
    const pid = await createProject(tokenA);

    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { visibility: "private", guestAccess: false, confidentiality: "internal", joinPolicy: "request" },
    });

    const req = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(req.status).toBe(200);
    expect(req.json.status).toBe("requested");

    // no access yet
    const before = await call("GET", "/api/state", tokenB);
    expect(before.json.projects.some((p: any) => p.id === pid)).toBe(false);

    // manager sees the request
    const stateA = await call("GET", "/api/state", tokenA);
    const pending = stateA.json.joinRequests.find((r: any) => r.projectId === pid && r.userId === "user-b");
    expect(pending).toBeTruthy();

    // the requester cannot approve themselves
    const selfApprove = await call("POST", `/api/invites/${pending.id}/approve`, tokenB, {});
    expect(selfApprove.status).toBeGreaterThanOrEqual(400);

    // manager approves
    const approved = await call("POST", `/api/invites/${pending.id}/approve`, tokenA, {});
    expect(approved.status).toBe(200);

    const after = await call("GET", "/api/state", tokenB);
    expect(after.json.projects.some((p: any) => p.id === pid)).toBe(true);
    expect(after.json.members.some((m: any) => m.projectId === pid && m.userId === "user-b" && m.status === "active")).toBe(true);

    // request gone from the manager queue
    const stateA2 = await call("GET", "/api/state", tokenA);
    expect(stateA2.json.joinRequests.some((r: any) => r.id === pending.id)).toBe(false);
  });

  it("request policy lets a manager reject, and the person is not a member", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { visibility: "private", guestAccess: false, confidentiality: "internal", joinPolicy: "request" },
    });
    await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    const stateA = await call("GET", "/api/state", tokenA);
    const pending = stateA.json.joinRequests.find((r: any) => r.userId === "user-b");

    const rejected = await call("POST", `/api/invites/${pending.id}/reject`, tokenA, {});
    expect(rejected.status).toBe(200);

    const stateB = await call("GET", "/api/state", tokenB);
    expect(stateB.json.projects.some((p: any) => p.id === pid)).toBe(false);
  });

  it("turning the join policy to link shuts off existing email-less links when set back to invite", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { visibility: "private", guestAccess: false, confidentiality: "internal", joinPolicy: "link" },
    });
    const link = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      role: "Developer",
      openLink: true,
    });
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { visibility: "private", guestAccess: false, confidentiality: "internal", joinPolicy: "invite" },
    });
    const used = await call("POST", "/api/invites/accept", tokenB, { token: link.json.token });
    expect(used.status).toBeGreaterThanOrEqual(400);
  });

  it("a signed-in non-member can read the project's join policy before joining", async () => {
    const pid = await createProject(tokenA);
    const info = await call("GET", `/api/projects/${pid}/join`, tokenB);
    expect(info.status).toBe(200);
    expect(info.json).toMatchObject({
      ok: true,
      joinPolicy: "invite",
      status: "none",
      project: { id: pid, name: "Acme" },
    });

    // a member sees their own active status instead
    const mine = await call("GET", `/api/projects/${pid}/join`, tokenA);
    expect(mine.json.status).toBe("active");

    // and a stranger cannot read an unknown project
    const missing = await call("GET", "/api/projects/p_nope/join", tokenB);
    expect(missing.status).toBe(404);
  });

  it("the public project list tells signed-in visitors whether they can ask to join", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { visibility: "signed_in", guestAccess: false, confidentiality: "internal", joinPolicy: "request" },
    });

    const anon = await call("GET", "/api/public/projects", null);
    expect(anon.json.projects.map((p: any) => p.id)).not.toContain(pid);

    const signed = await call("GET", "/api/public/projects", tokenB);
    const row = signed.json.projects.find((p: any) => p.id === pid);
    expect(row).toMatchObject({ joinPolicy: "request", canAskToJoin: true });
  });

  it("rules round-trip keeps the selected join policy", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: { joinPolicy: "request" },
    });
    const state = await call("GET", "/api/state", tokenA);
    const rules = state.json.rules[pid];
    expect(rules.access.joinPolicy).toBe("request");
  });
});
