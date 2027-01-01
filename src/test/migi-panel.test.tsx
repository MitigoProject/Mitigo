// Migi in the bottom-right corner: one button on every signed-in page, one
// panel with two tabs, no new endpoint and no database write.
//
// The panel is driven against the real guest request layer, so a broken route,
// a missing field or a handler that throws while rendering shows up here the
// way it would for a user. What is pinned:
//   * the button is on every signed-in page and NOT on the public pages;
//   * it opens the panel, closes on the button, on Escape and on the scrim;
//   * "Ask about the guide" answers, and says so plainly when no provider is
//     configured (the docs-only path, which needs no key);
//   * "Write a report" returns fields, and the title is left out unless the
//     reporter ticks the box - the panel cannot see a title that already
//     exists on a form, so it must not pretend to;
//   * the panel adds no write: no report is created or changed by anything here.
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

const routerState = vi.hoisted(() => ({ path: "/dashboard" }));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: ({ select }: any) => select({ location: { pathname: routerState.path } }),
  Outlet: () => <div data-testid="outlet" />,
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
vi.mock("@/mitigo/auth-ui.jsx", () => ({ Skeleton: () => null, Retry: () => null }));

import StoreProvider from "@/mitigo/store.jsx";
import * as guest from "@/mitigo/guest.js";
import { Shell } from "@/mitigo/shell.jsx";
import { MIGI_NAME } from "@/mitigo/ai-guard.js";

const fab = () => document.querySelector(".migi-fab") as HTMLButtonElement | null;
const panel = () => document.getElementById("migi-panel") as HTMLElement | null;

/** Wait for a condition to hold across the guest layer's async round trips.
 *  The guide answer imports the shipped docs on first use, so the first call
 *  can take a few hundred milliseconds; poll rather than guess a sleep. */
async function waitFor(cond: () => boolean, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    if (cond()) return true;
  }
  return false;
}

async function tick(rounds = 25) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

async function settle() {
  for (let i = 0; i < 40; i++) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
    if (document.querySelector(".migi-fab")) break;
  }
}

async function mount(path = "/dashboard") {
  routerState.path = path;
  window.history.replaceState(null, "", path);
  if (!guest.getGuestSession()) guest.createGuestSession("Migi panel tester");
  const view = render(
    <StoreProvider>
      <Shell />
    </StoreProvider>,
  );
  await settle();
  return view;
}

const open = async () => {
  fireEvent.click(fab()!);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  routerState.path = "/dashboard";
});
afterEach(cleanup);

describe("Migi in the bottom-right corner", () => {
  it("is on a signed-in page and labelled with the assistant's name", async () => {
    await mount("/dashboard");
    const btn = fab();
    expect(btn).toBeTruthy();
    expect(btn!.getAttribute("aria-label")).toContain(MIGI_NAME);
    expect(btn!.getAttribute("aria-expanded")).toBe("false");
    expect(panel()!.className).not.toContain("on");
  });

  it("is not on a public page", async () => {
    await mount("/login");
    expect(fab()).toBeNull();
    expect(panel()).toBeNull();
  });

  it("opens on click, and closes on Escape and on the scrim", async () => {
    await mount();
    await open();
    expect(fab()!.getAttribute("aria-expanded")).toBe("true");
    expect(panel()!.className).toContain("on");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel()!.className).not.toContain("on");
    await open();
    fireEvent.click(document.querySelector(".migi-scrim")!);
    expect(panel()!.className).not.toContain("on");
  });

  it("answers a guide question, and says so when no provider is configured", async () => {
    await mount();
    await open();
    const input = panel()!.querySelector('input[aria-label="Your question"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "restore a deleted project" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask Migi/i }));
    await waitFor(() => !!panel()!.querySelector(".migi-answer"));
    const answer = panel()!.querySelector(".migi-answer");
    expect(answer).toBeTruthy();
    // Guest mode has no provider key, so the answer is the matching guide
    // topics and it says so rather than pretending a model wrote it.
    expect(answer!.textContent).toMatch(/guide/i);
    expect(answer!.textContent).toMatch(/not configured|no provider call/i);
  });

  it("drafts report fields from a pasted proof of concept without touching a report", async () => {
    await mount();
    const before = JSON.stringify(await guest.guestRequest("GET", "/api/state", {}));
    await open();
    fireEvent.click(screen.getByRole("tab", { name: /Write a report/i }));
    const area = panel()!.querySelector("textarea") as HTMLTextAreaElement;
    fireEvent.change(area, {
      target: {
        value:
          "An IDOR on GET /api/orders/:id - any signed-in user can read another tenant's order by changing the id",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ask Migi to write it/i }));
    await waitFor(() => !!panel()!.querySelector('[role="alert"]'));
    // No key in guest mode: the plain refusal message, no draft, no crash.
    const alert = panel()!.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert!.textContent).toMatch(/not configured|key/i);
    expect(panel()!.querySelector(".migi-answer")).toBeNull();
    // Nothing here writes: the guest state is exactly what it was.
    const after = JSON.stringify(await guest.guestRequest("GET", "/api/state", {}));
    expect(after).toBe(before);
  });

  it("keeps the title out of a copied draft unless the reporter ticks the box", async () => {
    const { MigiPanel } = await import("@/mitigo/ai-cards.jsx");
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t: string) => void copied.push(t) },
      configurable: true,
    });
    const post = vi.spyOn(guest, "guestRequest").mockImplementation(async (m, p, b) => {
      if (m === "POST" && p === "/api/ai/report")
        return {
          ok: true,
          provider: "Groq",
          model: "m",
          draft: { title: "Model title", impact: "Tenant data exposed" },
          filled: ["title", "impact"],
          fill: { title: "Model title", impact: "Tenant data exposed" },
          proposals: [],
        };
      if (m === "GET" && p === "/api/ai/status")
        return { ok: true, configured: true, providers: [] };
      return { ok: true };
    });
    routerState.path = "/dashboard";
    if (!guest.getGuestSession()) guest.createGuestSession("Migi copy tester");
    const onToggle = vi.fn();
    render(
      <StoreProvider>
        <MigiPanel open onToggle={onToggle} page="dashboard" />
      </StoreProvider>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    fireEvent.click(screen.getByRole("tab", { name: /Write a report/i }));
    fireEvent.change(panel()!.querySelector("textarea")!, { target: { value: "an idor" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask Migi to write it/i }));
    await waitFor(() => !!panel()!.querySelector(".migi-answer"));
    fireEvent.click(screen.getByRole("button", { name: /Copy fields/i }));
    expect(copied[0]).toContain("impact: Tenant data exposed");
    expect(copied[0]).not.toContain("Model title");
    // Tick the box and the title is included, as the reporter asked.
    fireEvent.click(panel()!.querySelector('input[aria-label="Include the suggested title"]')!);
    fireEvent.click(screen.getByRole("button", { name: /Copy fields/i }));
    expect(copied[1]).toContain("title: Model title");
    post.mockRestore();
  });
});
