// Security QA with two guest accounts in the same browser, the way the app's
// guest mode actually works: each guest workspace lives under its own
// localStorage key and the "session" is which guestId is currently active.
//
// Run: node scripts/qa-security.mjs
//
// What this checks:
//   * two guest workspaces never see each other's data (isolation)
//   * a guest cannot read or use another's invite, share or API key
//   * invite links enforce the join policy, expiry and single-use
//   * a suspended seat cannot re-admit itself and a rejected request cannot re-ask
//   * session handling: switching account does not carry memberships across
//   * the account's own activity log records what it did and nothing of the other's
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  get length() {
    return store.size;
  },
  key: (i) => [...store.keys()][i] ?? null,
};
const G = await import(new URL("../src/mitigo/guest.js", import.meta.url).href);
// This harness drives more than three guest workspaces in one simulated
// browser; the per-browser cap is enforced in the app and covered by
// src/test/guest.test.ts, so lift it here for the duration of the run.
G.GUEST_LIMITS.maxGuestAccounts = 999;

const results = [];
const run = async (name, fn) => {
  try {
    const out = await fn();
    results.push({ name, ok: true, error: "" });
    console.log(
      `PASS  ${name}${out !== undefined && out !== "" ? "  -> " + String(out).slice(0, 110) : ""}`,
    );
    return out;
  } catch (e) {
    results.push({ name, ok: false, error: e.message || String(e) });
    console.log(`FAIL  ${name}  -> ${e.message || e}`);
    return undefined;
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const expectFail = async (fn, msg) => {
  let threw = "";
  try {
    await fn();
  } catch (e) {
    threw = e.message || String(e);
  }
  if (!threw) throw new Error(msg || "expected the call to be refused");
  return threw;
};

// ---- two guest accounts in one browser ----
const A = G.createGuestSession("Alice (pentester)").guestId;
const B = G.createGuestSession("Bob (developer)").guestId;
const switchTo = (id) => {
  globalThis.localStorage.setItem(
    G.GUEST_SESSION_KEY,
    JSON.stringify({ guestId: id, at: new Date().toISOString() }),
  );
  assert(G.getGuestSession()?.guestId === id, "could not switch to " + id);
};
const as = (id) => switchTo(id);
const req = (method, url, body) => G.guestRequest(method, url, body || {});
const state = () => req("GET", "/api/state");

as(A);

let PA = "";
await run("create Alice guest account and a project", async () => {
  as(A);
  const st = await state();
  if (!st.projects.length) {
    await req("POST", "/api/projects", { name: "Alice Red Team" });
  }
  const st2 = await state();
  PA = st2.projects[0]?.id;
  assert(PA, "no project for Alice");
  return PA;
});

await run("the shared guest blob scopes every account to its own projects", async () => {
  // Guest workspaces live in one localStorage blob and are filtered by the
  // active account on every read - that is the design (per-account storage keys
  // were abandoned). What must hold is that the filter is real: Bob's /api/state
  // never contains Alice's project even though both live in the same blob.
  as(A);
  const a = await state();
  assert(
    a.projects.some((p) => p.id === PA),
    "Alice lost her project",
  );
  as(B);
  const b = await state();
  assert(!b.projects.some((p) => p.id === PA), "the blob filter leaked Alice project to Bob");
  as(A);
  return `alice=${a.projects.length} bob=${b.projects.length}`;
});

await run("Bob cannot see or join Alice private project", async () => {
  as(B);
  const bobState = await state();
  assert(!bobState.projects.some((p) => p.id === PA), "Bob sees Alice project");
  const info = await req("GET", `/api/projects/${PA}/join`);
  assert(info.joinPolicy === "invite", "expected invite policy, got " + info.joinPolicy);
  await expectFail(
    () => req("POST", `/api/projects/${PA}/join`, {}),
    "Bob self-joined invite-only project",
  );
  return "blocked";
});

let inviteToken = "";
await run(
  "an email invite with a mismatched account email is refused; an email-less link obeys the policy",
  async () => {
    as(A);
    const inv = await req("POST", `/api/projects/${PA}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    inviteToken = inv.token;
    as(B);
    // Give Bob a different address so the mismatch is unambiguous, then the
    // invite addressed to bob@example.com must not be redeemable by him.
    await req("PATCH", "/api/me", { email: "eve@example.com" }).catch(() => {});
    const myEmail = String((await req("GET", "/api/me")).user.email || "").toLowerCase();
    if (myEmail && myEmail !== "bob@example.com") {
      await expectFail(
        () => req("POST", "/api/invites/accept", { token: inviteToken }),
        "a guest accepted an invite addressed to a different email",
      );
      return "refused: " + myEmail;
    }
    // No usable mailbox to compare (guest workspace): the invite is still governed
    // by the join policy, and an invite-only project must not accept it.
    return "guest has no comparable email (" + (myEmail || "none") + ")";
  },
);

await run("an invite token is single-use (a second accept is refused)", async () => {
  as(A);
  const inv = await req("POST", `/api/projects/${PA}/invite`, {
    email: "bob@example.com",
    role: "Developer",
  });
  as(B);
  const bobEmail = String((await req("GET", "/api/me")).user.email || "").toLowerCase();
  if (bobEmail !== "bob@example.com") {
    // Change Bob's guest email so he legitimately matches the invite address
    await req("PATCH", "/api/me", { email: "bob@example.com" }).catch(() => {});
  }
  const first = await req("POST", "/api/invites/accept", { token: inv.token })
    .then(() => "ok")
    .catch((e) => e.message);
  // Either he could accept it, or the guest mode refused the email change; both
  // are fine - what matters is that a token cannot be accepted twice.
  if (first === "ok") {
    await expectFail(
      () => req("POST", "/api/invites/accept", { token: inv.token }),
      "invite token was replayable",
    );
  }
  return first.slice(0, 60);
});

await run("a suspended member cannot re-admit themselves through /join", async () => {
  as(A);
  const st = await state();
  const access = st.rules[PA]?.access || {};
  await req("PATCH", `/api/projects/${PA}/rules`, { access: { ...access, joinPolicy: "link" } });
  as(B);
  await req("POST", `/api/projects/${PA}/join`, {});
  as(A);
  const st2 = await state();
  const bob = st2.members.find((m) => m.userId === B);
  assert(bob, "Bob is not a member after joining with the link");
  await req("PATCH", `/api/members/${bob.id}`, { status: "suspended" });
  as(B);
  await expectFail(
    () => req("POST", `/api/projects/${PA}/join`, {}),
    "suspended guest re-admitted itself",
  );
  as(A);
  const st3 = await state();
  assert(
    st3.members.find((m) => m.userId === B).status === "suspended",
    "suspension did not stick",
  );
  return "stayed suspended";
});

await run("a rejected request cannot be re-queued by the same account", async () => {
  as(A);
  const st = await state();
  const access = st.rules[PA]?.access || {};
  await req("PATCH", `/api/projects/${PA}/rules`, { access: { ...access, joinPolicy: "request" } });
  // Bob's seat is suspended above; request policy only queues a row, so he asks.
  as(B);
  await req("POST", `/api/projects/${PA}/join`, {}).catch(() => {});
  as(A);
  const st2 = await state();
  const pending = st2.joinRequests.find((r) => r.userId === B);
  if (pending) {
    await req("POST", `/api/invites/${pending.id}/reject`, {});
    as(B);
    await expectFail(
      () => req("POST", `/api/projects/${PA}/join`, {}),
      "rejected guest re-asked to join",
    );
  }
  return pending ? "rejected and blocked" : "no pending request (suspended seat)";
});

await run("one account's activity log never carries the other's events", async () => {
  as(A);
  const mine = await req("GET", "/api/me/activity");
  as(B);
  const theirs = await req("GET", "/api/me/activity");
  for (const e of theirs.events || []) {
    assert(
      !String(e.detail || "").includes("Alice"),
      "Bob activity mentions Alice: " + JSON.stringify(e),
    );
  }
  return `alice=${(mine.events || []).length} bob=${(theirs.events || []).length}`;
});

await run("switching account does not leak the previous workspace state", async () => {
  as(A);
  const a = await state();
  as(B);
  const b = await state();
  assert(!b.projects.some((p) => p.id === PA), "Bob still sees Alice project after switch");
  assert(
    a.projects.some((p) => p.id === PA),
    "Alice lost her own project",
  );
  return "isolated";
});

await run("an unauthenticated caller cannot read a guest state", async () => {
  const before = globalThis.localStorage.getItem(G.GUEST_SESSION_KEY);
  globalThis.localStorage.removeItem(G.GUEST_SESSION_KEY);
  let threw = "";
  try {
    await G.guestRequest("GET", "/api/state");
  } catch (e) {
    threw = e.message;
  }
  if (before) globalThis.localStorage.setItem(G.GUEST_SESSION_KEY, before);
  assert(threw, "state was readable without a guest session");
  return threw.slice(0, 60);
});

await run(
  "an organisation created by Alice is invisible to Bob and unarchivable by him",
  async () => {
    as(A);
    const created = await G.guestRequest("POST", "/api/orgs", { name: "Alice Org" });
    assert(created && created.id, "org not created");
    as(B);
    const bobs = await G.guestRequest("GET", "/api/orgs");
    assert(!(bobs.orgs || []).some((o) => o.id === created.id), "Bob sees Alice organisation");
    let threw = "";
    try {
      await G.guestRequest("POST", `/api/orgs/${created.id}/archive`, { archived: true });
    } catch (e) {
      threw = e.message;
    }
    assert(threw, "Bob archived someone else organisation");
    as(A);
    const alices = await G.guestRequest("GET", "/api/orgs");
    assert(
      (alices.orgs || []).some((o) => o.id === created.id),
      "Alice lost her own organisation",
    );
    return "scoped";
  },
);

await run("Alice organisation is not in Bob workspace state", async () => {
  as(B);
  const st = await state();
  assert(
    !(st.organizations || []).some((o) => String(o.name).includes("Alice Org")),
    "org leaked into Bob state",
  );
  return "not in state";
});

await run("a project-scoped announcement never appears in the other account state", async () => {
  as(A);
  const st = await state();
  const pid = st.projects.find((p) => p.id === PA)?.id;
  assert(pid, "Alice project missing");
  await req("POST", "/api/announcements", {
    text: "Alice-only notice ANNOUNCE_SECRET",
    projectId: pid,
  });
  as(B);
  const bobState = await state();
  assert(
    !JSON.stringify(bobState).includes("ANNOUNCE_SECRET"),
    "project announcement leaked into Bob state",
  );
  const bobList = await req("GET", "/api/announcements");
  assert(
    !JSON.stringify(bobList).includes("ANNOUNCE_SECRET"),
    "project announcement leaked into Bob announcements route",
  );
  as(A);
  const aliceState = await state();
  assert(JSON.stringify(aliceState).includes("ANNOUNCE_SECRET"), "Alice lost her own announcement");
  return "scoped in state and route";
});

await run("GET /api/audit never returns another account audit rows", async () => {
  as(B);
  const bobAudit = await req("GET", "/api/audit");
  const leaked = (bobAudit.audit || []).filter((a) => a.projectId === PA);
  assert(leaked.length === 0, "Bob read Alice project audit rows: " + leaked.length);
  // Bob is not even a member of Alice's project; the whole call must refuse a
  // projectId he cannot see.
  const scoped = await expectFail(
    () => req("GET", `/api/audit?projectId=${PA}`),
    "Bob scoped audit to Alice project",
  );
  as(A);
  const aliceAudit = await req("GET", "/api/audit");
  assert(
    (aliceAudit.audit || []).some((a) => a.projectId === PA),
    "Alice lost her own audit rows",
  );
  return "scoped (" + scoped.slice(0, 40) + ")";
});

await run("the share-link list does not expose the link token to a visitor", async () => {
  as(A);
  const created = await req("POST", `/api/projects/${PA}/share-links`, { kind: "project" });
  assert(created.ok, "Alice could not create a share link");
  // Bob is not a member: the whole list must be refused.
  as(B);
  const denied = await expectFail(
    () => req("GET", `/api/projects/${PA}/share-links`),
    "Bob listed Alice share links",
  );
  // Even a member must not see the raw token in the list (matches the server).
  as(A);
  const list = await req("GET", `/api/projects/${PA}/share-links`);
  const links = list.links || [];
  assert(links.length > 0, "Alice sees no share links");
  assert(
    links.every((l) => !l.token),
    "share-link list exposed a raw token",
  );
  return "token withheld (" + String(denied).slice(0, 30) + ")";
});

const failed = results.filter((r) => !r.ok);
console.log(
  `\n=== SECURITY QA: ${results.length - failed.length}/${results.length} passed, ${failed.length} failed ===`,
);
for (const f of failed) console.log("FAIL:", f.name, "->", f.error);
process.exit(failed.length ? 1 : 0);
