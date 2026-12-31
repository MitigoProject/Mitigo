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

// Each test gets its own client address: the server rate-limits per-IP
// (10 invite accepts/min), and without this every test in the file shares one
// bucket, so the later ones would 429 on each other's traffic.
let clientSeq = 0;
async function call(method: string, path: string, token: string | null, body?: any) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  headers["x-forwarded-for"] = `198.51.100.${(clientSeq % 60) + 1}`;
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
  // Fresh client address per test file entry so the per-IP limits never carry
  // state across tests in this file.
  clientSeq += 1;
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
    expect(stateB1.json.invites.some((i: any) => i.token === made.json.token && i.forMe)).toBe(
      true,
    );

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
    expect(
      stateB2.json.members.some(
        (m: any) => m.projectId === pid && m.userId === "user-b" && m.status === "active",
      ),
    ).toBe(true);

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

  it("a database outage is reported as 503, not as an invalid link", async () => {
    const client = stub.client as any;
    const from = client.from;
    client.from = () => {
      throw new Error("connection refused");
    };
    try {
      const r = await call("GET", "/api/public/invite/whatever", null);
      expect(r.status).toBe(503);
      expect(r.json.error).toMatch(/unavailable/i);
    } finally {
      client.from = from;
    }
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
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "link",
      },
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
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "request",
      },
    });

    const req = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(req.status).toBe(200);
    expect(req.json.status).toBe("requested");

    // no access yet
    const before = await call("GET", "/api/state", tokenB);
    expect(before.json.projects.some((p: any) => p.id === pid)).toBe(false);

    // manager sees the request
    const stateA = await call("GET", "/api/state", tokenA);
    const pending = stateA.json.joinRequests.find(
      (r: any) => r.projectId === pid && r.userId === "user-b",
    );
    expect(pending).toBeTruthy();

    // the requester cannot approve themselves
    const selfApprove = await call("POST", `/api/invites/${pending.id}/approve`, tokenB, {});
    expect(selfApprove.status).toBeGreaterThanOrEqual(400);

    // manager approves
    const approved = await call("POST", `/api/invites/${pending.id}/approve`, tokenA, {});
    expect(approved.status).toBe(200);

    const after = await call("GET", "/api/state", tokenB);
    expect(after.json.projects.some((p: any) => p.id === pid)).toBe(true);
    expect(
      after.json.members.some(
        (m: any) => m.projectId === pid && m.userId === "user-b" && m.status === "active",
      ),
    ).toBe(true);

    // request gone from the manager queue
    const stateA2 = await call("GET", "/api/state", tokenA);
    expect(stateA2.json.joinRequests.some((r: any) => r.id === pending.id)).toBe(false);
  });

  it("request policy lets a manager reject, and the person is not a member", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "request",
      },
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
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "link",
      },
    });
    const link = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      role: "Developer",
      openLink: true,
    });
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "invite",
      },
    });
    const used = await call("POST", "/api/invites/accept", tokenB, { token: link.json.token });
    expect(used.status).toBeGreaterThanOrEqual(400);
  });

  it("a signed-in non-member can read the join policy, but not an invite-only project's name", async () => {
    const pid = await createProject(tokenA);
    const info = await call("GET", `/api/projects/${pid}/join`, tokenB);
    expect(info.status).toBe(200);
    // The policy itself is safe to show - the join page needs it to say
    // "invite only". What it must not do is confirm the project's identity:
    // an invite-only, private project's name and description are the
    // confidential part, and any signed-in account used to be able to read
    // them by guessing a project id.
    expect(info.json).toMatchObject({
      ok: true,
      joinPolicy: "invite",
      status: "none",
      hidden: true,
      project: { id: pid, name: "" },
    });

    // a member sees their own active status and the real name instead
    const mine = await call("GET", `/api/projects/${pid}/join`, tokenA);
    expect(mine.json.status).toBe("active");
    expect(mine.json.project.name).toBe("Acme");

    // a project that is open to requests does show its name - the visitor has
    // to know what they are asking to join
    const open = await createProject(tokenA, "Open Project");
    await call("PATCH", `/api/projects/${open}/rules`, tokenA, {
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "request",
      },
    });
    const preview = await call("GET", `/api/projects/${open}/join`, tokenB);
    expect(preview.json.project.name).toBe("Open Project");
    expect(preview.json.hidden).toBeUndefined();

    // and a stranger cannot read an unknown project
    const missing = await call("GET", "/api/projects/p_nope/join", tokenB);
    expect(missing.status).toBe(404);
  });

  it("the public project list tells signed-in visitors whether they can ask to join", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: {
        visibility: "signed_in",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "request",
      },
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

describe("project ownership and the two-account collaboration flow", () => {
  async function addBobAs(token: string, pid: string, role: string) {
    const inv = await call("POST", `/api/projects/${pid}/invite`, token, { email: EMAIL_B, role });
    expect(inv.status).toBe(200);
    const ok = await call("POST", "/api/invites/accept", tokenB, { token: inv.json.token });
    expect(ok.status).toBe(200);
  }

  it("the creator keeps the Owner powers even though their seat is Project Manager", async () => {
    const pid = await createProject(tokenA);
    const state = await call("GET", "/api/state", tokenA);
    const mine = state.json.members.find((m: any) => m.projectId === pid && m.userId === "user-a");
    expect(mine.role).toBe("Project Manager");

    // Transfer ownership is reachable for the creator.
    await addBobAs(tokenA, pid, "Developer");
    const moved = await call("POST", `/api/projects/${pid}/transfer`, tokenA, { userId: "user-b" });
    expect(moved.status).toBe(200);

    const after = await call("GET", "/api/state", tokenA);
    const bob = after.json.members.find((m: any) => m.projectId === pid && m.userId === "user-b");
    const alice = after.json.members.find((m: any) => m.projectId === pid && m.userId === "user-a");
    expect(bob.role).toBe("Owner");
    expect(alice.role).toBe("Project Manager");

    // Now that Bob holds the Owner role, ownership is Bob's and Alice cannot transfer it again.
    const again = await call("POST", `/api/projects/${pid}/transfer`, tokenA, { userId: "user-a" });
    expect(again.status).toBe(403);
  });

  it("the creator can invite someone as Owner, a plain Project Manager cannot", async () => {
    const pid = await createProject(tokenA);
    const byCreator = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      email: EMAIL_B,
      role: "Owner",
    });
    expect(byCreator.status).toBe(200);

    await addBobAs(tokenA, pid, "Project Manager");
    const byManager = await call("POST", `/api/projects/${pid}/invite`, tokenB, {
      email: "carol@example.com",
      role: "Owner",
    });
    expect(byManager.status).toBe(403);
  });

  it("the creator can delete a finding, another Project Manager cannot", async () => {
    const pid = await createProject(tokenA);
    const made = await call("POST", `/api/projects/${pid}/reports`, tokenA, {
      title: "SQL injection",
      severity: "High",
      impact: "Data leak",
      steps: "1. Send a quote",
      poc: "GET /x?q=1'",
      remediation: "Parameterize",
    });
    expect(made.status).toBe(200);
    const rid = made.json.id;

    await addBobAs(tokenA, pid, "Project Manager");
    const byManager = await call("DELETE", `/api/reports/${rid}`, tokenB);
    expect(byManager.status).toBe(403);

    const byCreator = await call("DELETE", `/api/reports/${rid}`, tokenA);
    expect(byCreator.status).toBe(200);
    const state = await call("GET", "/api/state", tokenA);
    expect(state.json.reports.find((r: any) => r.id === rid).deletedAt).toBeTruthy();
  });

  it("the last owner of record cannot be suspended, demoted or removed", async () => {
    const pid = await createProject(tokenA);
    const state = await call("GET", "/api/state", tokenA);
    const mine = state.json.members.find((m: any) => m.projectId === pid && m.userId === "user-a");

    const suspend = await call("PATCH", `/api/members/${mine.id}`, tokenA, { status: "suspended" });
    expect(suspend.status).toBe(400);
    const demote = await call("PATCH", `/api/members/${mine.id}`, tokenA, { role: "Developer" });
    expect(demote.status).toBe(400);
    const remove = await call("DELETE", `/api/members/${mine.id}`, tokenA);
    expect(remove.status).toBe(400);
  });

  it("a threaded reply notifies the parent author", async () => {
    const pid = await createProject(tokenA);
    const made = await call("POST", `/api/projects/${pid}/reports`, tokenA, {
      title: "XSS",
      severity: "Medium",
      impact: "Session theft",
      steps: "1. Inject",
      poc: "<script>",
      remediation: "Escape output",
    });
    const rid = made.json.id;
    await addBobAs(tokenA, pid, "Developer");

    await call("POST", `/api/reports/${rid}/comments`, tokenB, { text: "Parent comment from Bob" });
    const stateA = await call("GET", "/api/state", tokenA);
    const parent = stateA.json.reports
      .find((r: any) => r.id === rid)
      .comments.find((c: any) => c.who === "user-b");
    expect(parent).toBeTruthy();

    // Alice replies to Bob's comment; Bob hears about it.
    await call("POST", `/api/reports/${rid}/comments`, tokenA, {
      text: "Reply from Alice",
      parentId: parent.id,
    });
    const stateB = await call("GET", "/api/state", tokenB);
    const notes = stateB.json.notifications.map((n: any) => n.text);
    expect(notes.some((t: string) => /replied to your comment/i.test(t))).toBe(true);
  });
});

describe("join endpoint enforces manager decisions", () => {
  it("a suspended member cannot re-admit themselves through the join link route", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "link",
      },
    });
    const joined = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(joined.json.status).toBe("member");

    // A manager suspends the seat
    const stateA = await call("GET", "/api/state", tokenA);
    const bob = stateA.json.members.find((m: any) => m.userId === "user-b");
    const suspended = await call("PATCH", `/api/members/${bob.id}`, tokenA, {
      status: "suspended",
    });
    expect(suspended.status).toBe(200);

    // Bob must not be able to undo it himself, join policy or not
    const again = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(again.status).toBe(403);
    expect(again.json.error).toMatch(/suspended/i);

    // ...and the seat stays suspended
    const stateA2 = await call("GET", "/api/state", tokenA);
    expect(stateA2.json.members.find((m: any) => m.userId === "user-b").status).toBe("suspended");
  });

  it("a rejected join request cannot be re-queued by the same account", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "request",
      },
    });
    await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    const stateA = await call("GET", "/api/state", tokenA);
    const pending = stateA.json.joinRequests.find((r: any) => r.userId === "user-b");
    await call("POST", `/api/invites/${pending.id}/reject`, tokenA, {});

    const retry = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(retry.status).toBe(403);
    const stateA2 = await call("GET", "/api/state", tokenA);
    expect(stateA2.json.joinRequests.some((r: any) => r.userId === "user-b")).toBe(false);
  });

  it("a suspended Owner seat does not become an escalation path", async () => {
    const pid = await createProject(tokenA);
    await call("PATCH", `/api/projects/${pid}/rules`, tokenA, {
      access: {
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "link",
      },
    });
    // A second Owner joins through the link, then is suspended by the first.
    const invite = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      role: "Owner",
      openLink: true,
    });
    expect(invite.status).toBe(200);
    await call("POST", "/api/invites/accept", tokenB, { token: invite.json.token });
    const stateA = await call("GET", "/api/state", tokenA);
    const bob = stateA.json.members.find((m: any) => m.userId === "user-b");
    expect(bob.role).toBe("Owner");

    // Owner prevents anyone from suspending an Owner unless they are the creator
    const suspended = await call("PATCH", `/api/members/${bob.id}`, tokenA, {
      status: "suspended",
    });
    expect(suspended.status).toBe(200);

    // Bob cannot rejoin and regain Owner through the join policy
    const again = await call("POST", `/api/projects/${pid}/join`, tokenB, {});
    expect(again.status).toBe(403);
  });

  it("uses up the invite token on acceptance so it cannot be replayed", async () => {
    const pid = await createProject(tokenA);
    const invite = await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      email: EMAIL_B,
      role: "Developer",
    });
    const first = await call("POST", "/api/invites/accept", tokenB, { token: invite.json.token });
    expect(first.status).toBe(200);
    const replay = await call("POST", "/api/invites/accept", tokenB, { token: invite.json.token });
    expect(replay.status).toBe(400);
  });
});

describe("account activity log", () => {
  it("records what the account did and shows it to the account only", async () => {
    const pid = await createProject(tokenA);
    await call("POST", `/api/projects/${pid}/invite`, tokenA, {
      email: EMAIL_B,
      role: "Developer",
    });

    const mine = await call("GET", "/api/me/activity", tokenA);
    expect(mine.status).toBe(200);
    const kinds = mine.json.events.map((e: any) => e.kind);
    expect(kinds).toContain("project-created");
    expect(kinds).toContain("invite-created");

    // Bob's log is his own: nothing of Alice's shows up
    const theirs = await call("GET", "/api/me/activity", tokenB);
    expect(theirs.json.events.some((e: any) => e.kind === "project-created")).toBe(false);
  });

  it("never logs the raw IP address", async () => {
    const account = seedAccount("user-c", "carol@example.com", "Carol");
    await call("GET", "/api/me/login-history", account);
    // Force a fresh sign-in record by making the endpoint see this account.
    const history = await call("GET", "/api/me/login-history", account);
    for (const e of history.json.events || []) {
      expect(JSON.stringify(e)).not.toMatch(/198\.51\.100\./);
    }
  });
});

describe("cross-tenant directory leaks", () => {
  it("GET /api/orgs never lists another account's organisation or project names", async () => {
    // Alice creates an organisation and a project inside it.
    const org = await call("POST", "/api/orgs", tokenA, { name: "Alice Org" });
    expect(org.status).toBe(200);
    const pid = await createProject(tokenA, "Alice Secret Project");
    await call("PATCH", `/api/projects/${pid}`, tokenA, { orgId: org.json.id });

    // Bob is a signed-in stranger with no membership of anything of Alice's.
    const bobs = await call("GET", "/api/orgs", tokenB);
    expect(bobs.status).toBe(200);
    expect(bobs.json.orgs.some((o: any) => o.id === org.json.id)).toBe(false);
    expect(JSON.stringify(bobs.json)).not.toContain("Alice Secret Project");

    // Alice still sees her own.
    const alices = await call("GET", "/api/orgs", tokenA);
    const row = alices.json.orgs.find((o: any) => o.id === org.json.id);
    expect(row).toBeTruthy();
    expect(row.projects.some((p: any) => p.id === pid)).toBe(true);
  });

  it("/api/state does not hand every organisation to a stranger", async () => {
    const org = await call("POST", "/api/orgs", tokenA, { name: "Alice Org State" });
    const bobs = await call("GET", "/api/state", tokenB);
    expect(bobs.json.organizations.some((o: any) => o.id === org.json.id)).toBe(false);
    const alices = await call("GET", "/api/state", tokenA);
    expect(alices.json.organizations.some((o: any) => o.id === org.json.id)).toBe(true);
  });

  it("a webhook's deliveries are only readable through its own project", async () => {
    const pidA = await createProject(tokenA, "Hook A");
    const created = await call("POST", "/api/webhooks", tokenA, {
      projectId: pidA,
      url: "https://example.com/hook",
      events: ["status change"],
    });
    expect(created.status).toBe(200);
    const hookId = created.json.id;

    // Bob's own project, but Alice's webhook id in the path
    const pidB = await createProject(tokenB, "Hook B");
    const cross = await call("GET", `/api/projects/${pidB}/webhooks/${hookId}/deliveries`, tokenB);
    expect(cross.status).toBe(404);
  });
});

describe("branding input validation", () => {
  it("drops a script-carrying colour and a non-http logo URL", async () => {
    const pid = await createProject(tokenA, "Branding Guard");
    const bad = await call("POST", `/api/projects/${pid}/branding`, tokenA, {
      name: "Acme",
      color: 'red" onload="alert(1)',
      footer: "ok",
      logoUrl: "javascript:alert(1)",
    });
    expect(bad.status).toBe(200);
    const read = await call("GET", `/api/projects/${pid}/branding`, tokenA);
    expect(read.json.branding.color).toBe("");
    expect(read.json.branding.logoUrl).toBe("");

    // A data: URL (which can embed an SVG script) is also rejected.
    await call("POST", `/api/projects/${pid}/branding`, tokenA, {
      name: "Acme",
      color: "#ff8800",
      logoUrl: "data:image/svg+xml,<svg onload=alert(1)>",
    });
    const read2 = await call("GET", `/api/projects/${pid}/branding`, tokenA);
    expect(read2.json.branding.logoUrl).toBe("");
    expect(read2.json.branding.color).toBe("#ff8800");

    // A normal https logo survives.
    await call("POST", `/api/projects/${pid}/branding`, tokenA, {
      name: "Acme",
      color: "#123abc",
      logoUrl: "https://acme.example/logo.svg",
    });
    const read3 = await call("GET", `/api/projects/${pid}/branding`, tokenA);
    expect(read3.json.branding.logoUrl).toBe("https://acme.example/logo.svg");
  });
});

describe("share a report that collides on ref prefix", () => {
  it("sharing my own report never mints a link to another project's report", async () => {
    // Both projects default to prefix MTG, so their first report is MTG-0001.
    const pidA = await createProject(tokenA, "Share Collide A");
    const pidB = await createProject(tokenB, "Share Collide B");
    const full = (title: string, description: string) => ({
      title,
      severity: "High",
      description,
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    });
    const ra = await call(
      "POST",
      `/api/projects/${pidA}/reports`,
      tokenA,
      full("Alice finding", "a"),
    );
    const rb = await call(
      "POST",
      `/api/projects/${pidB}/reports`,
      tokenB,
      full("Bob finding", "b"),
    );
    expect(ra.status).toBe(200);
    expect(rb.status).toBe(200);
    expect(ra.json.refId).toBe(rb.json.refId);

    // The vulnerable query ordered by created_at DESC across every project. Pin
    // Bob's row newer so a regression deterministically picks his report rather
    // than tying with Alice's on the same millisecond.
    const bobs = (stub.db.reports || []).find((r: any) => r.id === rb.json.id);
    if (bobs) bobs.created_at = new Date(Date.now() + 60_000).toISOString();

    // Alice shares her own report reference.
    const shared = await call("POST", `/api/reports/${ra.json.refId}/share`, tokenA, { days: 3 });
    expect(shared.status).toBe(200);

    // The resulting public link must show Alice's report, not Bob's.
    const pub = await call("GET", `/api/public/share/${shared.json.token}`, null);
    expect(pub.status).toBe(200);
    expect(pub.json.report.title).toBe("Alice finding");
  });
});

describe("security signals endpoint", () => {
  it("returns the caller's own signals and never another account's rows", async () => {
    // Alice has a login from a brand-new device today.
    const nowMs = Date.now();
    stub.db.login_events = stub.db.login_events || [];
    const alice = stub.db.profiles.find((p: any) => p.email === EMAIL_A);
    const bob = stub.db.profiles.find((p: any) => p.email === EMAIL_B);
    stub.db.login_events.push({
      id: "le_a1",
      user_id: alice.id,
      kind: "sign-in",
      device_name: "Alice MacBook",
      ip_hash: "a1",
      ua: "Alice MacBook",
      at: new Date(nowMs - 30 * 864e5).toISOString(),
    });
    stub.db.login_events.push({
      id: "le_a2",
      user_id: alice.id,
      kind: "sign-in",
      device_name: "Alice Strange Device",
      ip_hash: "a2",
      ua: "Alice Strange Device",
      at: new Date(nowMs - 60_000).toISOString(),
    });
    stub.db.login_events.push({
      id: "le_b1",
      user_id: bob.id,
      kind: "sign-in",
      device_name: "Bob Secret Laptop",
      ip_hash: "b1",
      ua: "Bob Secret Laptop",
      at: new Date(nowMs - 60_000).toISOString(),
    });

    const out = await call("GET", "/api/me/security-signals", tokenA);
    expect(out.status).toBe(200);
    expect(out.json.ok).toBe(true);
    expect(typeof out.json.score).toBe("number");
    // Alice's own new device is surfaced...
    expect(JSON.stringify(out.json)).toContain("Alice Strange Device");
    // ...and nothing from Bob's history leaks into it.
    expect(JSON.stringify(out.json)).not.toContain("Bob Secret Laptop");
  });
});
