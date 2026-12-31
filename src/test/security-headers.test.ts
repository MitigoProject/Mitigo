// Pins the response hardening in src/server.ts. The module itself pulls in
// virtual build ids, so the assertions read the source text: it protects the
// policy from being silently dropped or loosened.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

async function serverSource() {
  return readFile(resolve(ROOT, "src/server.ts"), "utf8");
}

describe("response security headers", () => {
  it("sets a Content-Security-Policy with locked-down defaults", async () => {
    const src = await serverSource();
    expect(src).toContain("Content-Security-Policy");
    // The dangerous sinks stay forbidden, and framing is limited to ourselves.
    expect(src).toContain("default-src 'self'");
    expect(src).toContain("object-src 'none'");
    expect(src).toContain("frame-ancestors 'self'");
    expect(src).toContain("base-uri 'self'");
    expect(src).toContain("form-action 'self'");
  });

  it("does not allow eval, and scopes connect-src to self plus Supabase", async () => {
    const src = await serverSource();
    expect(src).not.toContain("'unsafe-eval'");
    expect(src).toContain("connect-src");
    expect(src).toContain("supabaseOrigin()");
  });

  it("keeps the other hardening headers present", async () => {
    const src = await serverSource();
    for (const header of [
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Cross-Origin-Opener-Policy",
      "Strict-Transport-Security",
      "X-Frame-Options",
    ]) {
      expect(src).toContain(header);
    }
  });

  it("does not add the policy when a response already declares one", async () => {
    const src = await serverSource();
    expect(src).toContain('if (!headers.has("content-security-policy"))');
  });
});

// The build config declares the same policy as the runtime server so a build
// that serves assets through the Nitro preset still gets it. Pin it, or a
// regeneration can silently drop it.
describe("build-time CSP header config", () => {
  it("the vite build config declares the same policy", async () => {
    const src = await readFile(resolve(ROOT, "vite.config.ts"), "utf8");
    expect(src).toContain("content-security-policy");
    expect(src).toContain("default-src 'self'");
    expect(src).toContain("object-src 'none'");
    expect(src).toContain("frame-ancestors 'self'");
    expect(src).not.toContain("'unsafe-eval'");
  });
});
