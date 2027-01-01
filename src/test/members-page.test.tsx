// Round-7 regression: on a phone the Members page lost its way to invite
// people. The section dropdown's closed label read "Team", the Invite panel
// was behind it, and the five-column table clipped Role, Status and the
// actions off the right edge. These tests pin the fix: a visible section
// strip (every section one tap away, at every width), an Invite member button
// on the Team panel, and flat member rows instead of a clipping table.
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

if (typeof window !== "undefined" && !window.matchMedia) {
  (window as any).matchMedia = (q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  });
}
(globalThis as any).IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
(globalThis as any).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const routerState = vi.hoisted(() => ({ path: "/members" }));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: ({ select }: any) => select({ location: { pathname: routerState.path } }),
  Outlet: () => null,
  Link: ({ children, ...rest }: any) => <a {...rest}>{children}</a>,
  createFileRoute: () => (opts: any) => opts,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({}),
      getUser: async () => ({ data: { user: null }, error: null }),
      updateUser: async () => ({ data: { user: null }, error: null }),
    },
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
    }),
    removeChannel: async () => {},
  },
}));

import StoreProvider, { useApp } from "@/mitigo/store.jsx";
import * as guest from "@/mitigo/guest.js";
import { Members } from "@/mitigo/pages/People.jsx";

let captured: any = null;
function Probe() {
  captured = useApp();
  return null;
}
function Gate({ children }: { children: React.ReactNode }) {
  const ctx = useApp();
  if (!ctx.ready || !ctx.user) return <div data-testid="gated" />;
  return <div data-testid="section">{children}</div>;
}
async function settle() {
  for (let i = 0; i < 40; i++) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    if (captured?.ready) break;
  }
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** A guest workspace with one project, so Members has a project to manage. */
async function seed(): Promise<string> {
  if (!guest.getGuestSession()) guest.createGuestSession("Members Tester");
  const proj = await guest.guestRequest("POST", "/api/projects", { name: "Members Project" });
  return proj.id as string;
}

async function mountMembers(pid: string) {
  const view = render(
    <StoreProvider>
      <Probe />
      <Gate>
        <Members param={pid} />
      </Gate>
    </StoreProvider>,
  );
  await settle();
  return view;
}

beforeEach(() => {
  localStorage.clear();
  captured = null;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Members page: the way to invite people is visible", () => {
  it("renders a section strip with all four sections, not only a dropdown", async () => {
    const pid = await seed();
    await mountMembers(pid);
    const strip = document.querySelector("nav.page-tabs");
    expect(strip, "the Members section strip must render").toBeTruthy();
    const tabs = [...strip!.querySelectorAll("button.page-tab")].map((b) => b.textContent || "");
    expect(tabs.length).toBe(4);
    expect(tabs.join(" | ")).toMatch(/Team/);
    expect(tabs.join(" | ")).toMatch(/Invite/);
    expect(tabs.join(" | ")).toMatch(/How people join/);
    expect(tabs.join(" | ")).toMatch(/Roles/);
  });

  it("keeps the dropdown beside it so ?tab-style selection still works", async () => {
    const pid = await seed();
    await mountMembers(pid);
    const sel = document.querySelector(".sec-pick select") as HTMLSelectElement;
    expect(sel).toBeTruthy();
    expect([...sel.options].map((o) => o.value)).toEqual(["team", "invite", "join", "roles"]);
  });

  it("shows an Invite member button on the Team panel that opens the invite form", async () => {
    const pid = await seed();
    await mountMembers(pid);
    const inviteBtn = screen.getByRole("button", { name: /Invite member/i });
    expect(inviteBtn).toBeTruthy();
    fireEvent.click(inviteBtn);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    // The invite panel is now on screen: email field, role select, create invite.
    expect(screen.getByText(/Invite member/i)).toBeTruthy();
    expect(screen.getByText(/Create invite/i)).toBeTruthy();
    expect(document.querySelector(".sec-pick select")!.value).toBe("invite");
  });

  it("lists members as flat rows with a role select and actions - never a clipping table", async () => {
    const pid = await seed();
    await mountMembers(pid);
    const list = document.querySelector(".member-list");
    expect(list, "members render as a row list, not a five-column table").toBeTruthy();
    // No team table on the Team panel any more.
    expect(document.querySelector(".member-list + table")).toBeNull();
    const rows = list!.querySelectorAll(".member-row");
    expect(rows.length).toBeGreaterThan(0);
    const first = rows[0];
    expect(first.querySelector("select")).toBeTruthy();
    expect(first.textContent).toMatch(/Suspend|Reactivate/);
    expect(first.textContent).toMatch(/Remove/);
    // The role select is labelled for screen readers.
    expect(first.querySelector("select")!.getAttribute("id")).toMatch(/^role-/);
  });

  it("gives the Team panel a link to project settings for ownership transfer", async () => {
    const pid = await seed();
    await mountMembers(pid);
    const settingsBtn = screen.getByRole("button", { name: /Project settings/i });
    expect(settingsBtn).toBeTruthy();
    await act(async () => {
      fireEvent.click(settingsBtn);
      await new Promise((r) => setTimeout(r, 0));
    });
  });
});

describe("Members page CSS: the row layout is phone-safe", () => {
  it("defines a wrapping member row with the actions wrapping under the name", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile("src/styles.css", "utf8");
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(clean).toMatch(/\.member-row\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(clean).toMatch(/\.member-acts\s*\{[^}]*flex-wrap:\s*wrap/);
    // At phone width the actions take the full row rather than being clipped.
    expect(clean).toMatch(/\.member-acts\s*\{[^}]*width:\s*100%/);
  });
});
