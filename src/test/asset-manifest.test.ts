// Guards the production-build wiring between scripts/obfuscate.mjs and Nitro.
//
// Nitro bakes a public-asset manifest (path, size, etag, mtime) into the server
// bundle. Obfuscation rewrites client JS afterwards and changes file sizes; if the
// manifest is not re-synced, Nitro serves those files with the OLD Content-Length,
// every chunk is truncated, the browser dies with "Unexpected end of input",
// nothing hydrates and all buttons/links/redirects silently stop working.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const OBFUSCATE = resolve(process.cwd(), "scripts", "obfuscate.mjs");

describe("obfuscate.mjs keeps Nitro's public asset manifest honest", () => {
  it("re-syncs size, etag and mtime for public assets after rewriting them", async () => {
    const src = await readFile(OBFUSCATE, "utf8");
    expect(src).toContain("public_assets_data_default");
    expect(src).toContain("asset.path");
    expect(src).toContain("asset.size");
    expect(src).toContain("asset.etag");
    expect(src).toContain("asset.mtime");
  });

  it("runs the manifest sync after the obfuscation loop", async () => {
    const src = await readFile(OBFUSCATE, "utf8");
    const loop = src.indexOf("for (const file of jsFiles)");
    const sync = src.indexOf("await syncPublicAssetManifest()");
    expect(loop).toBeGreaterThan(-1);
    expect(sync).toBeGreaterThan(loop);
  });
});
