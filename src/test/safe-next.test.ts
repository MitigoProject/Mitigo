import { describe, expect, it } from "vitest";

import { safeNext, homeDestination } from "@/mitigo/auth-ui.jsx";

describe("return address after sign-in", () => {
  it("keeps a page inside the app", () => {
    expect(safeNext("/reports")).toBe("/reports");
  });

  it("drops addresses that leave the app or loop back to sign-in", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil",
      "/login",
      "/auth/callback",
    ]) {
      expect(safeNext(bad)).toBe("");
    }
  });
});

describe("homeDestination (default landing project)", () => {
  it("prefers a safe in-app return path over the home project", () => {
    expect(homeDestination({ homeProjectId: "p1" }, ["p1"], "/reports")).toBe("/reports");
  });

  it("opens the chosen project overview when it still exists", () => {
    expect(homeDestination({ homeProjectId: "p1" }, ["p1", "p2"], "")).toBe("/overview/p1");
  });

  it("falls back to the dashboard when unset or stale", () => {
    expect(homeDestination({}, ["p1"], "")).toBe("/dashboard");
    expect(homeDestination({ homeProjectId: "gone" }, ["p1"], "")).toBe("/dashboard");
    expect(homeDestination(null, null, null)).toBe("/dashboard");
  });
});
