// Regression tests for the round-5 security audit. The guest engine mirrors
// the server's permission model (same checks, localStorage instead of
// Postgres), so driving it here exercises the real gates that shipped in
// api.server.js as well as the ones in guest.js.
import { beforeEach, describe, expect, it } from "vitest";

import { createGuestSession, getGuestSession, guestRequest } from "@/mitigo/guest.js";

const SESSION_KEY = "mitigo-guest-session";

function switchTo(guestId: string) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ guestId, at: new Date().toISOString() }));
  expect(getGuestSession()?.guestId).toBe(guestId);
}

const req = (method: string, url: string, body?: unknown) =>
  guestRequest(method, url, (body || {}) as Record<string, unknown>);

beforeEach(() => {
  localStorage.clear();
});

describe("trashed project isolation", () => {
  it("makes a trashed project invisible to every member except its Owner", async () => {
    const alice = createGuestSession("Alice").guestId;
    const bob = createGuestSession("Bob").guestId;

    switchTo(alice);
    const created = await req("POST", "/api/projects", { name: "Shared Trash" });
    const pid = created.id as string;

    // Give Bob a real seat (Developer).
    const inv = await req("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Developer",
    });
    switchTo(bob);
    await req("PATCH", "/api/me", { email: "bob@example.com" });
    await req("POST", "/api/invites/accept", { token: inv.token });
    expect(((await req("GET", "/api/state")).projects as any[]).some((p) => p.id === pid)).toBe(
      true,
    );

    // Alice trashes the project.
    switchTo(alice);
    await req("DELETE", `/api/projects/${pid}`);

    // Bob receives nothing for it, by any read path.
    switchTo(bob);
    const bobState = await req("GET", "/api/state");
    expect((bobState.projects as any[]).some((p) => p.id === pid)).toBe(false);
    expect((bobState.reports as any[]).some((r) => r.projectId === pid)).toBe(false);
    expect((bobState.assets as any[]).some((a) => a.projectId === pid)).toBe(false);
    await expect(req("POST", `/api/projects/${pid}/reports`, { title: "x" })).rejects.toThrow();

    // The Owner still sees it (she needs it to restore it).
    switchTo(alice);
    expect(((await req("GET", "/api/state")).projects as any[]).some((p) => p.id === pid)).toBe(
      true,
    );
    await expect(req("POST", `/api/projects/${pid}/restore`)).resolves.toBeTruthy();
  });

  it("stops a trashed project's invite link from previewing or granting a seat", async () => {
    const alice = createGuestSession("Alice").guestId;
    const bob = createGuestSession("Bob").guestId;

    switchTo(alice);
    const created = await req("POST", "/api/projects", { name: "Invite Trash" });
    const pid = created.id as string;
    await req("DELETE", `/api/projects/${pid}`);
    const inv = await req("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Viewer",
    });

    switchTo(bob);
    await expect(
      req("GET", `/api/public/invite/${encodeURIComponent(inv.token as string)}`),
    ).rejects.toThrow(/invalid/i);
    await expect(req("POST", "/api/invites/accept", { token: inv.token })).rejects.toThrow(
      /invalid/i,
    );
  });

  it("refuses a non-owner's attempt to restore or re-delete", async () => {
    const alice = createGuestSession("Alice").guestId;
    const bob = createGuestSession("Bob").guestId;
    switchTo(alice);
    const { id: pid } = await req("POST", "/api/projects", { name: "Owner Only" });
    const inv = await req("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Project Manager",
    });
    switchTo(bob);
    await req("PATCH", "/api/me", { email: "bob@example.com" });
    await req("POST", "/api/invites/accept", { token: inv.token });

    switchTo(alice);
    await req("DELETE", `/api/projects/${pid}`);
    switchTo(bob);
    await expect(req("POST", `/api/projects/${pid}/restore`)).rejects.toThrow();
    await expect(req("DELETE", `/api/projects/${pid}`)).rejects.toThrow();
  });
});

describe("organisation assignment", () => {
  it("refuses filing a project under an organisation the account cannot reach", async () => {
    const alice = createGuestSession("Alice").guestId;
    const bob = createGuestSession("Bob").guestId;

    switchTo(bob);
    const bobOrg = (await req("POST", "/api/orgs", { name: "Bob Private Org" })).id as string;

    switchTo(alice);
    await expect(req("POST", "/api/projects", { name: "Sneaky", orgId: bobOrg })).rejects.toThrow(
      /organisation/i,
    );
    const mine = await req("POST", "/api/projects", { name: "Mine" });
    await expect(req("PATCH", `/api/projects/${mine.id}`, { orgId: bobOrg })).rejects.toThrow(
      /organisation/i,
    );
    const orgs = await req("GET", "/api/orgs");
    expect((orgs.orgs as any[]).some((o) => o.id === bobOrg)).toBe(false);
  });

  it("answers 404 when archiving an organisation that does not exist", async () => {
    createGuestSession("Alice");
    await expect(
      req("POST", "/api/orgs/org_missing/archive", { archived: true }),
    ).rejects.toThrow();
  });
});

describe("role escalation", () => {
  it("stops a Project Manager minting a custom role with delete_report", async () => {
    const alice = createGuestSession("Alice").guestId;
    const bob = createGuestSession("Bob").guestId;

    // Alice creates a project and invites Bob as Project Manager. Bob's seat has
    // manage_members but deliberately not delete_report (Owner-only).
    switchTo(alice);
    const { id: pid } = await req("POST", "/api/projects", { name: "Escalation" });
    const inv = await req("POST", `/api/projects/${pid}/invite`, {
      email: "bob@example.com",
      role: "Project Manager",
    });
    switchTo(bob);
    await req("PATCH", "/api/me", { email: "bob@example.com" });
    await req("POST", "/api/invites/accept", { token: inv.token });

    await expect(
      req("POST", `/api/projects/${pid}/roles`, {
        name: "Sneaky Owner",
        perms: ["view", "manage_members", "delete_report"],
      }),
    ).rejects.toThrow(/permission you do not have/i);
  });
});

describe("CSV formula injection", () => {
  it("prefixes a cell that starts with a formula character with an apostrophe", async () => {
    // Same rule as the CSV writers in store.jsx / export.js / compliance.js.
    const cell = (v: unknown) => {
      const s = String(v ?? "");
      return `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replaceAll('"', '""')}"`;
    };
    expect(cell('=cmd|" /C calc"!A0')).toContain(`"'=cmd`);
    expect(cell("+1+1")).toBe(`"'+1+1"`);
    expect(cell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(cell("Normal title")).toBe(`"Normal title"`);
    expect(cell('Say "hi"')).toBe(`"Say ""hi"""`);
  });
});
