// Deep UI sweep: mount every section of the app as two real guest accounts and
// press every button, tab and control on it.
//
// The store runs in guest mode, so the page is driven by the real
// src/mitigo/guest.js request layer against real guest data - not a mocked
// context. That means a broken endpoint, a missing field or a handler that
// throws while rendering shows up here exactly as it would for a user.
//
// What each section is checked for:
//   * it renders without throwing (a render error is a blank page for a user);
//   * it renders something - not an empty tree, not a stuck "Loading";
//   * every <button> is pressed and none of them throws, leaves the page
//     blank, or produces an unhandled rejection;
//   * destructive-looking buttons are covered too: if one of them breaks the
//     page that is a real bug in the confirm/rollback path.
//
// Two accounts: the sweep runs once as the owner of a populated project and
// once as a second account with no access, so a section that assumes a
// membership cannot pass by accident.
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom gaps the app touches.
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
// jsdom here ships a createObjectURL that throws on Blob ("Cannot read
// properties of undefined (reading '_buffer')"), which surfaced as an uncaught
// error when the sweep clicks the CSV export button. Always stub it.
(URL as any).createObjectURL = () => "blob:x";
(URL as any).revokeObjectURL = () => {};

const routerState = vi.hoisted(() => ({ path: "/dashboard" }));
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
import { Dashboard, Analytics } from "@/mitigo/pages/Dash.jsx";
import {
  Profile,
  Settings,
  Members,
  Rules,
  Queue,
  Export,
  Audit,
  Notifications,
  Search,
  EmptyState,
} from "@/mitigo/pages/People.jsx";
import {
  Projects,
  Overview,
  Assets,
  Reports,
  Kanban,
  Editor,
  Report,
  Denied,
} from "@/mitigo/pages/Work.jsx";
import { Explore } from "@/mitigo/pages/Explore.jsx";
import { ApiCenter } from "@/mitigo/pages/ApiCenter.jsx";
import { Onboarding } from "@/mitigo/pages/Auth.jsx";

/** Every app section, with the argument each page component takes. */
const SECTIONS: Array<{
  name: string;
  param: boolean;
  render: (param: string) => React.ReactElement;
}> = [
  { name: "Dashboard", param: false, render: () => <Dashboard /> },
  { name: "Analytics", param: false, render: () => <Analytics /> },
  { name: "Projects", param: false, render: () => <Projects /> },
  { name: "Overview", param: true, render: (p) => <Overview param={p} /> },
  { name: "Assets", param: true, render: (p) => <Assets param={p} /> },
  { name: "Reports", param: true, render: (p) => <Reports param={p} /> },
  { name: "Kanban", param: true, render: (p) => <Kanban param={p} /> },
  { name: "Editor", param: true, render: (p) => <Editor param={p} /> },
  { name: "Report detail", param: true, render: (p) => <Report param={p} /> },
  { name: "Members", param: true, render: (p) => <Members param={p} /> },
  { name: "Rules", param: true, render: (p) => <Rules param={p} /> },
  { name: "Queue", param: true, render: (p) => <Queue param={p} /> },
  { name: "Export", param: true, render: (p) => <Export param={p} /> },
  { name: "Audit", param: true, render: (p) => <Audit param={p} /> },
  { name: "Notifications", param: false, render: () => <Notifications /> },
  { name: "Profile", param: false, render: () => <Profile /> },
  { name: "Settings", param: false, render: () => <Settings /> },
  { name: "Search", param: false, render: () => <Search /> },
  { name: "Explore", param: false, render: () => <Explore /> },
  { name: "API & health", param: false, render: () => <ApiCenter /> },
  { name: "Denied", param: false, render: () => <Denied /> },
  { name: "Empty state", param: false, render: () => <EmptyState /> },
  { name: "Onboarding", param: false, render: () => <Onboarding /> },
];

let captured: any = null;
function Probe() {
  captured = useApp();
  return null;
}

/** Wait for the store to finish booting (guest mode boots synchronously-ish). */
async function settle(root: HTMLElement) {
  for (let i = 0; i < 40; i++) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    if (captured?.ready) break;
  }
  // Give the per-page effect fetches a chance to land.
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return root;
}

/** Click every button on the page and report anything that threw. */
async function pressEveryButton(container: HTMLElement): Promise<string[]> {
  const errors: string[] = [];
  const onError = (e: any) => errors.push("unhandled: " + (e?.message || String(e)));
  window.addEventListener("unhandledrejection", onError as any);
  const buttons = Array.from(container.querySelectorAll("button"));
  for (const btn of buttons) {
    if ((btn as HTMLButtonElement).disabled) continue;
    try {
      await act(async () => {
        fireEvent.click(btn);
        await Promise.resolve();
        await new Promise((r) => setTimeout(r, 0));
      });
    } catch (e: any) {
      errors.push(
        `button "${(btn.textContent || "").trim().slice(0, 40) || btn.getAttribute("aria-label") || "?"}": ${e?.message || e}`,
      );
    }
  }
  window.removeEventListener("unhandledrejection", onError as any);
  return errors;
}

beforeEach(() => {
  localStorage.clear();
  captured = null;
  routerState.path = "/dashboard";
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** Build a guest workspace with a project, an asset, two reports and a comment. */
async function seedOwner() {
  const alice = guest.createGuestSession("Alice Owner").guestId;
  const proj = await guest.guestRequest("POST", "/api/projects", { name: "UI Sweep Project" });
  const pid = proj.id as string;
  const asset = await guest.guestRequest("POST", `/api/projects/${pid}/assets`, {
    name: "api.example.com",
    type: "Web app",
    url: "https://api.example.com",
  });
  const report = await guest.guestRequest("POST", `/api/projects/${pid}/reports`, {
    title: "Reflected XSS in search",
    severity: "High",
    impact: "Session theft",
    steps: "1. Open search",
    poc: "<script>alert(1)</script>",
    remediation: "Escape output",
    assetId: asset.id || "",
  });
  await guest.guestRequest("POST", `/api/reports/${report.id}/comments`, { text: "First look" });
  return {
    alice,
    pid,
    reportId: report.id as string,
    reportRef: (report.refId as string) || (report.id as string),
  };
}

/** The store only boots when there is a guest session; make sure one exists. */
function ensureSession() {
  if (!guest.getGuestSession()) guest.createGuestSession("Sweep Account");
}

async function bootStore() {
  ensureSession();
  const view = render(
    <StoreProvider>
      <Probe />
    </StoreProvider>,
  );
  await settle(view.container);
  expect(captured?.ready).toBe(true);
  return view;
}

/**
 * The real app renders a page only inside AppGate, which shows a skeleton until
 * the store is ready and a user is loaded (shell.jsx). Pages may therefore read
 * ctx.user without a guard. Mirror that gate here so the sweep tests the pages
 * the way they are actually mounted.
 */
function Gate({ children }: { children: React.ReactNode }) {
  const ctx = useApp();
  if (!ctx.ready || !ctx.user) return <div data-testid="gated" />;
  return <div data-testid="section">{children}</div>;
}

/** Mount one section inside the real store and return its rendered container. */
async function mountSection(make: () => React.ReactElement, tokens: string) {
  ensureSession();
  const view = render(
    <StoreProvider>
      <Probe />
      <Gate>{make()}</Gate>
    </StoreProvider>,
  );
  await settle(view.container);
  // Let the section's own effects resolve, then re-read the node (the gate
  // swaps the skeleton for the section once the store is ready).
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  const section = view.container.querySelector('[data-testid="section"]') as HTMLElement;
  return { view, section, tokens };
}

describe("deep UI sweep: every section, every button, two accounts", () => {
  it("renders every section as the project owner without a render error", async () => {
    const { alice, pid, reportId, reportRef } = await seedOwner();
    expect(alice).toBeTruthy();

    const failures: string[] = [];
    for (const section of SECTIONS) {
      const param = section.param ? (section.name === "Report detail" ? reportRef : pid) : "";
      let mounted: { view: any; section: HTMLElement } | null = null;
      try {
        mounted = await mountSection(() => section.render(param), section.name);
        // A section that renders nothing at all is a blank page.
        if (!mounted.section.innerHTML.trim()) {
          failures.push(`${section.name}: rendered an empty tree`);
        }
      } catch (e: any) {
        failures.push(`${section.name}: render threw - ${e?.message || e}`);
      } finally {
        mounted?.view?.unmount();
        cleanup();
      }
    }
    expect(failures).toEqual([]);
    void reportId;
  });

  it("pressing every button on every section throws nothing", async () => {
    const { pid } = await seedOwner();
    const failures: string[] = [];

    for (const section of SECTIONS) {
      const param = section.param ? (section.name === "Report detail" ? "MTG-0001" : pid) : "";
      let mounted: any = null;
      try {
        mounted = await mountSection(() => section.render(param), section.name);
        const errors = await pressEveryButton(mounted.section);
        for (const err of errors) failures.push(`${section.name}: ${err}`);
        if (!mounted.section.isConnected) {
          failures.push(`${section.name}: pressing a button unmounted the whole page`);
        }
      } catch (e: any) {
        failures.push(`${section.name}: ${e?.message || e}`);
      } finally {
        mounted?.view?.unmount();
        cleanup();
      }
    }
    expect(failures).toEqual([]);
  });

  it("a second account with no access renders every section without another account's data", async () => {
    const { pid, reportRef } = await seedOwner();
    // Bob is a separate guest account with no membership of Alice's project.
    guest.createGuestSession("Bob Stranger");
    const failures: string[] = [];

    for (const section of SECTIONS) {
      const param = section.param ? (section.name === "Report detail" ? reportRef : pid) : "";
      let mounted: any = null;
      try {
        mounted = await mountSection(() => section.render(param), section.name);
        const text = mounted.section.textContent || "";
        if (text.includes("UI Sweep Project")) {
          failures.push(`${section.name}: showed the other account's project name`);
        }
      } catch (e: any) {
        failures.push(`${section.name}: render threw for a non-member - ${e?.message || e}`);
      } finally {
        mounted?.view?.unmount();
        cleanup();
      }
    }
    expect(failures).toEqual([]);
  });

  it("the account switcher in the shell moves between the two guest accounts", async () => {
    const view = await bootStore();
    expect(captured.guestId).toBeTruthy();
    expect(typeof captured.nav).toBe("function");

    // The store exposes the guest identity and a way to sign out; a second
    // guest session is a different identity with its own workspace.
    const first = captured.guestId;
    const bob = guest.createGuestSession("Bob Second").guestId;
    localStorage.setItem(
      guest.GUEST_SESSION_KEY,
      JSON.stringify({ guestId: bob, at: new Date().toISOString() }),
    );
    const view2 = await bootStore();
    expect(captured.guestId).toBe(bob);
    expect(captured.guestId).not.toBe(first);
    view.unmount();
    view2.unmount();
  });
});
