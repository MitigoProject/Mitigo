// Projects used to have no way to be removed from the app at all: the list
// only offered "Open". Now the Projects page is a flat row list with a Delete
// action for the project's Owner and a Trash view that restores it, backed by
// DELETE /api/projects/:pid and POST /api/projects/:pid/restore (soft delete -
// the row and all its children stay in the database).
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
const routerState = vi.hoisted(() => ({ path: "/projects" }));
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
import { Projects } from "@/mitigo/pages/Work.jsx";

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
async function mount() {
  if (!guest.getGuestSession()) guest.createGuestSession("Trash tester");
  const view = render(
    <StoreProvider>
      <Probe />
      <Gate>
        <Projects />
      </Gate>
    </StoreProvider>,
  );
  await settle();
  return view;
}

beforeEach(() => {
  localStorage.clear();
  captured = null;
  routerState.path = "/projects";
  // the page asks for confirmation before trashing a project
  vi.stubGlobal("confirm", () => true);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("Projects row list and trash", () => {
  it("renders projects as flat rows, not cards, with a Delete action for the owner", async () => {
    if (!guest.getGuestSession()) guest.createGuestSession("Trash tester");
    await guest.guestRequest("POST", "/api/projects", { name: "Row project" });
    await mount();
    expect(document.querySelector(".proj-list")).toBeTruthy();
    expect(document.querySelector(".proj-card")).toBeNull();
    expect(screen.getByText("Row project")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Delete/ })).toBeTruthy();
  });

  it("deleting moves the project to the trash view and restoring brings it back", async () => {
    if (!guest.getGuestSession()) guest.createGuestSession("Trash tester");
    await guest.guestRequest("POST", "/api/projects", { name: "Trash me" });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    await settle();
    expect(screen.queryByText("Trash me")).toBeNull();
    // the trash toggle now shows the count and opens the trashed project
    const toggle = screen.getByRole("button", { name: /Trash \(1\)/ });
    fireEvent.click(toggle);
    await settle();
    expect(screen.getByText("Trash me")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Restore/ }));
    await settle();
    expect(captured.projects.find((p: any) => p.name === "Trash me").deletedAt).toBeFalsy();
  });
});
