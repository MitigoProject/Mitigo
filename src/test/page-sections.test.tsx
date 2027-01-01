// Analytics, Explore and API & health used to be one long wall of cards. Each
// now has a strip of section buttons at the top and shows one section at a
// time. These tests pin that the strips exist and that picking a button swaps
// the content instead of stacking every card on one page.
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
const routerState = vi.hoisted(() => ({ path: "/analytics" }));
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
import { Analytics } from "@/mitigo/pages/Dash.jsx";
import { Explore } from "@/mitigo/pages/Explore.jsx";
import { ApiCenter } from "@/mitigo/pages/ApiCenter.jsx";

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
async function mount(make: () => React.ReactElement) {
  if (!guest.getGuestSession()) guest.createGuestSession("Section tester");
  const view = render(
    <StoreProvider>
      <Probe />
      <Gate>{make()}</Gate>
    </StoreProvider>,
  );
  await settle();
  return view.container;
}
const strip = () => [...document.querySelectorAll(".page-tab")].map((el) => el.textContent);

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  captured = null;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Analytics section strip", () => {
  it("splits the page into four panels instead of one long grid", async () => {
    await mount(() => <Analytics />);
    const labels = strip();
    expect(labels.length).toBe(4);
    expect(labels.join(" | ")).toMatch(/Overview/);
    expect(labels.join(" | ")).toMatch(/Trends/);
    expect(labels.join(" | ")).toMatch(/Breakdown/);
    expect(labels.join(" | ")).toMatch(/Quality/);
  });

  it("picking Trends replaces the overview cards", async () => {
    await mount(() => <Analytics />);
    expect(screen.getByText("Time to fix")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Trends" }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByText("Time to fix")).toBeNull();
    expect(screen.getByText(/Mean time to close by month/)).toBeTruthy();
    expect(window.location.search).toContain("tab=trends");
  });
});

describe("Explore section strip", () => {
  it("groups posture, CVE lookup, recent CVEs, connectors and limits", async () => {
    await mount(() => <Explore />);
    const labels = strip();
    expect(labels.length).toBe(5);
    expect(labels.join(" | ")).toMatch(/Workspace posture/);
    expect(labels.join(" | ")).toMatch(/CVE lookup/);
    expect(labels.join(" | ")).toMatch(/Recent vulnerabilities/);
    expect(labels.join(" | ")).toMatch(/Connectors/);
    expect(labels.join(" | ")).toMatch(/Rate limiting/);
  });

  it("shows one section at a time", async () => {
    await mount(() => <Explore />);
    expect(screen.getAllByText("Workspace posture").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Look up a CVE/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /CVE lookup/ }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText(/Look up a CVE/)).toBeTruthy();
    expect(screen.queryByText("Assets with stored credentials")).toBeNull();
  });
});

describe("API & health section strip", () => {
  it("splits health, keys, backups, public API, playground and examples", async () => {
    await mount(() => <ApiCenter />);
    const labels = strip();
    expect(labels.length).toBe(6);
    expect(labels.join(" | ")).toMatch(/Service health/);
    expect(labels.join(" | ")).toMatch(/API keys/);
    expect(labels.join(" | ")).toMatch(/Backup destinations/);
    expect(labels.join(" | ")).toMatch(/Public API/);
    expect(labels.join(" | ")).toMatch(/API playground/);
    expect(labels.join(" | ")).toMatch(/Examples/);
  });

  it("opens on Service health and swaps to Public API", async () => {
    await mount(() => <ApiCenter />);
    expect(screen.getAllByText("Service health").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Public API" }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText(/no key required, rate limited per IP/)).toBeTruthy();
    expect(screen.queryByText(/Bars show the last 30 probes/)).toBeNull();
  });
});
