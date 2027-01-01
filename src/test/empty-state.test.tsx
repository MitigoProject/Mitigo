// Empty states and page headings are where the app used to look like a
// generated template: a centred, bordered "hero" panel with a lime glyph chip
// above the title, plus a second copy of the action already sitting in the page
// header. Reviewers called it a "box card" and the icons "ai slop". These tests
// pin the flat replacement so the hero pattern cannot creep back in.
import React from "react";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: ({ select }: any) => select({ location: { pathname: "/projects" } }),
  Outlet: () => null,
  Link: ({ children, ...rest }: any) => <a {...rest}>{children}</a>,
  createFileRoute: () => (opts: any) => opts,
}));

vi.mock("@/mitigo/store.jsx", async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, useApp: () => ({ nav: vi.fn(), route: { page: "projects" } }) };
});

import { Empty, Head } from "@/mitigo/comps.jsx";

const ROOT = process.cwd();

async function css() {
  return readFile(resolve(ROOT, "src/styles.css"), "utf8");
}

/** Drop comments so the old rules quoted in a comment never count as present. */
function stripComments(text: string) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

afterEach(cleanup);

describe("empty state", () => {
  it("renders a flat note and one action - no boxed card, no glyph chip", () => {
    const { container } = render(<Empty title="No projects yet" note="Create one." cta="Open" />);
    expect(container.querySelector(".empty")).toBeTruthy();
    expect(container.querySelector(".card")).toBeNull();
    expect(container.querySelector(".empty-card")).toBeNull();
    expect(container.querySelector(".empty-hero")).toBeNull();
    expect(container.querySelector(".empty-ic")).toBeNull();
    // No decorative svg glyph inside the empty state.
    expect(container.querySelector("svg")).toBeNull();
    expect(container.textContent).toContain("No projects yet");
    expect(container.textContent).toContain("Create one.");
  });

  it("omits the button entirely when there is no next step", () => {
    const { container } = render(
      <Empty title="Nothing in the trash" note="Deleted projects land here." />,
    );
    expect(container.querySelector("button")).toBeNull();
  });

  it("is left-aligned and flat in CSS, not a centred hero panel", async () => {
    const clean = stripComments(await css());
    expect(clean).not.toMatch(/\.empty-hero\s*\{/);
    expect(clean).not.toMatch(/\.empty-ic\s*\{/);
    expect(clean).not.toMatch(/\.empty-card\s*\{/);
    const block = clean.match(/\.empty\s*\{[^}]*\}/);
    expect(block, "a .empty rule must exist").toBeTruthy();
    expect(block![0]).toMatch(/align-items:\s*flex-start/);
    expect(block![0]).not.toMatch(/text-align:\s*center/);
    expect(block![0]).not.toMatch(/border:/);
  });
});

describe("page heading", () => {
  it("renders the title and muted count with no decorative glyph", () => {
    const { container } = render(<Head title="Projects" muted="2 active" />);
    const h1 = container.querySelector("h1")!;
    expect(h1.textContent).toContain("Projects");
    expect(h1.textContent).toContain("2 active");
    expect(h1.querySelector("svg")).toBeNull();
    expect(h1.querySelector(".head-ic")).toBeNull();
  });

  it("no longer styles a lime glyph beside the title", async () => {
    const clean = stripComments(await css());
    expect(clean).not.toMatch(/\.head-ic\s*\{/);
  });
});
