import { describe, expect, it } from "vitest";

import { safeNext } from "@/mitigo/auth-ui.jsx";

describe("return address after sign-in", () => {
  it("keeps a page inside the app", () => {
    expect(safeNext("/reports")).toBe("/reports");
  });

  it("drops addresses that leave the app or loop back to sign-in", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil", "/login", "/auth/callback"]) {
      expect(safeNext(bad)).toBe("");
    }
  });
});
