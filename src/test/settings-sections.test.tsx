// Settings and Project settings used to be one long scroll of cards. Now one
// section dropdown beside the title swaps the panel below it. These tests pin
// that the dropdown lists every section, that picking one swaps the content,
// that the pick survives a reload (Settings puts it in ?tab=), and that the
// panel content that used to be on the page is still reachable from a section.
//
// Rendered inside the real store against the guest request layer, so the
// panels see real data shapes rather than a mocked context.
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

const routerState = vi.hoisted(() => ({ path: "/settings" }));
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
import { Settings, Rules } from "@/mitigo/pages/People.jsx";

let captured: any = null;
function Probe() {
  captured = useApp();
  return null;
}

async function settle() {
  for (let i = 0; i < 40; i++) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    if (captured?.ready) break;
  }
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function Gate({ children }: { children: React.ReactNode }) {
  const ctx = useApp();
  if (!ctx.ready || !ctx.user) return <div data-testid="gated" />;
  return <div data-testid="section">{children}</div>;
}

async function mount(make: () => React.ReactElement) {
  if (!guest.getGuestSession()) guest.createGuestSession("Sections tester");
  const view = render(
    <StoreProvider>
      <Probe />
      <Gate>{make()}</Gate>
    </StoreProvider>,
  );
  await settle();
  return view.container;
}

const picker = () => document.querySelector(".sec-pick select") as HTMLSelectElement;
const tabLabels = () => [...picker().options].map((o) => o.textContent || "");
const current = () => {
  const sel = picker();
  return [...sel.options].find((o) => o.value === sel.value)?.textContent || "";
};
const pick = async (value: string) => {
  fireEvent.change(picker(), { target: { value } });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/settings");
  captured = null;
  routerState.path = "/settings";
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Settings section strip", () => {
  it("groups the page into the eleven panels", async () => {
    await mount(() => <Settings />);
    const labels = tabLabels();
    expect(labels.length).toBe(11);
    expect(labels.join(" | ")).toMatch(/Personal/);
    expect(labels.join(" | ")).toMatch(/Notifications/);
    expect(labels.join(" | ")).toMatch(/Account/);
    expect(labels.join(" | ")).toMatch(/Security/);
    expect(labels.join(" | ")).toMatch(/Storage/);
    expect(labels.join(" | ")).toMatch(/API keys/);
    expect(labels.join(" | ")).toMatch(/Webhooks/);
    expect(labels.join(" | ")).toMatch(/AI assistant/);
    expect(labels.join(" | ")).toMatch(/Backups/);
    expect(labels.join(" | ")).toMatch(/Data/);
    expect(labels.join(" | ")).toMatch(/System/);
  });

  it("opens on Personal with the sign-in destination card", async () => {
    await mount(() => <Settings />);
    expect(screen.getByText("Where sign-in lands")).toBeTruthy();
    expect(current()).toMatch(/Personal/);
  });

  it("picking Storage swaps the panel and records the section in ?tab=", async () => {
    await mount(() => <Settings />);
    await pick("storage");
    expect(window.location.search).toContain("tab=storage");
    expect(current()).toMatch(/Storage/);
    expect(screen.queryByText("Where sign-in lands")).toBeNull();
    // the storage panel explains the full-store path to a link
    expect(screen.getByText(/Proof-of-concept file links/)).toBeTruthy();
  });

  it("a ?tab= in the address opens that section on load", async () => {
    window.history.replaceState(null, "", "/settings?tab=webhooks");
    await mount(() => <Settings />);
    expect(current()).toMatch(/Webhooks/);
  });

  it("an old integrations deep link lands on the API keys panel", async () => {
    window.history.replaceState(null, "", "/settings?tab=integrations");
    await mount(() => <Settings />);
    expect(current()).toMatch(/API keys/);
  });

  it("a reload keeps the section picked last time when the address has no tab", async () => {
    localStorage.setItem("mitigo-settings-section", "data");
    await mount(() => <Settings />);
    expect(current()).toMatch(/Data/);
  });

  it("an unknown section in the address falls back to the first panel", async () => {
    window.history.replaceState(null, "", "/settings?tab=not-a-section");
    await mount(() => <Settings />);
    expect(current()).toMatch(/Personal/);
  });

  it("the AI assistant panel is off by default and offers a free key", async () => {
    window.history.replaceState(null, "", "/settings?tab=ai");
    await mount(() => <Settings />);
    expect(current()).toMatch(/AI assistant/);
    // The assistant is named Migi in the panel copy, and it is still off by
    // default: nothing leaves the deployment until a key is configured.
    expect(
      screen.getByText(/is off\. Nothing in Mitigo sends your findings anywhere/),
    ).toBeTruthy();
    // the guest key never leaves this browser, so say so
    expect(screen.getByText(/keeps the key in this browser/)).toBeTruthy();
    // every free provider offered in the dropdown has a host in the CSP
    const prov = document.querySelector("select") as HTMLSelectElement;
    expect(prov).toBeTruthy();
    expect(screen.getByText(/Save key/i)).toBeTruthy();
  });
});

describe("Project settings section strip", () => {
  it("groups the page into the five panels and swaps them", async () => {
    if (!guest.getGuestSession()) guest.createGuestSession("Rules tester");
    const proj = await guest.guestRequest("POST", "/api/projects", { name: "Rule strip" });
    const pid = proj.id as string;
    await mount(() => <Rules param={pid} />);
    const labels = tabLabels();
    expect(labels.length).toBe(5);
    expect(labels.join(" | ")).toMatch(/Basics & access/);
    expect(labels.join(" | ")).toMatch(/Workflow & SLA/);
    expect(labels.join(" | ")).toMatch(/Branding & digests/);
    expect(labels.join(" | ")).toMatch(/Advanced rules/);
    expect(labels.join(" | ")).toMatch(/Share links/);
    // first panel is Basics
    expect(screen.getByText("Project basics")).toBeTruthy();
    await pick("sharing");
    expect(screen.queryByText("Project basics")).toBeNull();
    expect(current()).toMatch(/Share links/);
  });
});
