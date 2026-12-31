import { describe, expect, it } from "vitest";

import { renderMarkdown } from "@/mitigo/markdown.js";

describe("markdown renderer", () => {
  it("escapes raw HTML instead of rendering it", () => {
    const out = renderMarkdown("<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>");
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("onerror=alert(1)>");
    expect(out).toContain("&lt;script&gt;");
  });

  it("renders headings, bold and paragraphs", () => {
    const out = renderMarkdown("## Summary\n\nSome **bold** and *italic* text.");
    expect(out).toContain("<h2>Summary</h2>");
    expect(out).toContain("<strong>bold</strong>");
    expect(out).toContain("<em>italic</em>");
  });

  it("renders lists and fenced code with escaping", () => {
    expect(renderMarkdown("- one\n- two")).toContain("<li>two</li>");
    const code = renderMarkdown("```\n<x> & y\n```");
    expect(code).toContain("<pre><code>&lt;x&gt; &amp; y</code></pre>");
    expect(renderMarkdown("1. first\n2. second")).toContain("<ol>");
  });

  it("only links http(s) and mailto targets", () => {
    expect(renderMarkdown("[NVD](https://nvd.nist.gov/vuln/detail/CVE-2024-1)")).toContain(
      'href="https://nvd.nist.gov/vuln/detail/CVE-2024-1"',
    );
    const evil = renderMarkdown("[click](javascript:alert(1))");
    expect(evil).not.toContain('href="javascript:');
    expect(evil).not.toContain("javascript:");
  });

  it("renders inline code and pipe tables", () => {
    expect(renderMarkdown("use `a<b` here")).toContain("<code>a&lt;b</code>");
    const out = renderMarkdown("| Field | Value |\n| --- | --- |\n| Severity | High |");
    expect(out).toContain("<th>Field</th>");
    expect(out).toContain("<td>High</td>");
  });

  it("groups consecutive lines into one paragraph and separates blocks", () => {
    const out = renderMarkdown("line one\nline two\n\n> quoted");
    expect(out).toContain("<p>line one line two</p>");
    expect(out).toContain("<blockquote>");
  });
});
