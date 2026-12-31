import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// jsdom gaps used by auth/comps modules
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })) as any;
}
(globalThis as any).IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const hoisted = vi.hoisted(() => ({ path: "/login" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({}),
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
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: ({ select }: any) => select({ location: { pathname: hoisted.path } }),
  Outlet: () => null,
}));

import StoreProvider, { useApp } from "../mitigo/store.jsx";
import { LoginPage } from "../mitigo/auth-ui.jsx";

let captured: any = null;
function Probe() {
  captured = useApp();
  return (
    <div data-testid="probe">
      {captured.ready ? "ready" : "booting"}|{captured.user ? captured.user.id : "anon"}|
      {captured.bootError || "ok"}|{captured.toast?.msg || ""}
    </div>
  );
}
const renderFlow = () =>
  render(
    <StoreProvider>
      <Probe />
      <LoginPage />
    </StoreProvider>,
  );
const probeText = () => screen.getByTestId("probe").textContent || "";

describe("guest flow (browser render)", () => {
  beforeEach(() => {
    hoisted.path = "/login";
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("happy path: Continue as guest boots a guest workspace", async () => {
    renderFlow();
    await waitFor(() => expect(probeText()).toContain("ready|anon|ok"));
    fireEvent.click(screen.getByRole("button", { name: "Continue as guest" }));
    await waitFor(() => expect(probeText()).toMatch(/ready\|GUEST-/));
  });

  it("storage reads throwing cannot black-screen boot", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    renderFlow();
    await waitFor(() => expect(probeText()).toContain("ready"));
    expect(screen.getByRole("button", { name: "Continue as guest" })).toBeTruthy();
  });

  it("storage writes throwing surface an error and reset the button", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    renderFlow();
    await waitFor(() => expect(probeText()).toContain("ready|anon"));
    fireEvent.click(screen.getByRole("button", { name: "Continue as guest" }));
    await waitFor(() => expect(probeText().toLowerCase()).toContain("storage"));
    expect(screen.getByRole("button", { name: "Continue as guest" })).toBeTruthy();
  });
});
