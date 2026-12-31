import { describe, expect, it } from "vitest";

import {
  ACCENTS,
  FONTS,
  SIZES,
  DEFAULT_APPEARANCE,
  normalizeHex,
  shade,
  onColor,
  accentHex,
  fontFor,
  sizeFor,
  normalizeAppearance,
  resolveTheme,
} from "@/mitigo/appearance.js";
import { COOKIE_INVENTORY, STORAGE_INVENTORY } from "@/mitigo/cookies.js";
import { PRIVACY, TERMS, legalBlocks, LEGAL_UPDATED } from "@/mitigo/legal-content.js";

describe("appearance", () => {
  it("offers accent colours, fonts and sizes", () => {
    expect(ACCENTS.length).toBeGreaterThanOrEqual(6);
    expect(FONTS.length).toBeGreaterThanOrEqual(4);
    expect(SIZES.map((s) => s.id)).toEqual(["small", "default", "large"]);
    for (const a of ACCENTS) expect(normalizeHex(a.hex)).toBe(a.hex);
  });

  it("normalises hex colours and rejects junk", () => {
    expect(normalizeHex("#abc")).toBe("#aabbcc");
    expect(normalizeHex("7C3AED")).toBe("#7c3aed");
    expect(normalizeHex("not a colour")).toBe("");
    expect(normalizeHex("")).toBe("");
  });

  it("shades towards white and black", () => {
    expect(shade("#000000", 0.5)).toBe("#808080");
    expect(shade("#ffffff", -0.5)).toBe("#808080");
    expect(shade("nonsense", 0.1)).toBe("");
  });

  it("picks readable text on an accent", () => {
    expect(onColor("#000000")).toBe("#ffffff");
    expect(onColor("#ffff00")).toBe("#111113");
  });

  it("resolves the accent, font and size with defaults for unknown values", () => {
    expect(accentHex({ accent: "lime" })).toBe(ACCENTS.find((a) => a.id === "lime")?.hex);
    expect(accentHex({ accent: "lime", custom: "#123456" })).toBe("#123456");
    expect(accentHex({ accent: "made-up" })).toBe(ACCENTS[0].hex);
    expect(fontFor({ font: "mono" }).id).toBe("mono");
    expect(fontFor({ font: "made-up" }).id).toBe(DEFAULT_APPEARANCE.font);
    expect(sizeFor({ size: "large" }).px).toBe(16);
    expect(sizeFor({ size: "made-up" }).id).toBe("default");
  });

  it("normalizes a partial appearance object", () => {
    expect(normalizeAppearance({ accent: "blue" })).toEqual({
      ...DEFAULT_APPEARANCE,
      accent: "blue",
    });
    expect(normalizeAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(normalizeAppearance({ font: "nope", size: "nope" }).font).toBe(DEFAULT_APPEARANCE.font);
  });

  it("resolves System to the operating system preference", () => {
    expect(resolveTheme("Dark", false)).toBe("dark");
    expect(resolveTheme("Light", true)).toBe("light");
    expect(resolveTheme("System", true)).toBe("dark");
    expect(resolveTheme("System", false)).toBe("light");
    expect(resolveTheme(undefined, false)).toBe("dark");
  });
});

describe("cookie inventory", () => {
  it("documents only first-party functional cookies", () => {
    expect(COOKIE_INVENTORY.length).toBeGreaterThanOrEqual(3);
    for (const c of COOKIE_INVENTORY) {
      expect(c.name.startsWith("mitigo_")).toBe(true);
      expect(["Preference", "Functional"]).toContain(c.category);
      expect(c.purpose.length).toBeGreaterThan(10);
    }
    const local = COOKIE_INVENTORY.map((c) => c.name);
    expect(new Set(local).size).toBe(local.length);
    expect(STORAGE_INVENTORY.some((s) => s.key.includes("guest"))).toBe(true);
  });
});

describe("legal content", () => {
  it("has substantive privacy and terms documents with no placeholders", () => {
    for (const doc of [PRIVACY, TERMS]) {
      expect(doc.sections.length).toBeGreaterThanOrEqual(8);
      expect(doc.intro.length).toBeGreaterThan(80);
      const text = JSON.stringify(doc);
      expect(text).not.toMatch(/INSERT ORGANISATION|have your own text|\[INSERT/);
      for (const sec of doc.sections) {
        expect(sec.heading.length).toBeGreaterThan(3);
        expect((sec.body || []).join(" ").length).toBeGreaterThan(40);
      }
    }
    expect(JSON.stringify(PRIVACY)).toContain("open source");
    expect(JSON.stringify(LEGAL_UPDATED)).toBeTruthy();
  });

  it("documents the cookie list inside the privacy notice", () => {
    const privacy = PRIVACY.sections.find((s) => /cookie/i.test(s.heading));
    expect(privacy?.table?.rows?.length).toBeGreaterThanOrEqual(3);
    const names = privacy!.table!.rows.map((r) => r[0]).join(" ");
    for (const c of COOKIE_INVENTORY) expect(names).toContain(c.name);
  });

  it("flattens into the block stream the exporters understand", () => {
    const blocks = legalBlocks(PRIVACY);
    expect(blocks[0]).toEqual({ h: 1, text: PRIVACY.title });
    expect(blocks.some((b) => b.table)).toBe(true);
    expect(blocks.some((b) => b.p && b.p.includes("open source"))).toBe(true);
  });
});
