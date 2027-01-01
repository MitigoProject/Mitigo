// Mobile and tablet support: the sidebar is desktop-only, the sheet/drawer is
// the phone navigation, and the page must never create a sideways scroll.
//
// These tests parse src/styles.css because jsdom does not apply media queries
// or computed layout - the source text is the truth we can assert on. The
// cascade regression they pin down (a late `.side-nav { display: flex }`
// re-showing the 232px sidebar on a phone, so the drawer AND the sidebar were
// on screen at once) is exactly the kind of bug a later block can reintroduce.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

async function css() {
  return readFile(resolve(ROOT, "src/styles.css"), "utf8");
}

/** Drop comments so evidence of the old block in a comment never counts. */
function stripComments(text: string) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** All top-level `.side-nav { ... }` declaration blocks (outside media queries). */
function sideNavTopLevelRules(text: string) {
  const clean = stripComments(text);
  const out: string[] = [];
  // Walk the file tracking media-query depth so nested rules are ignored.
  let i = 0;
  const rules: { body: string; inMedia: boolean }[] = [];
  while (i < clean.length) {
    const open = clean.indexOf("{", i);
    if (open < 0) break;
    const prelude = clean.slice(i, open).trim();
    // Find the matching close brace for this block.
    let depth = 1;
    let j = open + 1;
    while (j < clean.length && depth > 0) {
      if (clean[j] === "{") depth++;
      else if (clean[j] === "}") depth--;
      j++;
    }
    const body = clean.slice(open + 1, j - 1);
    if (prelude.startsWith("@media")) {
      // Scan nested selectors for .side-nav inside the media block.
      const inner = body.match(/(^|})\s*\.side-nav\s*\{([^}]*)\}/g) || [];
      for (const r of inner) rules.push({ body: r, inMedia: true });
    } else {
      rules.push({ body: prelude + "{" + body + "}", inMedia: false });
    }
    i = j;
  }
  for (const r of rules) {
    if (!r.inMedia && /(^|,|\})\s*\.side-nav\s*(,|\{)/.test(r.body)) out.push(r.body);
  }
  return out;
}

describe("mobile navigation: one nav surface at a time", () => {
  it("hides .side-nav by default and only shows it from the 960px breakpoint", async () => {
    const text = await css();
    const clean = stripComments(text);
    // The base rule must be display:none so a phone shows only the drawer.
    const base = clean.match(/(?:^|\})\s*\.side-nav\s*\{([^}]*)\}/);
    expect(base, ".side-nav base rule missing").toBeTruthy();
    expect(base![1]).toMatch(/display:\s*none/);

    // And the only rule that shows it sits inside a min-width: 960px media query.
    const showRules = [...clean.matchAll(/@media\s*\(min-width:\s*(\d+)px\)\s*\{([\s\S]*?)\n\}/g)]
      .filter((m) => Number(m[1]) >= 960 && /\.side-nav\s*\{[^}]*display:\s*flex/.test(m[2]))
      .map((m) => Number(m[1]));
    expect(showRules.length).toBeGreaterThan(0);
  });

  it("never re-declares display on a later top-level .side-nav block", async () => {
    const text = await css();
    // The original bug: a second `.side-nav { display: flex; flex-direction: column }`
    // near the end of the file overrode display:none at every width.
    const blocks = sideNavTopLevelRules(text);
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) {
      const decls = b.slice(b.indexOf("{") + 1, b.length - 1);
      if (/display\s*:/.test(decls)) {
        expect(decls).toMatch(/display:\s*none/);
      }
    }
  });

  it("keeps the sidebar 232px wide and sticky on desktop", async () => {
    const clean = stripComments(await css());
    const base = clean.match(/(?:^|\})\s*\.side-nav\s*\{([^}]*)\}/)![1];
    expect(base).toMatch(/width:\s*232px/);
    expect(base).toMatch(/position:\s*sticky/);
  });
});

describe("phone and tablet viewport support", () => {
  it("declares viewport-fit=cover and a theme-color so iPhone notches work", async () => {
    const root = await readFile(resolve(ROOT, "src/routes/__root.tsx"), "utf8");
    expect(root).toContain("viewport-fit=cover");
    expect(root).toContain("theme-color");
  });

  it("uses environment safe-area insets so content clears the notch and home bar", async () => {
    const clean = stripComments(await css());
    expect(clean).toContain("env(safe-area-inset-top)");
    expect(clean).toContain("env(safe-area-inset-bottom)");
    expect(clean).toContain("env(safe-area-inset-left)");
    expect(clean).toContain("env(safe-area-inset-right)");
  });

  it("sizes the drawer with 100dvh so mobile browser chrome does not cut it off", async () => {
    const clean = stripComments(await css());
    expect(clean).toMatch(/\.nav-drawer\s*\{[^}]*100dvh/);
  });

  it("raises touch targets to a finger-sized minimum on touch screens", async () => {
    const clean = stripComments(await css());
    expect(clean).toContain("(hover: none) and (pointer: coarse)");
    expect(clean).toMatch(/min-height:\s*40px/);
  });

  it("prevents a narrow page from scrolling sideways", async () => {
    const clean = stripComments(await css());
    expect(clean).toMatch(/html,\s*body\s*\{[^}]*overflow-x:\s*(hidden|clip)/);
    // Flat sections still scroll a wide findings table inside their own box.
    expect(clean).toMatch(/main:not\(\.page-dashboard\)\s+\.card\s*\{[^}]*overflow-x:\s*auto/);
  });

  it("has breakpoints for phones (640), small phones (380) and tablets (959)", async () => {
    const clean = stripComments(await css());
    expect(clean).toContain("@media (max-width: 640px)");
    expect(clean).toContain("@media (max-width: 380px)");
    expect(clean).toContain("@media (max-width: 959px)");
  });

  it("gives the drawer its own Find box so the sidebar is not needed on a phone", async () => {
    const shell = await readFile(resolve(ROOT, "src/mitigo/shell.jsx"), "utf8");
    expect(shell).toContain("drawer-find");
    expect(shell).toContain('placeholder="Find a section"');
  });
});
