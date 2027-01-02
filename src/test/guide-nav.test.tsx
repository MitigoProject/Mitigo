import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("../mitigo/store.jsx", () => ({
  useApp: () => ({ user: null, nav: () => {} }),
}));

import { DocsGuide } from "../mitigo/DocsGuide.jsx";

/** The topic dropdown for a named guide section. */
function picker(sectionTitle: string) {
  const el = document.querySelector(
    `select[aria-label="Topics in ${sectionTitle}"]`,
  ) as HTMLSelectElement | null;
  if (!el) throw new Error("No topic dropdown for " + sectionTitle);
  return el;
}

describe("guide topic navigation", () => {
  it("switches the article from a section's topic dropdown", () => {
    render(<DocsGuide />);
    expect(screen.getByRole("heading", { name: "Welcome to Mitigo" })).toBeTruthy();

    // The sidebar lists the sections; each one carries its own dropdown of
    // topics instead of expanding into a column of titles.
    const sel = picker("Getting started");
    fireEvent.change(sel, { target: { value: "your-profile" } });
    expect(screen.getByRole("heading", { name: "Your profile" })).toBeTruthy();
    // The dropdown follows the article: it now reads the topic on screen.
    expect(picker("Getting started").value).toBe("your-profile");

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

    fireEvent.change(picker("Getting started"), { target: { value: "first-project" } });
    expect(screen.getByRole("heading", { name: "Your first project" })).toBeTruthy();
  });

  it("keeps every section in the sidebar with its topic count", () => {
    render(<DocsGuide />);
    const heads = [...document.querySelectorAll(".guide-sec-head")];
    expect(heads.length).toBe(15);
    // A section that is not the one on screen is collapsed: no dropdown.
    expect(document.querySelectorAll(".guide-topic-pick").length).toBe(1);
    // Opening one swaps the dropdown to that section.
    const reports = heads.find((h) => (h.textContent || "").includes("Reports & writing"))!;
    fireEvent.click(reports);
    expect(document.querySelectorAll(".guide-topic-pick").length).toBe(2);
    const reportTopics = picker("Reports & writing");
    expect(reportTopics.options.length).toBeGreaterThan(5);
    expect(screen.getByRole("heading", { name: "Welcome to Mitigo" })).toBeTruthy();
  });
});
