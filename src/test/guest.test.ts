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
