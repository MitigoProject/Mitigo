// Configuration coverage: the app is only deployable if every knob it reads is
// written down somewhere an operator will look, and no secret is mislabelled a
// public build-time value.
//
// Derives the list of environment variables from the source itself (not a
// hand-written list) so a new `process.env.X` cannot ship undocumented, and a
// new `VITE_` prefix on something sensitive cannot quietly ship to the browser.
import { describe, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "..", "..");

async function walk(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "test", "dist", ".git"].includes(entry.name)) continue;
      await walk(p, out);
    } else if (/\.(js|jsx|ts|tsx|mjs)$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

/** Every env var referenced as process.env.X or process.env['X'] or import.meta.env.X. */
async function envVarsRead(): Promise<Set<string>> {
  const found = new Set<string>();
  // Only the application's own code: scripts/ has CLI convenience vars
  // (MITIGO_BASE_URL, MITIGO_SESSION_TOKEN) passed on the command line, which
  // are not deployment configuration.
  const files = await walk(resolve(ROOT, "src"));
  for (const f of files) {
    const text = await readFile(f, "utf8");
    for (const m of text.matchAll(/(?:process\.env|import\.meta\.env)\.([A-Z_][A-Z0-9_]*)/g)) {
      found.add(m[1]);
    }
    for (const m of text.matchAll(/(?:process\.env|import\.meta\.env)\[['"]([A-Z_][A-Z0-9_]*)['"]\]/g)) {
      found.add(m[1]);
    }
  }
  return found;
}

describe("configuration coverage", () => {
  it("every environment variable the code reads is documented in .env.example", async () => {
    const example = await readFile(resolve(ROOT, ".env.example"), "utf8");
    const vars = await envVarsRead();
    // Test-only and platform-injected variables do not belong in the template.
    const ignored = new Set(["NODE_ENV", "VERCEL", "CI", "NITRO_PRESET"]);
    const undocumented = [...vars].filter((v) => !ignored.has(v) && !example.includes(v));
    expect(undocumented).toEqual([]);
  });

  it("no server-only secret is exposed through a VITE_ variable", async () => {
    const example = await readFile(resolve(ROOT, ".env.example"), "utf8");
    // A VITE_ prefix is compiled into the browser bundle, so anything secret
    // carrying it is a disclosure. Service-role, encryption and SMTP keys must
    // never be VITE_.
    const dangerous = /VITE_[A-Z0-9_]*(SERVICE_ROLE|SECRET|ENCRYPTION|SMTP|RESEND|NVD|PASSWORD|PRIVATE)/;
    expect(example).not.toMatch(dangerous);

    const files = await walk(resolve(ROOT, "src"));
    for (const f of files) {
      const text = await readFile(f, "utf8");
      for (const m of text.matchAll(/import\.meta\.env(?:\.|\[['"])(VITE_[A-Z0-9_]+)/g)) {
        expect(m[1], f).not.toMatch(dangerous);
      }
    }
  });

  it("the server reads no secret from import.meta.env (build-time, public)", async () => {
    const server = await readFile(resolve(ROOT, "src/mitigo/api.server.js"), "utf8");
    expect(server).not.toMatch(/import\.meta\.env/);
  });
});
