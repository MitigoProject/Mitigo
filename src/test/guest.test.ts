import { beforeEach, describe, expect, it } from "vitest";

import {
  clearGuestSession,
  createGuestSession,
  eraseGuestData,
  getGuestSession,
  guestFileBlob,
  guestRequest,
  normalizeGuestId,
  resumeGuestSession,
} from "@/mitigo/guest.js";

beforeEach(() => {
  localStorage.clear();
});

describe("guest IDs", () => {
  it("normalizes case, prefix and bare codes", () => {
    expect(normalizeGuestId("guest-ab12cd")).toBe("GUEST-AB12CD");
    expect(normalizeGuestId("  AB12CD ")).toBe("GUEST-AB12CD");
    expect(normalizeGuestId("GUEST-AB12CD")).toBe("GUEST-AB12CD");
    expect(normalizeGuestId("")).toBe("");
  });

  it("creates a session with a formatted ID and resumes it case-insensitively", () => {
    const sess = createGuestSession("Sam");
    expect(sess.guestId).toMatch(/^GUEST-[A-Z0-9]{6}$/);
    expect(getGuestSession()?.guestId).toBe(sess.guestId);
    clearGuestSession();
    expect(getGuestSession()).toBeNull();
    const back = resumeGuestSession(sess.guestId.toLowerCase());
    expect(back).toMatchObject({ guestId: sess.guestId, resumed: true });
  });

  it("rejects too-short IDs and starts fresh for unknown ones", () => {
    expect(() => resumeGuestSession("AB")).toThrow(/full guest ID/);
    const fresh = resumeGuestSession("GUEST-ZZZ999");
    expect(fresh).toMatchObject({ guestId: "GUEST-ZZZ999", created: true });
  });
});

describe("guest workspace (localStorage engine)", () => {
  it("runs the full lifecycle and persists across sign-out/resume", async () => {
    const { guestId } = createGuestSession("Sam");

    const me = await guestRequest("GET", "/api/me");
    expect(me.user).toMatchObject({ id: guestId, name: "Sam", isGuest: true, onboarded: false });
    await guestRequest("PATCH", "/api/me", { name: "Sam Guest", onboarded: true });

    const proj = await guestRequest("POST", "/api/projects", {
      name: "Alpha",
      description: "demo",
    });
    let state = await guestRequest("GET", "/api/state");
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0]).toMatchObject({ name: "Alpha", prefix: "MTG" });
    expect(state.members[0].role).toBe("Project Manager");
    expect(state.users[guestId].name).toBe("Sam Guest");
    const pid = proj.id;

    // Required-field gate (server defaults) blocks incomplete submissions.
    await expect(
      guestRequest("POST", `/api/projects/${pid}/reports`, { title: "Thin", severity: "High" }),
    ).rejects.toThrow(/Required fields missing/);

    const created = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "SQL injection",
      severity: "High",
      impact: "Data leak",
      steps: "1. Send payload",
      poc: "GET /search?q=1'",
      remediation: "Parameterize queries",
      details: { affectedVersions: "1.2.x", businessImpact: "checkout outage" },
    });
    expect(created.refId).toBe("MTG-0001");

    state = await guestRequest("GET", "/api/state");
    expect(state.reports).toHaveLength(1);
    expect(state.reports[0]).toMatchObject({
      refId: "MTG-0001",
      status: "Reported",
      severity: "High",
    });
    expect(state.reports[0].details.affectedVersions).toBe("1.2.x");
    expect(state.reports[0].description).not.toContain("mitigo-details");
    const rid = state.reports[0].id;

    // Files round-trip through local storage.
    await guestRequest("POST", `/api/reports/${rid}/files`, {
      name: "poc.txt",
      mime: "text/plain",
      b64: btoa("hello guest file"),
    });
    state = await guestRequest("GET", "/api/state");
    expect(state.reports[0].files).toHaveLength(1);
    expect(state.reports[0].files[0].name).toBe("poc.txt");
    const blob = guestFileBlob(state.reports[0].files[0].id);
    expect(blob.size).toBeGreaterThan(0);

    await guestRequest("POST", `/api/reports/${rid}/comments`, { text: "Looking into it" });
    await expect(
      guestRequest("POST", `/api/reports/${rid}/fix`, { commit: "", notes: "" }),
    ).rejects.toThrow(/commit/);
    await guestRequest("POST", `/api/reports/${rid}/fix`, { commit: "abc123", notes: "fixed" });
    await guestRequest("POST", `/api/reports/${rid}/revalidation`, {
      reason: "Fix is deployed",
      note: "please retest",
    });
    await guestRequest("POST", `/api/reports/${rid}/reval-result`, {
      passed: true,
      evidence: "payload blocked",
    });
    await guestRequest("POST", `/api/reports/${rid}/closure`, {});
    await guestRequest("POST", `/api/reports/${rid}/approve`, {});

    state = await guestRequest("GET", "/api/state");
    expect(state.reports[0].status).toBe("Closed");
    expect(state.reports[0].closedAt).toBeTruthy();
    expect(state.reports[0].comments).toHaveLength(1);
    expect(state.audit.length).toBeGreaterThan(3);

    // Sign out keeps the blob; resume restores the closed finding.
    clearGuestSession();
    expect(getGuestSession()).toBeNull();
    resumeGuestSession(guestId);
    state = await guestRequest("GET", "/api/state");
    expect(state.reports[0].status).toBe("Closed");

    // Erase wipes the workspace from this browser.
    eraseGuestData();
    expect(getGuestSession()).toBeNull();
    await expect(guestRequest("GET", "/api/state")).rejects.toThrow(/No guest session/);
  });

  it("refuses backup destinations with an honest local-only message", async () => {
    createGuestSession("Sam");
    await expect(
      guestRequest("POST", "/api/me/connections", {
        name: "VPS",
        type: "https",
        url: "https://x.example/b",
      }),
    ).rejects.toThrow(/real Mitigo account/);
    expect(await guestRequest("GET", "/api/me/connections")).toEqual({ connections: [] });
  });
});

describe("guest project access & confidentiality", () => {
  it("defaults to members-only and lists only guest-accessible public projects", async () => {
    const ownerId = createGuestSession("Sam").guestId;
    const proj = await guestRequest("POST", "/api/projects", {
      name: "Alpha",
      description: "demo",
    });
    const pid = proj.id;

    let pub = await guestRequest("GET", "/api/public/projects");
    expect(pub.projects).toEqual([]);

    await guestRequest("PATCH", `/api/projects/${pid}/rules`, {
      access: { visibility: "public", guestAccess: true, confidentiality: "public" },
    });

    // A member never sees their own project in the public list, so look at it
    // as a second guest account in the same browser.
    createGuestSession("Sam's teammate");
    pub = await guestRequest("GET", "/api/public/projects");
    expect(pub.projects).toHaveLength(1);
    expect(pub.projects[0]).toMatchObject({
      id: pid,
      name: "Alpha",
      guestAccess: true,
      visibility: "public",
      joinPolicy: "invite",
    });

    const detail = await guestRequest("GET", `/api/public/projects/${pid}`);
    expect(detail.project.name).toBe("Alpha");

    // Back to the project owner for the rest of the check.
    resumeGuestSession(ownerId);

    // Confidential forces visibility back to private everywhere.
    await guestRequest("PATCH", `/api/projects/${pid}/rules`, {
      access: { visibility: "public", guestAccess: true, confidentiality: "confidential" },
    });
    const st = await guestRequest("GET", "/api/state");
    expect(st.rules[pid].access).toEqual({
      visibility: "private",
      guestAccess: false,
      confidentiality: "confidential",
      joinPolicy: "invite",
    });
    await expect(guestRequest("GET", `/api/public/projects/${pid}`)).rejects.toThrow(/not found/i);
  });

  it("public detail hides evidence fields", async () => {
    createGuestSession("Sam");
    const proj = await guestRequest("POST", "/api/projects", { name: "Alpha" });
    const pid = proj.id;
    await guestRequest("PATCH", `/api/projects/${pid}/rules`, {
      access: { visibility: "public", guestAccess: true, confidentiality: "public" },
    });
    await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "SQL injection",
      severity: "High",
      impact: "Data leak",
      steps: "1. Send payload",
      poc: "GET /x?q=1'",
      remediation: "Parameterize",
    });
    const detail = await guestRequest("GET", `/api/public/projects/${pid}`);
    expect(detail.reports).toHaveLength(1);
    expect(detail.reports[0].poc).toBeUndefined();
    expect(JSON.stringify(detail.reports)).not.toContain("payload");
  });

  it("blocks Owner self-promotion and Owner invites for non-Owners", async () => {
    // The member who creates the project is its Owner of record, so the guard
    // is exercised by a second member who is only a Project Manager.
    const creator = createGuestSession("Sam").guestId;
    const proj = await guestRequest("POST", "/api/projects", { name: "Alpha" });
    const invite = await guestRequest("POST", `/api/projects/${proj.id}/invite`, {
      email: "pat@example.com",
      role: "Project Manager",
    });
    const pat = createGuestSession("Pat").guestId;
    await guestRequest("POST", "/api/invites/accept", { token: invite.token });

    const st = await guestRequest("GET", "/api/state");
    const mine = st.members.find((m) => m.projectId === proj.id && m.userId === pat);
    expect(mine.role).toBe("Project Manager");
    await expect(
      guestRequest("PATCH", `/api/members/${mine.id}`, { role: "Owner" }),
    ).rejects.toThrow(/Owner/);
    await expect(
      guestRequest("POST", `/api/projects/${proj.id}/invite`, {
        email: "x@example.com",
        role: "Owner",
      }),
    ).rejects.toThrow(/Owner/);

    // The creator still holds the Owner powers.
    resumeGuestSession(creator);
    const stA = await guestRequest("GET", "/api/state");
    const own = stA.members.find((m) => m.projectId === proj.id && m.userId === creator);
    expect(own.role).toBe("Project Manager");
    const inv = await guestRequest("POST", `/api/projects/${proj.id}/invite`, {
      email: "o@example.com",
      role: "Owner",
    });
    expect(inv.token).toBeTruthy();
    const transfer = await guestRequest("POST", `/api/projects/${proj.id}/transfer`, {
      userId: pat,
    });
    expect(transfer.ok).toBe(true);
  });
});

describe("guest watch, reactions and webhook signing", () => {
  const setupReport = async () => {
    createGuestSession("Sam");
    const proj = await guestRequest("POST", "/api/projects", { name: "Alpha" });
    const pid = proj.id;
    const created = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "SQL injection",
      severity: "High",
      impact: "Data leak",
      steps: "1. Send payload",
      poc: "GET /x?q=1'",
      remediation: "Parameterize",
    });
    return { pid, rid: created.id };
  };

  it("watches and unwatches a report, reflected in state watchedIds", async () => {
    const { rid } = await setupReport();
    let state = await guestRequest("GET", "/api/state");
    expect(state.watchedIds).toEqual([]);
    const on = await guestRequest("POST", `/api/reports/${rid}/watch`, { watch: true });
    expect(on).toMatchObject({ ok: true, watching: true });
    state = await guestRequest("GET", "/api/state");
    expect(state.watchedIds).toEqual([rid]);
    await guestRequest("POST", `/api/reports/${rid}/watch`, { watch: false });
    state = await guestRequest("GET", "/api/state");
    expect(state.watchedIds).toEqual([]);
  });

  it("toggles comment reactions with the allowlist", async () => {
    const { rid } = await setupReport();
    await guestRequest("POST", `/api/reports/${rid}/comments`, { text: "Checking now" });
    let state = await guestRequest("GET", "/api/state");
    const cid = state.reports[0].comments[0].id;
    const r1 = await guestRequest("POST", `/api/reports/${rid}/comments/${cid}/react`, {
      emoji: "👍",
    });
    expect(r1.reactions).toHaveLength(1);
    expect(r1.reactions[0]).toMatchObject({ emoji: "👍" });
    const r2 = await guestRequest("POST", `/api/reports/${rid}/comments/${cid}/react`, {
      emoji: "👀",
    });
    expect(r2.reactions).toHaveLength(2);
    await guestRequest("POST", `/api/reports/${rid}/comments/${cid}/react`, { emoji: "👍" });
    state = await guestRequest("GET", "/api/state");
    expect(state.reports[0].comments[0].reactions).toHaveLength(1);
    expect(state.reports[0].comments[0].reactions[0].emoji).toBe("👀");
    // Non-allowlisted emoji is ignored, not stored.
    const r3 = await guestRequest("POST", `/api/reports/${rid}/comments/${cid}/react`, {
      emoji: "🚀",
    });
    expect(r3.reactions).toHaveLength(1);
  });

  it("a Viewer cannot read pending invite tokens from state, but a manager can", async () => {
    // Alice owns a project and invites a Viewer; Bob accepts.
    const alice = createGuestSession("Alice Owner");
    const proj = await guestRequest("POST", "/api/projects", { name: "Scoped Invites" });
    const pid = proj.id;
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "viewer@example.com",
      role: "Viewer",
    });
    expect(inv.token).toBeTruthy();

    // Bob joins as the Viewer.
    createGuestSession("Bob Viewer");
    // Give Bob the same email so the invite matches him.
    await guestRequest("PATCH", "/api/me", { email: "viewer@example.com" });
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    // A fresh invite that Bob (a Viewer) must not be able to see the token of.
    const secretInvite = await (async () => {
      // Switch to Alice (the manager) to create another invite.
      const store = JSON.parse(localStorage.getItem("mitigo-guest-session") as string);
      localStorage.setItem(
        "mitigo-guest-session",
        JSON.stringify({ guestId: alice.guestId, at: new Date().toISOString() }),
      );
      const created = await guestRequest("POST", `/api/projects/${pid}/invite`, {
        email: "someone@example.com",
        role: "Developer",
      });
      localStorage.setItem("mitigo-guest-session", JSON.stringify(store));
      return created.token as string;
    })();
    expect(secretInvite).toBeTruthy();

    // Bob (Viewer) state must not carry the invite token.
    const bobState = await guestRequest("GET", "/api/state");
    expect(JSON.stringify(bobState)).not.toContain(secretInvite);
    expect((bobState.invites || []).some((i: any) => i.token === secretInvite)).toBe(false);
  });

  it("a stranger cannot read a project's branding or test its webhook", async () => {
    const alice = createGuestSession("Alice Branding");
    const proj = await guestRequest("POST", "/api/projects", { name: "Brand Project" });
    const pid = proj.id;
    await guestRequest("POST", `/api/projects/${pid}/branding`, {
      name: "Acme Inc",
      color: "#123456",
    });
    const hook = await guestRequest("POST", "/api/webhooks", {
      url: "https://hooks.example/brand",
      projectId: pid,
      events: ["status change"],
    });

    // Bob is a separate account with no membership.
    createGuestSession("Bob Stranger");
    await expect(guestRequest("GET", `/api/projects/${pid}/branding`)).rejects.toThrow();
    await expect(guestRequest("POST", `/api/webhooks/${hook.id}/test`, {})).rejects.toThrow();
    void alice;
  });

  it("stores webhook format and signing secret without leaking the secret in state", async () => {
    const { pid } = await setupReport();
    await guestRequest("POST", "/api/webhooks", {
      url: "https://hooks.example/alerts",
      projectId: pid,
      events: ["status change"],
      format: "slack",
      signingSecret: "s3cret-value",
    });
    const state = await guestRequest("GET", "/api/state");
    expect(state.webhooks).toHaveLength(1);
    expect(state.webhooks[0]).toMatchObject({ format: "slack", hasSigningSecret: true });
    expect(JSON.stringify(state.webhooks)).not.toContain("s3cret-value");
  });
});

// Guest-account quotas: a guest workspace is local-only, so it keeps only a
// small trial amount of work. Creating a 4th project or a 21st report is
// refused with a message that points at a real account.
describe("guest account quotas", () => {
  it("caps a guest at 3 projects (create and clone) and allows a normal account more", async () => {
    const { GUEST_LIMITS } = await import("@/mitigo/guest.js");
    expect(GUEST_LIMITS).toEqual({
      maxProjects: 3,
      maxReports: 20,
      maxGuestAccounts: 3,
      maxStoragePerProjectMb: 25,
    });
    createGuestSession("Quota Guest");
    for (let i = 0; i < 3; i++) {
      const p = await guestRequest("POST", "/api/projects", { name: `Project ${i + 1}` });
      expect(p.id).toBeTruthy();
    }
    await expect(guestRequest("POST", "/api/projects", { name: "Project 4" })).rejects.toThrow(
      /3 projects/,
    );
    // cloning must respect the same cap
    const state = await guestRequest("GET", "/api/state");
    await expect(
      guestRequest("POST", `/api/projects/${state.projects[0].id}/clone`, {}),
    ).rejects.toThrow(/3 projects/);
  });

  it("caps a guest at 20 reports but still lets them edit what they have", async () => {
    createGuestSession("Report Cap Guest");
    const proj = await guestRequest("POST", "/api/projects", { name: "Cap Project" });
    const pid = proj.id;
    let lastRef = "";
    for (let i = 0; i < 20; i++) {
      const r = await guestRequest("POST", `/api/projects/${pid}/reports`, {
        title: `Finding ${i + 1}`,
        severity: "High",
        impact: "i",
        steps: "s",
        poc: "p",
        remediation: "r",
      });
      lastRef = r.refId || r.id;
    }
    await expect(
      guestRequest("POST", `/api/projects/${pid}/reports`, {
        title: "Finding 21",
        severity: "Low",
        impact: "i",
        steps: "s",
        poc: "p",
        remediation: "r",
      }),
    ).rejects.toThrow(/20 reports/);
    // the existing reports stay editable after the cap is hit
    const state = await guestRequest("GET", "/api/state");
    const first = state.reports[0];
    expect(first).toBeTruthy();
    const edited = await guestRequest("PATCH", `/api/reports/${first.refId}`, {
      title: "Edited after cap",
    });
    expect(edited).toBeTruthy();
    void lastRef;
  });

  it("a second guest account gets its own quota, not the first account's", async () => {
    createGuestSession("Guest One");
    for (let i = 0; i < 3; i++) await guestRequest("POST", "/api/projects", { name: `One ${i}` });
    await expect(guestRequest("POST", "/api/projects", { name: "One extra" })).rejects.toThrow(
      /3 projects/,
    );

    // A separate guest account is a separate quota.
    createGuestSession("Guest Two");
    const p = await guestRequest("POST", "/api/projects", { name: "Two's first" });
    expect(p.id).toBeTruthy();
  });

  it("caps a browser at 3 guest accounts", async () => {
    createGuestSession("First");
    createGuestSession("Second");
    createGuestSession("Third");
    // The refusal explains the allowance without printing the number the app
    // keeps out of its UI; the number lives in docs.
    expect(() => createGuestSession("Fourth")).toThrow(/guest workspace allowance/);
    expect(() => createGuestSession("Fourth")).not.toThrow(/\b3\b/);
    // resuming one of the existing three still works
    const { listGuestAccounts } = await import("@/mitigo/guest.js");
    expect(listGuestAccounts()).toHaveLength(3);
  });

  it("the per-browser cap also stops a resume of a brand new id", async () => {
    createGuestSession("First");
    createGuestSession("Second");
    createGuestSession("Third");
    const { resumeGuestSession, listGuestAccounts } = await import("@/mitigo/guest.js");
    // Resuming an id this browser never had would mint a fourth workspace, so
    // it hits the same cap; existing ids resume without a limit.
    expect(() => resumeGuestSession("GUEST-ZZZZZZ", "Stranger")).toThrow(
      /guest workspace allowance/,
    );
    const existing = listGuestAccounts()[0];
    expect(() => resumeGuestSession(existing.id, "Back")).not.toThrow();
    expect(listGuestAccounts()).toHaveLength(3);
  });

  it("enforces a project storage quota and reports usage in state", async () => {
    createGuestSession("Storage Guest");
    const proj = await guestRequest("POST", "/api/projects", { name: "Storage" });
    // Shrink the quota so the fixture fits inside jsdom's ~5 MB localStorage.
    await guestRequest("PATCH", `/api/projects/${proj.id}/rules`, { storageQuotaMb: 1 });
    const rep = await guestRequest("POST", `/api/projects/${proj.id}/reports`, {
      title: "Big file",
      severity: "Low",
      impact: "Impact text",
      steps: "Steps text",
      poc: "PoC text",
      remediation: "Remediation text",
    });
    // base64 inflates ~4/3, so 900 KB of base64 is ~675 KB on disk; two of them overrun 1 MB.
    const chars = (n: number) => "A".repeat(n * 1024);
    await guestRequest("POST", `/api/reports/${rep.refId}/files`, {
      name: "a.bin",
      mime: "application/octet-stream",
      b64: chars(900),
    });
    await expect(
      guestRequest("POST", `/api/reports/${rep.refId}/files`, {
        name: "b.bin",
        mime: "application/octet-stream",
        b64: chars(900),
      }),
    ).rejects.toThrow(/MB of attachments/);
    const st = await guestRequest("GET", "/api/state");
    expect(st.storage.byProject[proj.id].quotaMb).toBe(1);
    expect(st.storage.byProject[proj.id].bytes).toBeGreaterThan(600 * 1024);
  });
});
