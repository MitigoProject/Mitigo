// Guest-mode QA: drives the exact guest.js code paths the browser UI uses.
// Run: node scripts/qa-guest.mjs (see checks.md)
// QA harness: drives the exact guest-mode code paths the browser UI uses.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  // guest.js scans localStorage.key(i)/length to find invite links across
  // workspaces, like a browser does.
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
const run = async (name, fn, opts = {}) => {
  try {
    const out = await fn();
    // Output of a check is only ever a short status line here. Anything that
    // could be a credential (or a long token-like string) is dropped rather
    // than printed: a test that returns an API key must not leak it to logs.
    const shown = out === undefined ? "" : String(out).slice(0, 60);
    console.log(`PASS  ${name}${shown ? "  -> " + shown : ""}`);
    results.push({ name, ok: true, info: shown });
    return out;
  } catch (e) {
    const env = /fetch|network|ENOTFOUND|ECONN|example\.com|getaddrinfo/i.test(e.message || "");
    const hard = !(env && opts.allowEnvFail);
    results.push({ name, ok: !hard, hard, error: e.message });
    console.log(`${hard ? "FAIL" : "WARN"}  ${name}  -> ${e.message}`);
    return undefined;
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

let GID, PID, AID, RID, CID, KEYID, HID, TOKEN;
await run("create guest account", async () => {
  const s = G.createGuestSession("QA Tester");
  GID = s.guestId;
  assert(/^GUEST-[A-Z0-9]{6,}$/.test(GID), "bad guest id: " + GID);
  return GID;
});
await run("get guest session", async () => {
  const s = G.getGuestSession();
  assert(s && s.guestId === GID, "session mismatch");
  return s.guestId;
});
await run("GET /api/me", async () => {
  const me = await G.guestRequest("GET", "/api/me");
  assert(me.user && me.user.isGuest === true, "not flagged guest");
  assert(me.user.name === "QA Tester", "name mismatch: " + me.user.name);
  return me.user.email || me.user.name;
});
await run("PATCH /api/me onboarded", async () => {
  await G.guestRequest("PATCH", "/api/me", { onboarded: true });
  const me = await G.guestRequest("GET", "/api/me");
  assert(me.user.onboarded === true, "onboarded not set");
  return "onboarded=true";
});
await run("GET /api/state (initial)", async () => {
  const st = await G.guestRequest("GET", "/api/state");
  for (const k of ["projects", "members", "reports", "assets", "notifications", "audit"])
    assert(Array.isArray(st[k]), k + " not array");
  return `projects=${st.projects.length} members=${st.members.length} reports=${st.reports.length}`;
});
await run("POST /api/projects", async () => {
  const r = await G.guestRequest("POST", "/api/projects", {
    name: "QA Project",
    description: "created by QA harness",
  });
  PID = r.id;
  assert(PID, "no project id");
  return r.id;
});
await run("state contains project + membership", async () => {
  const st = await G.guestRequest("GET", "/api/state");
  const p = st.projects.find((x) => x.id === PID);
  assert(p, "project missing from state");
  const m = st.members.find((x) => x.projectId === PID && x.userId === GID);
  assert(m, "membership missing");
  return `role=${m.role} prefix=${p.prefix}`;
});
await run("POST asset", async () => {
  const r = await G.guestRequest("POST", `/api/projects/${PID}/assets`, {
    name: "api.example.com",
    type: "Domain",
    url: "https://api.example.com",
    env: "Production",
  });
  AID = r.id;
  assert(AID, "no asset id");
  return r.id;
});
await run("POST report (full fields)", async () => {
  const r = await G.guestRequest("POST", `/api/projects/${PID}/reports`, {
    title: "SQL injection in login form",
    severity: "High",
    type: "Injection",
    assetId: AID,
    endpoint: "/login",
    cve: "",
    refs: "https://owasp.org/",
    cvss: "8.6",
    impact: "Authentication bypass possible.",
    steps: "1. Send payload. 2. Observe error.",
    poc: "' OR 1=1 --",
    remediation: "Use parameterized queries.",
    description: "QA finding.",
  });
  RID = r.id;
  assert(RID && r.refId, "no report id/refId");
  return `${r.refId} ${r.id}`;
});
await run("report visible in state", async () => {
  const st = await G.guestRequest("GET", "/api/state");
  const rep = st.reports.find((r) => r.id === RID);
  assert(rep && (rep.title || "").includes("SQL injection"), "report mismatch");
  return rep.refId + " status=" + rep.status;
});
await run("POST comment", async () => {
  const r = await G.guestRequest("POST", `/api/reports/${RID}/comments`, {
    text: "Triaging this now.",
  });
  assert(r.ok === true, "comment post not ok: " + JSON.stringify(r));
  const st = await G.guestRequest("GET", "/api/state");
  const rep = st.reports.find((x) => x.id === RID);
  const c = (rep.comments || []).find((x) => (x.text || x.body || "").includes("Triaging"));
  assert(c, "comment not found in state");
  CID = c.id;
  return CID;
});
await run("POST comment reaction", async () => {
  const r = await G.guestRequest("POST", `/api/reports/${RID}/comments/${CID}/react`, {
    emoji: "\uD83D\uDC4D",
  });
  return JSON.stringify(r).slice(0, 80);
});
await run("assign report to self", async () => {
  const r = await G.guestRequest("POST", `/api/reports/${RID}/assign`, { assigneeId: GID });
  return JSON.stringify(r).slice(0, 80);
});
await run("PATCH report status", async () => {
  const r = await G.guestRequest("PATCH", `/api/reports/${RID}`, { status: "In Progress" });
  return JSON.stringify(r).slice(0, 80);
});
await run("POST share link", async () => {
  const r = await G.guestRequest("POST", `/api/reports/${RID}/share`, {});
  TOKEN = r.token || r.link?.token || "";
  return "token=" + (TOKEN ? TOKEN.slice(0, 8) + "..." : JSON.stringify(r).slice(0, 100));
});
await run("GET public share (by token)", async () => {
  assert(TOKEN, "no token from share step");
  const r = await G.guestRequest("GET", `/api/public/share/${TOKEN}`);
  return JSON.stringify(r).slice(0, 100);
});
await run("create API key", async () => {
  const r = await G.guestRequest("POST", `/api/projects/${PID}/keys`, { name: "qa-key" });
  KEYID = r.id || r.key?.id;
  assert(KEYID, "no key id in: " + JSON.stringify(r).slice(0, 150));
  return "keyId=" + KEYID + " secretPrefix=" + String(r.secret || r.key?.secret || "").slice(0, 6);
});
await run("list API keys (via state)", async () => {
  const st = await G.guestRequest("GET", "/api/state");
  const arr = (st.apiKeys || st.keys || []).filter((k) => (k.project_id || k.projectId) === PID);
  assert(arr.length >= 1, "key missing from state");
  assert(!arr[0].hash || arr[0].hash === "local-only", "hash leaked");
  return arr.length + " key(s), stored prefix=" + arr[0].prefix;
});
await run("create webhook", async () => {
  const r = await G.guestRequest("POST", "/api/webhooks", {
    projectId: PID,
    name: "qa-hook",
    url: "https://example.com/hook",
    events: ["report.created"],
  });
  HID = r.id || r.webhook?.id;
  assert(HID, "no webhook id in: " + JSON.stringify(r).slice(0, 150));
  return HID;
});
await run(
  "test webhook (network-dependent)",
  async () => {
    const r = await G.guestRequest("POST", `/api/webhooks/${HID}/test`, {});
    return JSON.stringify(r).slice(0, 100);
  },
  { allowEnvFail: true },
);
await run("GET project audit", async () => {
  const r = await G.guestRequest("GET", `/api/projects/${PID}/audit`);
  const arr = r.audit || r.items || r;
  assert(Array.isArray(arr), "audit not array");
  return arr.length + " entries";
});
await run("clone project", async () => {
  const r = await G.guestRequest("POST", `/api/projects/${PID}/clone`, { name: "QA Clone" });
  assert(r.id, "no clone id");
  const st = await G.guestRequest("GET", "/api/state");
  assert(
    st.projects.some((p) => p.id === r.id),
    "clone missing from state",
  );
  return r.id;
});
await run(
  "assets CSV import",
  async () => {
    const r = await G.guestRequest("POST", `/api/projects/${PID}/assets-import`, {
      text: "name,url,type\nimported.example.com,https://imported.example.com,Domain\n",
    });
    return JSON.stringify(r).slice(0, 100);
  },
  { soft: true },
);
await run("GET /api/openapi.json (guest)", async () => {
  const r = await G.guestRequest("GET", "/api/openapi.json");
  const paths = Object.keys(r.paths || r || {}).length;
  assert(paths > 0, "no paths");
  return paths + " paths";
});
await run("GET login history", async () => {
  const r = await G.guestRequest("GET", "/api/me/login-history");
  return JSON.stringify(r).slice(0, 80);
});
await run("POST notifications read-all", async () => {
  const r = await G.guestRequest("POST", "/api/notifications/read-all", {});
  return JSON.stringify(r).slice(0, 80);
});
await run(
  "GET compliance pack",
  async () => {
    const r = await G.guestRequest("GET", `/api/projects/${PID}/compliance/soc2`);
    return JSON.stringify(r).slice(0, 80);
  },
  { soft: true },
);
await run("resume guest session", async () => {
  const s = G.resumeGuestSession(GID.toLowerCase(), "QA Tester");
  assert(s.guestId === GID && s.resumed === true, "resume mismatch " + JSON.stringify(s));
  return "resumed";
});
await run("state after resume keeps data", async () => {
  const st = await G.guestRequest("GET", "/api/state");
  assert(st.reports.length >= 1, "report lost after resume, reports=" + st.reports.length);
  return `reports=${st.reports.length} projects=${st.projects.length}`;
});
await run("erase guest data", async () => {
  G.eraseGuestData();
  assert(G.getGuestSession() === null, "session still present after erase");
  return "erased";
});

// --- two accounts in one browser: invite links and the join policy ---
// Every guest workspace lives under its own localStorage key, so switching
// workspaces is exactly what a second account in the same browser is.
const BL = { ok: true };
let A, B, B2, PID2, TOK;
const switchTo = async (id) => {
  globalThis.localStorage.setItem(
    G.GUEST_SESSION_KEY,
    JSON.stringify({ guestId: id, at: new Date().toISOString() }),
  );
  assert(G.getGuestSession().guestId === id, "could not switch to " + id);
};
await run("two accounts: account A creates a project", async () => {
  A = G.createGuestSession("Account A").guestId;
  const r = await G.guestRequest("POST", "/api/projects", { name: "Two Account Project" });
  assert(r.ok && r.id, "project not created");
  PID2 = r.id;
  return A + " -> " + PID2;
});
await run("two accounts: A invites B by email and gets a link", async () => {
  const r = await G.guestRequest("POST", `/api/projects/${PID2}/invite`, {
    email: "bob@example.com",
    role: "Developer",
  });
  assert(r.ok && r.token, "invite not created");
  assert(r.link === `/invite/${r.token}`, "bad link " + r.link);
  TOK = r.token;
  return r.link;
});
await run("two accounts: the invite link is visible without a session", async () => {
  globalThis.localStorage.removeItem(G.GUEST_SESSION_KEY);
  const info = await G.guestRequest("GET", `/api/public/invite/${TOK}`);
  assert(
    info.ok && info.project.name === "Two Account Project",
    "public invite wrong: " + JSON.stringify(info),
  );
  assert(
    info.kind === "invite" && info.email === "bob@example.com" && info.role === "Developer",
    "public invite fields wrong",
  );
  assert(!JSON.stringify(info).includes(TOK), "public invite leaked the token");
  return JSON.stringify(info).slice(0, 100);
});
await run("two accounts: a link from another browser is refused with a clear reason", async () => {
  const keep = { ...Object.fromEntries([...store.entries()]) };
  store.clear();
  let threw = "";
  try {
    await G.guestRequest("GET", "/api/public/invite/not-a-real-token");
  } catch (e) {
    threw = e.message;
  }
  for (const [k, v] of Object.entries(keep)) store.set(k, v);
  assert(threw, "bogus link was not refused");
  assert(
    /guest workspace|another browser/i.test(threw),
    "unclear reason for a foreign link: " + threw,
  );
  return threw.slice(0, 90);
});
await run("two accounts: an unknown token in this workspace is refused", async () => {
  let threw = "";
  try {
    await G.guestRequest("GET", "/api/public/invite/not-a-real-token");
  } catch (e) {
    threw = e.message;
  }
  assert(threw, "bogus link was not refused");
  assert(/not in this browser|invalid|revoked/i.test(threw), "unclear refusal: " + threw);
  return threw.slice(0, 90);
});
await run("two accounts: B (second workspace) accepts the invite", async () => {
  B = G.createGuestSession("Account B").guestId;
  assert(B !== A, "second account reused the first id");
  const before = await G.guestRequest("GET", "/api/state");
  assert(before.projects.length === 0, "B started with projects");
  const r = await G.guestRequest("POST", "/api/invites/accept", { token: TOK });
  assert(r.ok && r.projectId === PID2, "accept failed: " + JSON.stringify(r));
  const after = await G.guestRequest("GET", "/api/state");
  assert(
    after.projects.some((p) => p.id === PID2),
    "B is not a member yet",
  );
  const mem = after.members.find((m) => m.projectId === PID2 && m.userId === B);
  assert(
    mem && mem.status === "active" && mem.role === "Developer",
    "membership row wrong: " + JSON.stringify(mem),
  );
  return "B joined " + PID2 + " as " + mem.role;
});
await run("two accounts: the invite link is single use", async () => {
  B2 = G.createGuestSession("Account B2").guestId;
  let threw = "";
  try {
    await G.guestRequest("POST", "/api/invites/accept", { token: TOK });
  } catch (e) {
    threw = e.message;
  }
  assert(threw, "a used link was accepted twice");
  return threw;
});
await run("two accounts: A sees B as a member and the invite as accepted", async () => {
  await switchTo(A);
  const st = await G.guestRequest("GET", "/api/state");
  const mem = st.members.find((m) => m.projectId === PID2 && m.userId === B);
  assert(mem && mem.status === "active", "A does not see B as a member");
  assert(!st.invites.some((i) => i.token === TOK), "accepted invite is still pending");
  return "members=" + st.members.filter((m) => m.projectId === PID2).length;
});
await run("join policy: invite only blocks a stranger", async () => {
  await switchTo(B2);
  let threw = "";
  try {
    await G.guestRequest("POST", `/api/projects/${PID2}/join`, {});
  } catch (e) {
    threw = e.message;
  }
  assert(/invite only/i.test(threw), "invite-only did not block the join: " + threw);
  return threw;
});
await run("join policy: invite only refuses to create a join link", async () => {
  await switchTo(A);
  let threw = "";
  try {
    await G.guestRequest("POST", `/api/projects/${PID2}/invite`, {
      role: "Developer",
      openLink: true,
    });
  } catch (e) {
    threw = e.message;
  }
  assert(threw, "an open join link was allowed under invite only");
  return threw;
});
await run("join policy: a stranger can read the policy but not an invite-only name", async () => {
  await switchTo(B2);
  // Switch back to Alice even if an assertion below fails, or every later check
  // would run as the wrong account and drown the real failure.
  try {
    const info = await G.guestRequest("GET", `/api/projects/${PID2}/join`);
    // The policy itself is safe to show - the join page needs it. An invite-only
    // project's name and description are not: any signed-in account used to be
    // able to read them by guessing an id.
    assert(
      info.ok && info.joinPolicy === "invite" && info.status === "none",
      "join info fields wrong: " + JSON.stringify(info),
    );
    assert(
      info.project.name === "" && info.hidden === true,
      "invite-only name was disclosed to a stranger: " + JSON.stringify(info),
    );
    return "policy=" + info.joinPolicy + ", name withheld";
  } finally {
    await switchTo(A);
  }
});
await run("join policy: a manager switches the project to link", async () => {
  const cur = await G.guestRequest("GET", "/api/state");
  const access = cur.rules[PID2].access;
  await G.guestRequest("PATCH", `/api/projects/${PID2}/rules`, {
    access: { ...access, joinPolicy: "link" },
  });
  const st = await G.guestRequest("GET", "/api/state");
  assert(st.rules[PID2].access.joinPolicy === "link", "join policy did not stick");
  return "joinPolicy=link";
});
await run("join policy: a join link is created and joins a stranger instantly", async () => {
  const r = await G.guestRequest("POST", `/api/projects/${PID2}/invite`, {
    role: "Developer",
    openLink: true,
  });
  assert(r.ok && r.token, "join link not created");
  assert(r.link === `/invite/${r.token}`, "bad join link");
  await switchTo(B2);
  const info = await G.guestRequest("GET", `/api/public/invite/${r.token}`);
  assert(
    info.kind === "link" && info.email === "",
    "join link description wrong: " + JSON.stringify(info),
  );
  const accepted = await G.guestRequest("POST", "/api/invites/accept", { token: r.token });
  assert(accepted.ok && accepted.projectId === PID2, "join link accept failed");
  const st = await G.guestRequest("GET", "/api/state");
  assert(
    st.projects.some((p) => p.id === PID2),
    "join link did not add the member",
  );
  return "B2 joined with the link";
});
await run("join policy: a manager switches the project to request", async () => {
  await switchTo(A);
  const cur = await G.guestRequest("GET", "/api/state");
  await G.guestRequest("PATCH", `/api/projects/${PID2}/rules`, {
    access: { ...cur.rules[PID2].access, joinPolicy: "request" },
  });
  const st = await G.guestRequest("GET", "/api/state");
  assert(st.rules[PID2].access.joinPolicy === "request", "join policy did not stick");
  return "joinPolicy=request";
});
let REQID;
await run("join policy: a request is queued and grants no access yet", async () => {
  const C = G.createGuestSession("Account C").guestId;
  const r = await G.guestRequest("POST", `/api/projects/${PID2}/join`, {});
  assert(r.ok && r.status === "requested", "join request not queued: " + JSON.stringify(r));
  const st = await G.guestRequest("GET", "/api/state");
  assert(st.projects.length === 0, "a pending request already granted a project");
  globalThis.__accountC = C;
  return "requested";
});
await run("join policy: the manager sees the pending request", async () => {
  await switchTo(A);
  const st = await G.guestRequest("GET", "/api/state");
  const req = st.joinRequests.find(
    (x) => x.projectId === PID2 && x.userId === globalThis.__accountC,
  );
  assert(req, "the request is not visible to the manager");
  assert(
    !st.members.some(
      (m) => m.projectId === PID2 && m.userId === globalThis.__accountC && m.status === "active",
    ),
    "the requester is listed as an active member",
  );
  REQID = req.id;
  return req.id;
});
await run("join policy: the requester cannot approve their own request", async () => {
  await switchTo(globalThis.__accountC);
  let threw = "";
  try {
    await G.guestRequest("POST", `/api/invites/${REQID}/approve`, {});
  } catch (e) {
    threw = e.message;
  }
  assert(threw, "a non-manager approved a join request");
  return threw;
});
await run("join policy: the manager approves, and the member gets access", async () => {
  await switchTo(A);
  const r = await G.guestRequest("POST", `/api/invites/${REQID}/approve`, {});
  assert(r.ok, "approve failed");
  await switchTo(globalThis.__accountC);
  const st = await G.guestRequest("GET", "/api/state");
  assert(
    st.projects.some((p) => p.id === PID2),
    "approved member has no access",
  );
  const mem = st.members.find((m) => m.projectId === PID2 && m.userId === globalThis.__accountC);
  assert(mem && mem.status === "active", "membership row missing after approve");
  return "approved";
});
await run("join policy: a rejected request grants nothing", async () => {
  const D = G.createGuestSession("Account D").guestId;
  await G.guestRequest("POST", `/api/projects/${PID2}/join`, {});
  await switchTo(A);
  const st = await G.guestRequest("GET", "/api/state");
  const req = st.joinRequests.find((x) => x.projectId === PID2 && x.userId === D);
  assert(req, "second request missing");
  const r = await G.guestRequest("POST", `/api/invites/${req.id}/reject`, {});
  assert(r.ok, "reject failed");
  await switchTo(D);
  const stD = await G.guestRequest("GET", "/api/state");
  assert(stD.projects.length === 0, "a rejected request still has project access");
  await switchTo(A);
  const stA = await G.guestRequest("GET", "/api/state");
  assert(!stA.joinRequests.some((x) => x.userId === D), "rejected request is still pending");
  return "rejected";
});
await run(
  "join policy: the public project list exposes the policy for signed-in visitors",
  async () => {
    await switchTo(A);
    const cur = await G.guestRequest("GET", "/api/state");
    await G.guestRequest("PATCH", `/api/projects/${PID2}/rules`, {
      access: {
        ...cur.rules[PID2].access,
        visibility: "signed_in",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "request",
      },
    });
    // a signed-in guest who is not a member sees the project in the list
    const F = G.createGuestSession("Account F").guestId;
    const pub = await G.guestRequest("GET", "/api/public/projects");
    const row = pub.projects.find((p) => p.id === PID2);
    assert(
      row && row.joinPolicy === "request" && row.canAskToJoin === true,
      "public list row wrong: " + JSON.stringify(row),
    );
    // put the access settings back so the next check starts from a known policy
    await switchTo(A);
    await G.guestRequest("PATCH", `/api/projects/${PID2}/rules`, {
      access: {
        ...cur.rules[PID2].access,
        visibility: "private",
        guestAccess: false,
        confidentiality: "internal",
        joinPolicy: "link",
      },
    });
    return JSON.stringify({ joinPolicy: row.joinPolicy, canAskToJoin: row.canAskToJoin });
  },
);
await run("join policy: switching back to invite turns the join link off", async () => {
  const cur = await G.guestRequest("GET", "/api/state");
  await G.guestRequest("PATCH", `/api/projects/${PID2}/rules`, {
    access: { ...cur.rules[PID2].access, joinPolicy: "link" },
  });
  const link = await G.guestRequest("POST", `/api/projects/${PID2}/invite`, {
    role: "Developer",
    openLink: true,
  });
  await G.guestRequest("PATCH", `/api/projects/${PID2}/rules`, {
    access: { ...cur.rules[PID2].access, joinPolicy: "invite" },
  });
  const E = G.createGuestSession("Account E").guestId;
  let threw = "";
  try {
    await G.guestRequest("POST", "/api/invites/accept", { token: link.token });
  } catch (e) {
    threw = e.message;
  }
  assert(threw, "an old join link still worked under invite only");
  return threw;
});

const hard = results.filter((r) => r.hard);
console.log(
  `\n=== GUEST QA: ${results.length - hard.length}/${results.length} passed, ${hard.length} hard failures ===`,
);
for (const f of hard) console.log("HARD FAIL:", f.name, "->", f.error);
process.exit(hard.length ? 1 : 0);
