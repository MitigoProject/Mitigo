// First-run setup: three steps, profile first (required name), then appearance
// with violet recommended, then the first project with the storage explanation.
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
const routerState = vi.hoisted(() => ({ path: "/onboarding" }));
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
import { Onboarding } from "@/mitigo/pages/Auth.jsx";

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
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function mount() {
  if (!guest.getGuestSession()) guest.createGuestSession("New person");
  const view = render(
    <StoreProvider>
      <Probe />
      <Gate>
        <Onboarding />
      </Gate>
    </StoreProvider>,
  );
  await settle();
  return view;
}

beforeEach(() => {
  localStorage.clear();
  captured = null;
  routerState.path = "/onboarding";
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("first-run onboarding wizard", () => {
  it("starts on the profile step and blocks Next until a name is given", async () => {
    await mount();
    expect(screen.getByText("Your profile")).toBeTruthy();
    const steps = document.querySelectorAll(".onb-progress li");
    expect(steps.length).toBe(3);
    const next = screen.getByRole("button", { name: /Next: appearance/i }) as HTMLButtonElement;
    const name = screen.getByLabelText(/Full name/i) as HTMLInputElement;
    // the guest is seeded with the name given at sign-in, so Next already works;
    // clearing the name is what blocks the step.
    expect(name.value).toBe("New person");
    expect(next.disabled).toBe(false);
    fireEvent.change(name, { target: { value: "" } });
    expect(next.disabled).toBe(true);
    fireEvent.change(name, { target: { value: "Asha Rao" } });
    expect(next.disabled).toBe(false);
  });

  it("walks profile -> appearance -> project, and appearance offers the violet default", async () => {
    await mount();
    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Asha Rao" } });
    fireEvent.click(screen.getByRole("button", { name: /Next: appearance/i }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText(/How Mitigo looks/i)).toBeTruthy();
    expect(screen.getByText(/violet is the recommended default/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Violet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Light" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next: first project/i }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    // storage explanation and the drive-link alternative are on the project step
    expect(screen.getByText(/Attachments are stored on shared cloud storage/i)).toBeTruthy();
    expect(screen.getByText(/Paste a link instead/i)).toBeTruthy();
    expect(screen.getByText(/When storage is full/i)).toBeTruthy();
  });

  it("creates the first project and finishes onboarding", async () => {
    await mount();
    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Asha Rao" } });
    fireEvent.click(screen.getByRole("button", { name: /Next: appearance/i }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    fireEvent.click(screen.getByRole("button", { name: /Next: first project/i }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    fireEvent.change(screen.getByLabelText(/Project name/i), {
      target: { value: "Wizard project" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create project and start/i }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    await settle();
    expect(captured.user.onboarded).toBe(true);
    expect((captured.projects || []).some((p: any) => p.name === "Wizard project")).toBe(true);
  });
});
