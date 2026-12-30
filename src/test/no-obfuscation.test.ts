// The production build must NOT run the obfuscator: a mangled bundle dies on
// parse/hydration ("This page didn't load") and takes every button and redirect
// with it. scripts/obfuscate.mjs stays in the repo as opt-in tooling.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("production build ships readable, working client JS", () => {
  it("build scripts do not invoke the obfuscator", async () => {
    const pkg = JSON.parse(await readFile(resolve(ROOT, "package.json"), "utf8"));
    for (const script of ["build", "build:dev", "build:docker", "preview"]) {
      expect(pkg.scripts[script] || "").not.toContain("obfuscate");
    }
  })
});
