// Migi in the corner: a chat drawer that slides in from the right (up from the
// bottom on a phone), with one box and no mode switch.
//
// The drawer is driven against the real guest request layer, so a broken route,
// a missing field or a handler that throws while rendering shows up here the
// way it would for a user. What is pinned:
//   * the button is on every signed-in page and NOT on the public pages;
//   * the drawer opens, greets with "How can I help", and closes on Escape and
//     on the scrim;
//   * a question goes to the guide (/api/docs/ask) and a pasted proof of
//     concept goes to the report drafter (/api/ai/report);
//   * with no provider key the guide answer still comes back (docs-only) and a
//     pasted brief is refused with a plain message, with the workspace state
//     byte-identical afterwards - nothing here writes;
//   * the title stays out of a copied draft unless the reporter ticks the box.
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
/** Optional per-test override for the guest request layer; anything it does
 *  not answer falls through to the real guest layer. */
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
import { looksLikeQuestion } from "@/mitigo/ai-cards.jsx";
import { MIGI_NAME } from "@/mitigo/ai-guard.js";

const fab = () => document.querySelector(".migi-fab") as HTMLButtonElement | null;
const drawer = () => document.getElementById("migi-panel") as HTMLElement | null;
const dock = () => drawer()!.querySelector("textarea") as HTMLTextAreaElement;

/** Poll for a condition across the guest layer's async round trips. The guide
 *  answer imports the shipped docs on first use, so the first call can take a
 *  few hundred milliseconds. */
async function waitFor(cond: () => boolean, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    if (cond()) return true;
  }
  return false;
}

async function mount(path = "/dashboard") {
  routerState.path = path;
  window.history.replaceState(null, "", path);
  if (!guest.getGuestSession()) guest.createGuestSession("Migi chat tester");
  const view = render(
    <StoreProvider>
      <Shell />
    </StoreProvider>,
  );
  await waitFor(() => !!fab());
  return view;
}

const open = async () => {
  fireEvent.click(fab()!);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

/** Type a message into the composer and send it. */
const say = async (text: string) => {
  fireEvent.change(dock(), { target: { value: text } });
  fireEvent.submit(dock().closest("form")!);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

const bubbles = () => [...drawer()!.querySelectorAll(".migi-msg")];
const replies = () =>
  bubbles().filter((b) => b.classList.contains("migi") && !b.classList.contains("typing"));
const lastMigi = () => replies().pop();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  routerState.path = "/dashboard";
});
afterEach(cleanup);

describe("Migi in the corner", () => {
  it("is on a signed-in page and labelled with the assistant's name", async () => {
    await mount("/dashboard");
    const btn = fab();
    expect(btn).toBeTruthy();
    expect(btn!.getAttribute("aria-label")).toContain(MIGI_NAME);
    expect(btn!.getAttribute("aria-expanded")).toBe("false");
    expect(drawer()!.className).not.toContain("on");
  });

  it("is not on a public page", async () => {
    await mount("/login");
    expect(fab()).toBeNull();
    expect(drawer()).toBeNull();
  });

  it("slides in as a drawer and opens on a greeting with starter questions", async () => {
    await mount();
    await open();
    expect(fab()!.getAttribute("aria-expanded")).toBe("true");
    expect(drawer()!.className).toContain("on");
    expect(drawer()!.getAttribute("role")).toBe("dialog");
    expect(drawer()!.querySelector(".migi-greet")!.textContent).toMatch(/How can I help/i);
    const chips = [...drawer()!.querySelectorAll(".migi-chip")];
    expect(chips.length).toBeGreaterThanOrEqual(3);
    expect(chips.map((c) => c.textContent).join(" ")).toMatch(/\?/);
  });

  it("closes on Escape and on a tap outside it", async () => {
    await mount();
    await open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(drawer()!.className).not.toContain("on");
    await open();
    fireEvent.click(document.querySelector(".migi-scrim")!);
    expect(drawer()!.className).not.toContain("on");
  });

  it("answers a guide question, and says so when no provider is configured", async () => {
    await mount();
    await open();
    await say("how do I restore a deleted project?");
    await waitFor(() => !!lastMigi());
    const reply = lastMigi()!;
    // The question is echoed as the reporter's own bubble, then answered.
    expect(bubbles()[0].textContent).toContain("restore a deleted project");
    expect(reply.textContent).toMatch(/Mitigo|guide|topic/i);
    // Guest mode has no provider key: the answer is the matching guide topics
    // and it says so rather than pretending a model wrote it.
    expect(reply.textContent).toMatch(/not configured|no provider call/i);
  });

  it("treats a pasted proof of concept as a brief and refuses it with no key, writing nothing", async () => {
    await mount();
    const before = JSON.stringify(await guest.guestRequest("GET", "/api/state", {}));
    await open();
    await say(
      "An IDOR on GET /api/orders/:id - any signed-in user can read another tenant's order by changing the id",
    );
    await waitFor(() => !!lastMigi());
    const reply = lastMigi()!;
    const alert = reply.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert!.textContent).toMatch(/not configured|key/i);
    // Nothing here writes: the guest state is exactly what it was.
    const after = JSON.stringify(await guest.guestRequest("GET", "/api/state", {}));
    expect(after).toBe(before);
  });

  it("keeps the title out of a copied draft unless the reporter ticks the box", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t: string) => void copied.push(t) },
      configurable: true,
    });
    // Answer only the two AI calls; everything else still goes through the real
    // guest layer, so the workspace boots and the drawer behaves as it would.
    const realReq = guest.guestRequest.bind(guest);
    const spy = vi.spyOn(guest, "guestRequest").mockImplementation(async (m, p, b) => {
      if (m === "POST" && p === "/api/ai/report")
        return {
          ok: true,
          provider: "Groq",
          model: "m",
          fill: { title: "Model title", impact: "Tenant data exposed" },
          proposals: [],
        };
      if (m === "GET" && p === "/api/ai/status")
        return { ok: true, configured: true, providers: [] };
      return realReq(m, p, b);
    });
    await mount();
    await open();
    await say("an idor on the orders endpoint, any tenant can read another");
    await waitFor(() => !!drawer()!.querySelector(".migi-copy"));
    fireEvent.click(drawer()!.querySelector(".migi-copy")!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(copied[0]).toContain("impact: Tenant data exposed");
    expect(copied[0]).not.toContain("Model title");
    // Tick the box and the title is included, as the reporter asked.
    fireEvent.click(drawer()!.querySelector('input[aria-label="Include the suggested title"]')!);
    fireEvent.click(drawer()!.querySelector(".migi-copy")!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(copied[1]).toContain("title: Model title");
    spy.mockRestore();
  });
});

describe("one box, two jobs", () => {
  it("reads a question as a question and a paste as a brief", () => {
    expect(looksLikeQuestion("How do I restore a deleted project?")).toBe(true);
    expect(looksLikeQuestion("where are backups kept")).toBe(true);
    expect(looksLikeQuestion("can a viewer edit a report?")).toBe(true);
    expect(looksLikeQuestion("explain the retest queue")).toBe(true);
    expect(looksLikeQuestion("An IDOR on GET /api/orders/:id")).toBe(false);
    expect(looksLikeQuestion("GET /api/orders/1 HTTP/1.1\nHost: target")).toBe(false);
    expect(looksLikeQuestion("curl -X POST /api/login -d 'user=a'")).toBe(false);
    expect(looksLikeQuestion("")).toBe(false);
  });
});
