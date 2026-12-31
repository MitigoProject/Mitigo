import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({}),
      signInWithOAuth: async () => ({ error: null }),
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
  useRouterState: ({ select }: any) => select({ location: { pathname: "/login", href: "/login" } }),
  Outlet: () => null,
}));

import StoreProvider from "../mitigo/store.jsx";
import { LoginPage } from "../mitigo/auth-ui.jsx";

const renderLogin = () =>
  render(
    <StoreProvider>
      <LoginPage next="" />
    </StoreProvider>,
  );

const stubProviders = (body: unknown) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).includes("/api/auth/providers")) {
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "not mocked" }), { status: 404 });
    }),
  );
};

describe("login page only offers sign-in methods the project enables", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows no OAuth buttons when the project has only email enabled", async () => {
    stubProviders({
      email: true,
      google: false,
      microsoft: false,
      passkeys: false,
      codeFlow: true,
    });
    renderLogin();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Continue with Google/ })).toBeNull(),
    );
    expect(screen.queryByRole("button", { name: /Continue with Microsoft/ })).toBeNull();
    // the email path is still there
    expect(screen.getByRole("button", { name: /Email me a code/i })).toBeTruthy();
  });

  it("offers only the magic link when the project cannot email codes", async () => {
    stubProviders({
      email: true,
      google: false,
      microsoft: false,
      passkeys: false,
      codeFlow: false,
    });
    renderLogin();
    // wait for the provider probe to land before asserting on the email buttons
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Email me a sign-in link/i })).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: /Email me a code/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /sign-in link instead/i })).toBeNull();
  });

  it("falls back to the magic link alone when the provider probe is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Email me a sign-in link/i })).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: /Email me a code/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Continue with Google/ })).toBeNull();
  });

  it("shows Google when the project enables it, and hides Microsoft", async () => {
    stubProviders({ email: true, google: true, microsoft: false, passkeys: false });
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: /Continue with Microsoft/ })).toBeNull();
  });

  it("shows both when both are enabled", async () => {
    stubProviders({ email: true, google: true, microsoft: true, passkeys: false });
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: /Continue with Microsoft/ })).toBeTruthy();
  });

  it("renders any provider the project enables, from the oauth list", async () => {
    stubProviders({
      email: true,
      oauth: ["google", "github", "gitlab", "apple", "linkedin"],
      passkeys: false,
      codeFlow: true,
    });
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Continue with GitHub/ })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: /Continue with GitLab/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue with Apple/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue with LinkedIn/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy();
    // providers the project did not enable stay hidden
    expect(screen.queryByRole("button", { name: /Continue with Microsoft/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Continue with Discord/ })).toBeNull();
  });

  it("renders a real GitHub logo (SVG), not a letter badge", async () => {
    stubProviders({ email: true, oauth: ["github"], passkeys: false });
    renderLogin();
    const btn = await waitFor(() => screen.getByRole("button", { name: /Continue with GitHub/ }));
    const svg = btn.querySelector("svg");
    expect(svg).toBeTruthy();
    expect(btn.textContent).not.toMatch(/^G\s*Continue with GitHub$/);
  });

  it("recommends Google or GitHub above the provider buttons", async () => {
    stubProviders({ email: true, oauth: ["google", "github"], passkeys: false });
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Continue with GitHub/ })).toBeTruthy(),
    );
    expect(document.querySelector(".auth-reco")?.textContent).toMatch(
      /Recommended:.*Google or GitHub/,
    );
  });

  it("names only the recommended providers that are enabled", async () => {
    stubProviders({ email: true, oauth: ["google"], passkeys: false });
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy(),
    );
    const hint = document.querySelector(".auth-reco")?.textContent || "";
    expect(hint).toMatch(/Google/);
    expect(hint).not.toMatch(/GitHub/);
  });

  it("shows the guest card, disables adding a fourth, and keeps the cap out of the copy", async () => {
    stubProviders({ email: true, oauth: ["google"], passkeys: false });
    const { createGuestSession, clearGuestSession } = await import("../mitigo/guest.js");
    createGuestSession("One");
    createGuestSession("Two");
    createGuestSession("Three");
    clearGuestSession(); // stay on the login page: the accounts exist, none is active
    renderLogin();
    const addBtn = await waitFor(() =>
      screen.getByRole("button", { name: /Guest workspace allowance reached/ }),
    );
    expect((addBtn as HTMLButtonElement).disabled).toBe(true);
    // The cap belongs in docs: the login page never prints it.
    const card = document.querySelector(".guest-box")?.textContent || "";
    expect(card).not.toMatch(/\b3\b/);
    expect(card).not.toMatch(/3\/3/);
    expect(card).not.toMatch(/limit reached \(/);
  });

  it("keeps the guest copy short: no long paragraph about where data lives", async () => {
    stubProviders({ email: true, oauth: ["google"], passkeys: false });
    renderLogin();
    await waitFor(() => expect(screen.getByText(/Just looking around\?/)).toBeTruthy());
    expect(
      screen.queryByText(/stored entirely in this browser's local storage - projects, reports/i),
    ).toBeNull();
  });

  it("falls back to the per-provider booleans when oauth is absent", async () => {
    stubProviders({ email: true, google: true, github: true, passkeys: false });
    renderLogin();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Continue with GitHub/ })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy();
  });
});
