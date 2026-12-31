import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("../mitigo/store.jsx", () => ({
  useApp: () => ({ user: null, nav: () => {} }),
}));

import { DocsGuide } from "../mitigo/DocsGuide.jsx";

describe("guide topic navigation", () => {
  it("topic links switch the article", () => {
    render(<DocsGuide />);
    expect(screen.getByRole("heading", { name: "Welcome to Mitigo" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("link", { name: "Your profile" })[0]);
    expect(screen.getByRole("heading", { name: "Your profile" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    const sel = screen.getAllByRole("link", { name: /Your first project/ })[0];
    fireEvent.click(sel);
    expect(screen.getByRole("heading", { name: "Your first project" })).toBeTruthy();
  });
});
