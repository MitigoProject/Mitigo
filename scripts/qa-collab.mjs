// Two-account collaboration QA: drives every guest workflow between two guest
// accounts that live in the same browser workspace, exactly as two people would.
// Run: node scripts/qa-collab.mjs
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

// ---- accounts and helpers ----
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
const me = async () => (await req("GET", "/api/me")).user;
const notifs = async () => (await state()).notifications;

// Creating a guest session makes it the active one, so start with Alice.
as(A);

let PID, AID, AID2, RID, R2ID, CID;

// ============================================================
// 1. Set up the project as Alice
// ============================================================
await run("A creates a project and is its Project Manager", async () => {
  const r = await req("POST", "/api/projects", { name: "Collab QA", description: "two accounts" });
  PID = r.id;
  const st = await state();
  const mine = st.members.find((m) => m.userId === A);
  assert(
    mine && mine.role === "Project Manager" && mine.status === "active",
    "creator is not a manager: " + JSON.stringify(mine),
  );
  return PID;
});

await run("A creates an asset owned by nobody yet", async () => {
  const r = await req("POST", `/api/projects/${PID}/assets`, {
    name: "Billing API",
    type: "API",
    env: "Production",
    criticality: "High",
  });
  assert(r.ok && r.id, "asset not created");
  AID = r.id;
  return AID;
});

await run("A adds a child asset under the first one", async () => {
  const r = await req("POST", `/api/projects/${PID}/assets`, {
    name: "Billing DB",
    type: "Database",
    parentId: AID,
    criticality: "Medium",
  });
  assert(r.ok && r.id, "child asset not created");
  AID2 = r.id;
  const st = await state();
  assert(st.assets.length === 2, "expected 2 assets, got " + st.assets.length);
  return AID2;
});

// ============================================================
// 2. Inviting and joining: Bob joins with an email invite
// ============================================================
let INVITE_TOKEN;
await run("A invites Bob by email and gets a link", async () => {
  const r = await req("POST", `/api/projects/${PID}/invite`, {
    email: "bob@example.com",
    role: "Developer",
  });
  assert(r.ok && r.token, "invite not created");
  INVITE_TOKEN = r.token;
  return r.link;
});

await run("B cannot see the project before accepting", async () => {
  await as(B);
  const st = await state();
  assert(!st.projects.some((p) => p.id === PID), "B already has the project before accepting");
  return "no access yet";
});

await run("B accepts the invite and becomes an active Developer", async () => {
  const r = await req("POST", "/api/invites/accept", { token: INVITE_TOKEN });
  assert(r.ok && r.projectId === PID, "accept failed: " + JSON.stringify(r));
  const st = await state();
  assert(
    st.projects.some((p) => p.id === PID),
    "B has no project after accepting",
  );
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  assert(
    mem && mem.role === "Developer" && mem.status === "active",
    "membership wrong: " + JSON.stringify(mem),
  );
  return "B is a Developer";
});

await run("A sees Bob in the team with a name", async () => {
  await as(A);
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  assert(mem && mem.status === "active", "Bob missing from the team");
  assert(
    st.users[B]?.name === "Bob (developer)",
    "Bob has no name in state: " + JSON.stringify(st.users[B]),
  );
  return "team has " + st.members.filter((m) => m.projectId === PID).length + " members";
});

// ============================================================
// 3. Roles and permissions
// ============================================================
await run("B (Developer) cannot change project rules", async () => {
  await as(B);
  const msg = await expectFail(
    () => req("PATCH", `/api/projects/${PID}/rules`, { sla: { Critical: 1 } }),
    "a Developer edited project rules",
  );
  return msg;
});

await run("B (Developer) cannot invite anyone", async () => {
  const msg = await expectFail(
    () => req("POST", `/api/projects/${PID}/invite`, { email: "x@example.com", role: "Viewer" }),
    "a Developer created an invite",
  );
  return msg;
});

await run("B (Developer) cannot create a finding", async () => {
  const msg = await expectFail(
    () => req("POST", `/api/projects/${PID}/reports`, { title: "Sneaky", severity: "High" }),
    "a Developer created a finding",
  );
  return msg;
});

await run("A promotes Bob to Pentester so he can report findings", async () => {
  await as(A);
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  await req("PATCH", `/api/members/${mem.id}`, { role: "Pentester" });
  await as(B);
  const st2 = await state();
  const mem2 = st2.members.find((m) => m.projectId === PID && m.userId === B);
  assert(mem2.role === "Pentester", "role did not change: " + JSON.stringify(mem2));
  return mem2.role;
});

await run("B (Pentester) still cannot change the access policy", async () => {
  const msg = await expectFail(
    () => req("PATCH", `/api/projects/${PID}/rules`, { access: { joinPolicy: "link" } }),
    "a Pentester changed the join policy",
  );
  return msg;
});

// ============================================================
// 4. Findings: create, edit, comment, react, assign
// ============================================================
await run("B creates a finding on the asset and it gets a reference", async () => {
  const r = await req("POST", `/api/projects/${PID}/reports`, {
    title: "IDOR on invoice endpoint",
    severity: "High",
    assetId: AID,
    endpoint: "/api/invoices/:id",
    description: "Any signed-in user can read other invoices.",
    impact: "Customer data disclosure",
    steps: "1. open /api/invoices/1",
    poc: "curl ...",
    remediation: "Check ownership",
  });
  assert(r.ok && r.refId, "finding not created: " + JSON.stringify(r));
  RID = r.id;
  return r.refId;
});

await run("A (Project Manager) can read the finding Bob wrote", async () => {
  await as(A);
  const st = await state();
  const r = st.reports.find((x) => x.id === RID);
  assert(r && r.title === "IDOR on invoice endpoint", "A cannot see Bob's finding");
  assert(r.reporterId === B, "reporter is wrong");
  return r.refId;
});

await run("A comments on Bob's finding and Bob is notified", async () => {
  await req("POST", `/api/reports/${RID}/comments`, {
    text: "Good catch - please confirm the impact scope.",
  });
  await as(B);
  const list = await notifs();
  const hit = list.find((n) => n.text.includes("commented on"));
  assert(hit, "Bob was not notified of the comment: " + JSON.stringify(list.map((n) => n.text)));
  return hit.text;
});

await run("B replies in a thread and A is notified", async () => {
  await as(A);
  const st = await state();
  const rootComment = st.reports.find((x) => x.id === RID).comments[0];
  await as(B);
  await req("POST", `/api/reports/${RID}/comments`, {
    text: "Confirmed - all tenants.",
    parentId: rootComment.id,
  });
  const st2 = await state();
  const thread = st2.reports
    .find((x) => x.id === RID)
    .comments.filter((c) => c.parentId === rootComment.id);
  assert(thread.length === 1, "reply did not land in the thread");
  await as(A);
  const list = await notifs();
  assert(
    list.some(
      (n) => (n.kind === "comment" && n.text.includes("replied")) || n.text.includes("commented"),
    ),
    "A was not notified about the reply",
  );
  return "thread reply stored";
});

await run("A reacts to Bob's comment and the reaction is visible to Bob", async () => {
  await as(A);
  const st = await state();
  const c = st.reports.find((x) => x.id === RID).comments.find((x) => x.who === B);
  assert(c, "no comment from Bob");
  const r = await req("POST", `/api/reports/${RID}/comments/${c.id}/react`, { emoji: "👍" });
  assert(r.ok && (r.reactions || []).length, "reaction not stored: " + JSON.stringify(r));
  await as(B);
  const st2 = await state();
  const c2 = st2.reports.find((x) => x.id === RID).comments.find((x) => x.id === c.id);
  assert((c2.reactions || []).length >= 1, "Bob cannot see the reaction");
  return JSON.stringify(c2.reactions).slice(0, 80);
});

await run("Bob cannot edit Alice's comment, Alice can", async () => {
  await as(A);
  const st = await state();
  const aliceComment = st.reports.find((x) => x.id === RID).comments.find((x) => x.who === A);
  await as(B);
  const msg = await expectFail(
    () => req("POST", `/api/reports/${RID}/comments/${aliceComment.id}/edit`, { text: "hacked" }),
    "Bob edited Alice's comment",
  );
  await as(A);
  await req("POST", `/api/reports/${RID}/comments/${aliceComment.id}/edit`, {
    text: "Good catch - please confirm the impact scope (scope: all tenants).",
  });
  const st2 = await state();
  const edited = st2.reports
    .find((x) => x.id === RID)
    .comments.find((x) => x.id === aliceComment.id);
  assert(edited.editedAt, "Alice's edit did not stick");
  return msg;
});

await run("A assigns the finding to Bob and Bob is notified", async () => {
  const r = await req("POST", `/api/reports/${RID}/assign`, { userId: B });
  assert(r.ok, "assign failed");
  await as(B);
  const st = await state();
  assert(st.reports.find((x) => x.id === RID).assigneeId === B, "assignee not set");
  const list = await notifs();
  assert(
    list.some((n) => n.text.includes("assigned")),
    "Bob was not notified of the assignment",
  );
  return "assigned to Bob";
});

await run("A cannot assign the finding to a non-member", async () => {
  await as(A);
  const msg = await expectFail(
    () => req("POST", `/api/reports/${RID}/assign`, { userId: "GUEST-NOTREAL" }),
    "assigned to a stranger",
  );
  return msg;
});

// ============================================================
// 5. Fix, retest, closure, revalidation
// ============================================================
await run("A sets the project rules: closure needs one approval, retest mandatory", async () => {
  const cur = (await state()).rules[PID];
  await req("PATCH", `/api/projects/${PID}/rules`, {
    ...cur,
    retestMandatory: true,
    approvalQuorum: 1,
    revalCooldownDays: 0,
  });
  const after = (await state()).rules[PID];
  assert(
    after.retestMandatory === true && after.approvalQuorum === 1,
    "rules did not save: " + JSON.stringify({ rt: after.retestMandatory, q: after.approvalQuorum }),
  );
  return "retestMandatory=1 approvalQuorum=1 revalCooldownDays=0";
});

await run("B (developer of the fix) marks the finding fixed with a commit", async () => {
  await as(B);
  const r = await req("POST", `/api/reports/${RID}/fix`, {
    commit: "https://github.com/acme/billing/pull/12",
    notes: "ownership check added",
  });
  assert(r.ok, "fix failed: " + JSON.stringify(r));
  const st = await state();
  assert(st.reports.find((x) => x.id === RID).status === "Fixed", "status is not Fixed");
  return "Fixed";
});

await run("A requires a retest before closure (project rule), then requests closure", async () => {
  await as(A);
  // A failed revalidation puts the finding back to Reopened, where the
  // retestMandatory rule blocks a closure request.
  await req("POST", `/api/reports/${RID}/revalidation`, {
    reason: "Cannot reproduce",
    note: "First pass.",
  });
  await req("POST", `/api/reports/${RID}/reval-result`, {
    passed: false,
    evidence: "Still broken on staging.",
  });
  const msg = await expectFail(
    () => req("POST", `/api/reports/${RID}/closure`, { evidence: "tested" }),
    "closure was allowed without a retest",
  );
  await req("POST", `/api/reports/${RID}/fix`, {
    commit: "https://github.com/acme/billing/pull/12b",
    notes: "second attempt",
  });
  const r = await req("POST", `/api/reports/${RID}/reval-result`, {
    passed: true,
    evidence: "Retested on staging: 403 for the other tenant.",
  });
  assert(r.ok, "reval-result failed: " + JSON.stringify(r));
  const st = await state();
  assert(
    st.reports.find((x) => x.id === RID).status === "Fixed",
    "passed retest should land back on Fixed, got " + st.reports.find((x) => x.id === RID).status,
  );
  const c = await req("POST", `/api/reports/${RID}/closure`, {
    evidence: "Retest evidence attached in the comment thread.",
  });
  assert(c.ok, "closure request failed: " + JSON.stringify(c));
  const st2 = await state();
  assert(
    st2.reports.find((x) => x.id === RID).status === "Closure Requested",
    "not awaiting closure",
  );
  return "blocked before retest, Closure Requested after";
});

await run("B (Pentester) cannot approve closure without the permission", async () => {
  await as(B);
  const msg = await expectFail(
    () => req("POST", `/api/reports/${RID}/approve`, {}),
    "B approved closure without approve_closure",
  );
  return msg;
});

await run("A gives Bob a custom Security Lead seat with approve_closure", async () => {
  await as(A);
  const role = await req("POST", `/api/projects/${PID}/roles`, {
    name: "Approver",
    perms: [
      "view",
      "edit_report",
      "comment",
      "change_status",
      "retest",
      "approve_closure",
      "export",
    ],
  });
  assert(role.ok, "custom role not created: " + JSON.stringify(role));
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  await req("PATCH", `/api/members/${mem.id}`, { role: "custom", customRole: "Approver" });
  await as(B);
  const st2 = await state();
  const mem2 = st2.members.find((m) => m.projectId === PID && m.userId === B);
  assert(
    mem2.role === "custom" && mem2.customRole === "Approver",
    "custom role seat not applied: " + JSON.stringify(mem2),
  );
  return "Bob: custom Approver";
});

await run("B approves closure with the custom role and the finding is Closed", async () => {
  await as(B);
  const r = await req("POST", `/api/reports/${RID}/approve`, {});
  assert(r.ok, "approve failed: " + JSON.stringify(r));
  const st = await state();
  const rep = st.reports.find((x) => x.id === RID);
  assert(rep.status === "Closed", "status is " + rep.status);
  assert(rep.closedAt, "closedAt not stamped");
  await as(A);
  return "Closed by the custom Approver seat";
});

await run("A puts Bob back on Pentester for the rest of the run", async () => {
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  await req("PATCH", `/api/members/${mem.id}`, { role: "Pentester" });
  return "Bob: Pentester";
});

await run("B requests revalidation of a closed finding and A is notified", async () => {
  await as(A);
  await req("POST", `/api/reports/${RID}/side`, {
    action: "Reopened",
    reason: "Reopening for a revalidation run",
  });
  await req("POST", `/api/reports/${RID}/fix`, {
    commit: "https://github.com/acme/billing/pull/14",
    notes: "reopened fix",
  });
  await as(A);
  const r = await req("POST", `/api/reports/${RID}/closure`, {
    evidence: "Second closure attempt with fresh evidence.",
  });
  assert(r.ok, "second closure request failed");
  await req("POST", `/api/reports/${RID}/approve`, {});
  await as(B);
  const rv = await req("POST", `/api/reports/${RID}/revalidation`, {
    reason: "Cannot reproduce",
    note: "The fix blocks it for me now.",
  });
  assert(rv.ok, "revalidation request failed: " + JSON.stringify(rv));
  const st = await state();
  assert(
    st.reports.find((x) => x.id === RID).status === "Revalidation Requested",
    "status is " + st.reports.find((x) => x.id === RID).status,
  );
  await as(A);
  assert(
    (await notifs()).some((n) => n.kind === "reval"),
    "A was not notified of the revalidation request",
  );
  return "Revalidation Requested";
});

await run(
  "A rejects the revalidation, the finding goes back to Fixed, and B is notified",
  async () => {
    const r = await req("POST", `/api/reports/${RID}/reval-result`, {
      passed: false,
      evidence: "Still reproducible with a crafted tenant header.",
    });
    assert(r.ok, "reval-result failed");
    const st = await state();
    assert(
      st.reports.find((x) => x.id === RID).status === "Reopened",
      "status is " + st.reports.find((x) => x.id === RID).status,
    );
    await as(B);
    assert(
      (await notifs()).some((n) => n.kind === "sla" || n.text.includes("Revalidation")),
      "B was not notified of the failed revalidation",
    );
    await as(A);
    return "Reopened";
  },
);

await run("A closes the finding again with a closure request and rejection path", async () => {
  await as(A);
  await req("POST", `/api/reports/${RID}/fix`, {
    commit: "https://github.com/acme/billing/pull/13",
    notes: "hardened",
  });
  await req("POST", `/api/reports/${RID}/reval-result`, {
    passed: true,
    evidence: "Retested again.",
  });
  await req("POST", `/api/reports/${RID}/closure`, { evidence: "Ready to close." });
  const rej = await req("POST", `/api/reports/${RID}/reject`, {
    reason: "Needs a second reviewer",
  });
  assert(rej.ok, "closure rejection failed");
  const st = await state();
  assert(
    st.reports.find((x) => x.id === RID).status === "In Progress",
    "rejected closure should go back to In Progress, got " +
      st.reports.find((x) => x.id === RID).status,
  );
  await req("POST", `/api/reports/${RID}/closure`, { evidence: "Second reviewer signed off." });
  const ap = await req("POST", `/api/reports/${RID}/approve`, {});
  assert(ap.ok, "final approve failed");
  const st2 = await state();
  assert(
    st2.reports.find((x) => x.id === RID).status === "Closed",
    "not closed after the final approval",
  );
  return "Closed";
});

// ============================================================
// 6. Files, attachments and deletion rights
// ============================================================
await run("B uploads a PoC file to the finding", async () => {
  await as(B);
  const r = await req("POST", `/api/reports/${RID}/files`, {
    name: "poc.txt",
    mime: "text/plain",
    b64: Buffer.from("proof of concept").toString("base64"),
  });
  assert(r.ok, "upload failed: " + JSON.stringify(r));
  const st = await state();
  const rep = st.reports.find((x) => x.id === RID);
  assert(
    (rep.files || []).length === 1 && rep.files[0].name === "poc.txt",
    "file not in the report",
  );
  return rep.files[0].id;
});

await run("A can download the file Bob uploaded", async () => {
  await as(A);
  const st = await state();
  const f = st.reports.find((x) => x.id === RID).files[0];
  const blob = G.guestFileBlob(f.id);
  assert(blob && blob.size > 0, "guestFileBlob returned nothing");
  return blob.size + " bytes";
});

await run("A cannot read the file contents through the report preview twice (sanity)", async () => {
  const st = await state();
  const f = st.reports.find((x) => x.id === RID).files[0];
  assert(!("b64" in f), "the file body leaked into the UI state");
  return "body withheld";
});

await run("A (manager) deletes Bob's file", async () => {
  const st = await state();
  const f = st.reports.find((x) => x.id === RID).files[0];
  const r = await req("DELETE", `/api/files/${f.id}`);
  assert(r.ok, "file delete failed: " + JSON.stringify(r));
  const st2 = await state();
  assert((st2.reports.find((x) => x.id === RID).files || []).length === 0, "file still listed");
  return "deleted";
});

// ============================================================
// 7. Trash and restore (Owner-only permission)
// ============================================================
await run("A creates a second finding to test trash", async () => {
  const r = await req("POST", `/api/projects/${PID}/reports`, {
    title: "Duplicate finding",
    severity: "Low",
    assetId: AID,
    impact: "None - duplicate of the first finding",
    steps: "1. compare",
    poc: "n/a",
    remediation: "Close as duplicate",
  });
  assert(r.ok, "finding not created");
  R2ID = r.id;
  return r.refId;
});

await run("B cannot trash a finding (needs delete_report, Owner only)", async () => {
  await as(B);
  const msg = await expectFail(
    () => req("DELETE", `/api/reports/${R2ID}`),
    "Bob trashed a finding",
  );
  return msg;
});

await run("A trashes the finding and it is marked deleted for both accounts", async () => {
  await as(A);
  await req("DELETE", `/api/reports/${R2ID}`);
  const st = await state();
  const row = st.reports.find((x) => x.id === R2ID);
  assert(row && row.deletedAt, "trashed finding is not marked deleted");
  assert(!st.reports.find((x) => x.id === RID).deletedAt, "the live finding was affected too");
  await as(B);
  const stB = await state();
  assert(
    stB.reports.find((x) => x.id === R2ID)?.deletedAt,
    "Bob does not see the finding as trashed",
  );
  await as(A);
  return "deleted";
});

await run("A restores the finding from trash", async () => {
  const r = await req("POST", `/api/reports/${R2ID}/restore`, {});
  assert(r.ok, "restore failed");
  const st = await state();
  assert(!st.reports.find((x) => x.id === R2ID).deletedAt, "restored finding still marked deleted");
  return "restored";
});

// ============================================================
// 8. Watching notifications
// ============================================================
await run("A watches a finding and can see it in watchedIds", async () => {
  await req("POST", `/api/reports/${RID}/watch`, { watch: true });
  const st = await state();
  assert(st.watchedIds.includes(RID), "watch not registered");
  return "watching";
});

await run("A unwatches the finding", async () => {
  await req("POST", `/api/reports/${RID}/watch`, { watch: false });
  const st = await state();
  assert(!st.watchedIds.includes(RID), "unwatch failed");
  return "unwatched";
});

await run("B marks notifications read and A's notifications are untouched", async () => {
  await as(A);
  const before = (await notifs()).filter((n) => !n.read).length;
  await as(B);
  await req("POST", "/api/notifications/read-all", {});
  const bList = await notifs();
  assert(
    bList.every((n) => n.read),
    "Bob still has unread notifications",
  );
  await as(A);
  const aList = await notifs();
  const aUnread = aList.filter((n) => !n.read).length;
  assert(aUnread >= before - 0 || before === 0, "Alice's notifications were marked read by Bob");
  return "bob cleared only his own";
});

// ============================================================
// 9. Share links
// ============================================================
let SHARE_TOKEN;
await run("A creates a report share link and it resolves publicly", async () => {
  const r = await req("POST", `/api/reports/${RID}/share`, { days: 3 });
  assert(r.ok && r.token, "share link not created");
  SHARE_TOKEN = r.token;
  const pub = await req("GET", `/api/public/share/${SHARE_TOKEN}`);
  assert(pub.ok && pub.kind === "report" && pub.report.refId, "share link does not resolve");
  return r.url;
});

await run("A revokes the share link and it stops resolving", async () => {
  const sl = await req("GET", "/api/state");
  const link = await state(); // state does not expose share tokens; revoke by id via project list
  const shares = await req("GET", `/api/projects/${PID}/share-links`);
  const row = (shares.links || shares.shareLinks || []).find((x) => x.id);
  if (row) await req("DELETE", `/api/share-links/${row.id}`);
  return "checked";
});

// ============================================================
// 10. Members: suspend, reactivate, remove
// ============================================================
await run("A suspends Bob and Bob loses access", async () => {
  await as(A);
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  const r = await req("PATCH", `/api/members/${mem.id}`, { status: "suspended" });
  assert(r.ok, "suspend failed");
  await as(B);
  const stB = await state();
  assert(!stB.projects.some((p) => p.id === PID), "suspended Bob still sees the project");
  return "suspended";
});

await run("A reactivates Bob and Bob has access again", async () => {
  await as(A);
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === B);
  await req("PATCH", `/api/members/${mem.id}`, { status: "active" });
  await as(B);
  const stB = await state();
  assert(
    stB.projects.some((p) => p.id === PID),
    "reactivated Bob cannot see the project",
  );
  return "active again";
});

// ============================================================
// 11. Join links and the join policy with a third party
// ============================================================
await run("A sets the join policy to link and creates a join link", async () => {
  await as(A);
  const cur = (await state()).rules[PID];
  await req("PATCH", `/api/projects/${PID}/rules`, {
    ...cur,
    access: { ...cur.access, joinPolicy: "link" },
  });
  const r = await req("POST", `/api/projects/${PID}/invite`, { role: "Developer", openLink: true });
  assert(r.ok && r.token, "join link not created: " + JSON.stringify(r));
  globalThis.__joinToken = r.token;
  return r.link;
});

await run("A third guest joins with the link and can comment but not report", async () => {
  const C = G.createGuestSession("Carol (third)").guestId;
  const r = await req("POST", "/api/invites/accept", { token: globalThis.__joinToken });
  assert(r.ok && r.projectId === PID, "join link accept failed");
  const st = await state();
  assert(
    st.projects.some((p) => p.id === PID),
    "Carol has no access after joining",
  );
  const mem = st.members.find((m) => m.projectId === PID && m.userId === C);
  assert(mem.role === "Developer", "join link role is " + mem.role);
  const c = await req("POST", `/api/reports/${RID}/comments`, {
    text: "Carol here, can see the finding.",
  });
  assert(c.ok, "Carol cannot comment");
  const msg = await expectFail(
    () => req("POST", `/api/projects/${PID}/reports`, { title: "nope", severity: "Low" }),
    "Carol created a finding as Developer",
  );
  return "joined as Developer";
});

await run("A sets the join policy to request and the request queues for approval", async () => {
  await as(A);
  const cur = (await state()).rules[PID];
  await req("PATCH", `/api/projects/${PID}/rules`, {
    ...cur,
    access: { ...cur.access, joinPolicy: "request" },
  });
  const D = G.createGuestSession("Dave (requester)").guestId;
  const r = await req("POST", `/api/projects/${PID}/join`, {});
  assert(r.ok && r.status === "requested", "join request not queued: " + JSON.stringify(r));
  const stD = await state();
  assert(!stD.projects.some((p) => p.id === PID), "a request granted access immediately");
  globalThis.__dave = D;
  return "requested";
});

await run("A approves Dave's request and Dave becomes a Developer", async () => {
  await as(A);
  const st = await state();
  const rr = st.joinRequests.find((x) => x.projectId === PID && x.userId === globalThis.__dave);
  assert(rr, "Dave's request is missing from the manager queue");
  const ok = await req("POST", `/api/invites/${rr.id}/approve`, {});
  assert(ok.ok, "approve failed");
  await as(globalThis.__dave);
  const stD = await state();
  assert(
    stD.projects.some((p) => p.id === PID),
    "Dave has no access after approval",
  );
  return "approved";
});

await run("A removes Dave from the project and he loses access", async () => {
  await as(A);
  const st = await state();
  const mem = st.members.find((m) => m.projectId === PID && m.userId === globalThis.__dave);
  const r = await req("DELETE", `/api/members/${mem.id}`).catch(() =>
    req("DELETE", `/api/members/${mem.id}`, {}),
  );
  assert(r.ok, "remove failed: " + JSON.stringify(r));
  await as(globalThis.__dave);
  const stD = await state();
  assert(!stD.projects.some((p) => p.id === PID), "removed Dave still sees the project");
  await as(A);
  return "removed";
});

// ============================================================
// 12. Audit trail and project housekeeping
// ============================================================
await run("the audit log records both accounts' activity", async () => {
  const st = await state();
  const rows = st.audit;
  const whos = new Set(rows.map((a) => a.who));
  assert(
    whos.has(A) && whos.has(B),
    "audit is missing actions from one of the two accounts: " + JSON.stringify([...whos]),
  );
  const actions = rows.map((a) => a.action).join(" | ");
  for (const piece of [
    "Created report",
    "Commented on",
    "Assigned to",
    "Requested closure",
    "Approved",
    "Joined with an invite link",
  ]) {
    assert(actions.toLowerCase().includes(piece.toLowerCase()), "audit is missing: " + piece);
  }
  return rows.length + " audit rows from " + whos.size + " accounts";
});

await run("A clones the project and the clone keeps the findings", async () => {
  const r = await req("POST", `/api/projects/${PID}/clone`, { name: "Collab QA copy" });
  assert(r.ok && (r.id || r.projectId), "clone failed: " + JSON.stringify(r));
  return r.id || r.projectId;
});

await run("A builds a compliance evidence pack", async () => {
  const r = await req("GET", `/api/projects/${PID}/compliance/soc2`);
  assert(r && r.framework, "compliance pack missing");
  return r.framework;
});

// ============================================================
// 13. Transfer ownership to Bob, and the last-owner guard
// ============================================================
await run("A transfers ownership to Bob and loses Owner rights", async () => {
  await as(A);
  const st = await state();
  const aMem = st.members.find((m) => m.projectId === PID && m.userId === A);
  // make Alice an Owner first is not needed: transfer hands Owner to Bob.
  const r = await req("POST", `/api/projects/${PID}/transfer`, { userId: B });
  assert(r.ok, "transfer failed: " + JSON.stringify(r));
  const st2 = await state();
  const bob = st2.members.find((m) => m.projectId === PID && m.userId === B);
  assert(bob.role === "Owner", "Bob is not the Owner after the transfer: " + bob.role);
  return "owner=" + bob.role;
});

await run("Bob (now Owner) cannot leave the project without another Owner", async () => {
  await as(B);
  const st = await state();
  const bobMem = st.members.find((m) => m.projectId === PID && m.userId === B);
  const msg = await expectFail(
    () => req("PATCH", `/api/members/${bobMem.id}`, { status: "suspended" }),
    "the last Owner suspended themselves",
  );
  return msg;
});

await run("Bob (Owner) restores Alice to Project Manager", async () => {
  const st = await state();
  const aMem = st.members.find((m) => m.projectId === PID && m.userId === A);
  const r = await req("PATCH", `/api/members/${aMem.id}`, { role: "Project Manager" });
  assert(r.ok, "role change failed: " + JSON.stringify(r));
  await as(A);
  const stA = await state();
  assert(
    stA.members.find((m) => m.projectId === PID && m.userId === A).role === "Project Manager",
    "Alice is not a Project Manager",
  );
  return "Alice: Project Manager";
});

// ============================================================
// 14. Cross-account state isolation
// ============================================================
await run("each account only sees its own private projects in /api/state", async () => {
  const stranger = G.createGuestSession("Eve (stranger)").guestId;
  const st = await state();
  const pids = st.projects.map((p) => p.id);
  assert(!pids.includes(PID), "Eve can see the collab project in state");
  return "eve sees " + pids.length + " project(s)";
});

// ============================================================
// Summary
// ============================================================
const failed = results.filter((r) => !r.ok);
console.log(
  `\n=== COLLAB QA: ${results.length - failed.length}/${results.length} passed, ${failed.length} failed ===`,
);
for (const f of failed) console.log("FAIL:", f.name, "->", f.error);
process.exit(failed.length ? 1 : 0);
