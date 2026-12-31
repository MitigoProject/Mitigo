import { describe, expect, it } from "vitest";

import { DOCS_A } from "@/mitigo/docs-content-a.js";
import { DOCS_B } from "@/mitigo/docs-content-b.js";
import { DOCS_C } from "@/mitigo/docs-content-c.js";
import { DOCS_D } from "@/mitigo/docs-content-d.js";
import { DOCS_E } from "@/mitigo/docs-content-e.js";
import { DOCS_F } from "@/mitigo/docs-content-f.js";
import { renderMarkdown } from "@/mitigo/markdown.js";

// The /docs guide is specified as 100+ topics. These tests pin the shape of
// the content data so a bad edit cannot silently shrink or break the guide.
const SECTIONS = [...DOCS_A, ...DOCS_B, ...DOCS_C, ...DOCS_D, ...DOCS_E, ...DOCS_F];
const TOPICS = SECTIONS.flatMap((s) => s.topics.map((t) => ({ ...t, sectionId: s.id })));

describe("docs guide content", () => {
  it("has the 15 guide sections in order", () => {
    expect(SECTIONS.map((s) => s.id)).toEqual([
      "getting-started",
      "reports",
      "cvss",
      "cve-connectors",
      "tracker",
      "workflow",
      "roles",
      "project-admin",
      "members",
      "settings",
      "exports-backups",
      "api-developers",
      "troubleshooting",
      "security",
      "appearance-vulnerabilities",
    ]);
  });

  it("ships 100+ topics with unique, URL-safe slugs", () => {
    expect(TOPICS.length).toBeGreaterThanOrEqual(100);
    const slugs = TOPICS.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const section of SECTIONS) expect(section.topics.length).toBeGreaterThanOrEqual(5);
  });

  it("gives every topic a title and a substantive body", () => {
    for (const topic of TOPICS) {
      expect(topic.title.trim().length).toBeGreaterThan(0);
      expect(topic.body.length).toBeGreaterThan(150);
      // House style: no em/en dashes anywhere in the guide copy.
      expect(topic.title).not.toContain("—");
      expect(topic.body).not.toContain("—");
      expect(topic.body).not.toContain("–");
    }
  });

  it("covers troubleshooting, external references and the roles matrix", () => {
    const bySlug = new Map(TOPICS.map((t) => [t.slug, t]));
    expect(bySlug.get("err-sign-in")?.body).toContain("Sign in");
    expect(bySlug.get("err-required-fields")?.body).toContain("Required fields missing");
    const external = bySlug.get("external-resources");
    expect(external?.body).toContain("nvd.nist.gov");
    expect(external?.body).toContain("osv.dev");
    expect(external?.body).toContain("cisa.gov");
    const matrix = bySlug.get("permission-matrix")?.body || "";
    expect(matrix).toContain("Permission");
    expect(matrix).toContain("Owner");
  });

  it("renders every topic body to safe HTML", () => {
    for (const topic of TOPICS) {
      const html = renderMarkdown(topic.body);
      expect(html.length).toBeGreaterThan(100);
      expect(html).not.toContain("<script");
    }
  });
});
