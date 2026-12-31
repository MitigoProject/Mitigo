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

// The static hosts (Firebase Hosting, the docker/node presets) serve the built
// SPA without running the runtime header code, so they declare the same policy
// themselves. Pin those too, or a regeneration can silently drop it.
describe("static-host header configs", () => {
  it("firebase.json declares a Content-Security-Policy on every response", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "firebase.json"), "utf8"));
    const all = cfg.hosting.headers.flatMap((h: any) => h.headers || []);
    const csp = all.find((h: any) => h.key.toLowerCase() === "content-security-policy");
    expect(csp).toBeTruthy();
    expect(csp.value).toContain("default-src 'self'");
    expect(csp.value).toContain("object-src 'none'");
    expect(csp.value).toContain("frame-ancestors 'self'");
    expect(csp.value).not.toContain("'unsafe-eval'");
    for (const key of ["X-Frame-Options", "X-Content-Type-Options", "Strict-Transport-Security"]) {
      expect(all.some((h: any) => h.key.toLowerCase() === key.toLowerCase())).toBe(true);
    }
  });

  it("both vite build configs declare the same policy", async () => {
    for (const file of ["vite.config.ts", "vite.config.docker.ts"]) {
      const src = await readFile(resolve(ROOT, file), "utf8");
      expect(src, file).toContain("content-security-policy");
      expect(src, file).toContain("default-src 'self'");
      expect(src, file).toContain("object-src 'none'");
      expect(src, file).toContain("frame-ancestors 'self'");
      expect(src, file).not.toContain("'unsafe-eval'");
    }
  });
});
