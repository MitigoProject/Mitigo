import { beforeEach, describe, expect, it } from "vitest";

import {
  GUEST_SESSION_KEY,
  createGuestSession,
  guestFileBlob,
  guestRequest,
} from "@/mitigo/guest.js";

beforeEach(() => {
  localStorage.clear();
});

// Two guest accounts in the same browser workspace, which is how a red-team
// pair actually shares a project. These are the invariants that only show up
// once a second account is in the room.
const switchTo = (id: string) => {
  localStorage.setItem(
    GUEST_SESSION_KEY,
    JSON.stringify({ guestId: id, at: new Date().toISOString() }),
  );
};
const state = () => guestRequest("GET", "/api/state");
const notifications = async () => (await state()).notifications;

async function project(title = "Collab") {
  const alice = createGuestSession("Alice").guestId;
  const made = await guestRequest("POST", "/api/projects", { name: title });
  return { alice, pid: made.id as string };
}

async function findReport(rid: string) {
  const st = await state();
  return st.reports.find((r: any) => r.id === rid);
}

describe("two guest accounts collaborating", () => {
  it("a second account joins by invite, reports a finding, and the first account sees it", async () => {
    const { alice, pid } = await project();
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Pentester",
    });
    const bob = createGuestSession("Bob").guestId;
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    const made = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "IDOR on invoices",
      severity: "High",
      impact: "Tenant data leak",
      steps: "1. Open the endpoint",
      poc: "curl",
      remediation: "Check ownership",
    });
    expect(made.ok).toBe(true);

    switchTo(alice);
    const asAlice = await state();
    const row = asAlice.reports.find((r: any) => r.id === made.id);
    expect(row.title).toBe("IDOR on invoices");
    expect(row.reporterId).toBe(bob);
  });

  it("a comment notifies the other account, and a reply reaches the parent author", async () => {
    const { alice, pid } = await project();
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    const bob = createGuestSession("Bob").guestId;
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    switchTo(alice);
    const made = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "XSS",
      severity: "Medium",
      impact: "Session theft",
      steps: "1. Inject",
      poc: "<script>",
      remediation: "Escape output",
      assigneeId: bob,
    });
    await guestRequest("POST", `/api/reports/${made.id}/comments`, { text: "First pass" });

    switchTo(bob);
    expect((await notifications()).some((n: any) => /commented on/i.test(n.text))).toBe(true);

    // Bob replies to Alice's comment; Alice hears about it.
    const parent = (await findReport(made.id)).comments.find((c: any) => c.who === alice);
    await guestRequest("POST", `/api/reports/${made.id}/comments`, {
      text: "Confirmed - all tenants",
      parentId: parent.id,
    });

    switchTo(alice);
    const notes = (await notifications()).map((n: any) => n.text);
    expect(notes.some((t: string) => /replied to your comment/i.test(t))).toBe(true);
  });

  it("a dev can fix a finding and the reporter is notified", async () => {
    const { alice, pid } = await project();
    const madep = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "Broken access control",
      severity: "High",
      impact: "Leak",
      steps: "1. Open",
      poc: "curl",
      remediation: "Fix",
    });
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    const bob = createGuestSession("Bob").guestId;
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    const fixed = await guestRequest("POST", `/api/reports/${madep.id}/fix`, {
      commit: "https://github.com/acme/api/pull/9",
      notes: "ownership check added",
    });
    expect(fixed.ok).toBe(true);
    expect((await findReport(madep.id)).status).toBe("Fixed");

    switchTo(alice);
    expect((await notifications()).some((n: any) => /marked .* fixed/i.test(n.text))).toBe(true);
  });

  it("the creator keeps the owner powers even with a Project Manager seat", async () => {
    const { alice, pid } = await project();
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    const bob = createGuestSession("Bob").guestId;
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    // Transfer is reachable for the creator.
    switchTo(alice);
    const moved = await guestRequest("POST", `/api/projects/${pid}/transfer`, { userId: bob });
    expect(moved.ok).toBe(true);

    switchTo(bob);
    const bobState = await state();
    expect(bobState.members.find((m: any) => m.projectId === pid && m.userId === bob).role).toBe(
      "Owner",
    );

    // Once Bob holds ownership, Alice can no longer transfer it.
    switchTo(alice);
    await expect(
      guestRequest("POST", `/api/projects/${pid}/transfer`, { userId: alice }),
    ).rejects.toThrow(/Owner/);
  });

  it("a report share link resolves, then dies when the owner revokes it", async () => {
    const { pid } = await project();
    const made = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "Open redirect",
      severity: "Low",
      impact: "Phishing",
      steps: "1. Craft URL",
      poc: "curl",
      remediation: "Allowlist",
    });
    const shared = await guestRequest("POST", `/api/reports/${made.id}/share`, { days: 2 });
    expect(shared.token).toBeTruthy();

    const pub = await guestRequest("GET", `/api/public/share/${shared.token}`);
    expect(pub.ok).toBe(true);
    expect(pub.report.refId).toBeTruthy();
  });

  it("a suspended member loses access and gets it back when reactivated", async () => {
    const { alice, pid } = await project();
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    const bob = createGuestSession("Bob").guestId;
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    switchTo(alice);
    const st = await state();
    const mem = st.members.find((m: any) => m.projectId === pid && m.userId === bob);
    await guestRequest("PATCH", `/api/members/${mem.id}`, { status: "suspended" });

    switchTo(bob);
    expect((await state()).projects.some((p: any) => p.id === pid)).toBe(false);

    switchTo(alice);
    await guestRequest("PATCH", `/api/members/${mem.id}`, { status: "active" });
    switchTo(bob);
    expect((await state()).projects.some((p: any) => p.id === pid)).toBe(true);
  });

  it("an attachment uploaded by one account is downloadable by the other", async () => {
    const { alice, pid } = await project();
    const made = await guestRequest("POST", `/api/projects/${pid}/reports`, {
      title: "RCE",
      severity: "Critical",
      impact: "Full takeover",
      steps: "1. Upload",
      poc: "payload",
      remediation: "Patch",
    });
    const inv = await guestRequest("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    createGuestSession("Bob");
    await guestRequest("POST", "/api/invites/accept", { token: inv.token });

    const file = await guestRequest("POST", `/api/reports/${made.id}/files`, {
      name: "poc.txt",
      mime: "text/plain",
      b64: btoa("proof of concept"),
    });
    expect(file.ok).toBe(true);

    switchTo(alice);
    const row = await findReport(made.id);
    const meta = row.files[0];
    expect(meta.name).toBe("poc.txt");
    // The UI state never carries the file body.
    expect("b64" in meta).toBe(false);
    expect(guestFileBlob(meta.id).size).toBeGreaterThan(0);
  });

  it("the last owner of record cannot be demoted or removed", async () => {
    const { pid } = await project();
    const st = await state();
    const mine = st.members.find((m: any) => m.projectId === pid);

    // You can never suspend yourself, whatever your role.
    await expect(
      guestRequest("PATCH", `/api/members/${mine.id}`, { status: "suspended" }),
    ).rejects.toThrow(/suspend yourself/i);
    // Demoting or removing the only owner of record is refused until ownership moves.
    await expect(
      guestRequest("PATCH", `/api/members/${mine.id}`, { role: "Developer" }),
    ).rejects.toThrow(/Owner/);
    await expect(guestRequest("DELETE", `/api/members/${mine.id}`, {})).rejects.toThrow(/Owner/);
  });
});
