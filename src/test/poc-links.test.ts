import { describe, expect, it } from "vitest";

import { POC_LINK_HOSTS, normalizePocLinks, pocLinkList } from "@/mitigo/poc-links.js";

describe("external PoC links", () => {
  it("allows the Google Drive and OneDrive hosts only", () => {
    expect(POC_LINK_HOSTS).toEqual([
      "drive.google.com",
      "docs.google.com",
      "onedrive.live.com",
      "1drv.ms",
    ]);
  });

  it("accepts https links on the allowed hosts, one per line", () => {
    const out = normalizePocLinks(
      "https://drive.google.com/file/d/abc/view\n\nhttps://1drv.ms/u/s!xyz\nhttps://drive.google.com/file/d/abc/view",
    );
    expect(out.ok).toBe(true);
    expect(out.links).toEqual([
      "https://drive.google.com/file/d/abc/view",
      "https://1drv.ms/u/s!xyz",
    ]);
    expect(out.value).toBe("https://drive.google.com/file/d/abc/view\nhttps://1drv.ms/u/s!xyz");
  });

  it("rejects anything that is not https, an allowed host, or a clean URL", () => {
    expect(normalizePocLinks("http://drive.google.com/x").ok).toBe(false);
    expect(normalizePocLinks("javascript:alert(1)").ok).toBe(false);
    expect(normalizePocLinks("https://evil.example/poc.zip").ok).toBe(false);
    expect(normalizePocLinks("https://drive.google.com.evil.example/x").ok).toBe(false);
    expect(normalizePocLinks("https://user:pass@drive.google.com/x").ok).toBe(false);
    expect(normalizePocLinks("not a link").ok).toBe(false);
  });

  it("caps the number of links", () => {
    const six = Array.from(
      { length: 6 },
      (_, i) => `https://drive.google.com/file/d/${i}/view`,
    ).join("\n");
    const out = normalizePocLinks(six);
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/at most 5/);
  });

  it("treats an empty value as no links", () => {
    expect(normalizePocLinks("")).toEqual({ ok: true, value: "", links: [] });
    expect(normalizePocLinks(null)).toEqual({ ok: true, value: "", links: [] });
  });

  it("only lists https links when rendering a stored value", () => {
    expect(
      pocLinkList("https://drive.google.com/x\njavascript:alert(1)\n  https://1drv.ms/y  "),
    ).toEqual(["https://drive.google.com/x", "https://1drv.ms/y"]);
  });
});
