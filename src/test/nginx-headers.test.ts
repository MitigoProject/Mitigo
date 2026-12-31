// The Firebase SPA ships two ways: Firebase Hosting (firebase.json headers) and
// the docker-compose nginx container (firebase-app/nginx.conf). Both must send
// the same security headers, or the container deploy silently lacks the CSP,
// HSTS and clickjacking protection the hosted site has.
//
// nginx drops server-level add_header inside any location that has its own
// add_header, so this also asserts each location repeats them.
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "..", "..");

const REQUIRED = [
  "X-Content-Type-Options",
  "Referrer-Policy",
  "Permissions-Policy",
  "Content-Security-Policy",
  "Strict-Transport-Security",
  "Cross-Origin-Opener-Policy",
  "X-Frame-Options",
];

describe("firebase SPA security headers", () => {
  it("firebase.json hosting sends every baseline security header", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "firebase.json"), "utf8"));
    const catchAll = cfg.hosting.headers.find((h: any) => h.source === "**");
    const keys = catchAll.headers.map((h: any) => h.key);
    for (const k of REQUIRED) expect(keys, `firebase.json ** missing ${k}`).toContain(k);
  });

  it("nginx.conf sends the same security headers at server level", async () => {
    const conf = await readFile(resolve(ROOT, "firebase-app", "nginx.conf"), "utf8");
    const serverBlock = conf.slice(0, conf.search(/^\s*location\s/m));
    for (const k of REQUIRED) {
      expect(serverBlock, `nginx server block missing ${k}`).toContain(k);
    }
  });

  it("every nginx location that sets Cache-Control repeats the security headers", async () => {
    const conf = await readFile(resolve(ROOT, "firebase-app", "nginx.conf"), "utf8");
    // Split into location blocks by matching "location <path> {" ... "}".
    const blocks = [...conf.matchAll(/location\s+[^{]+\{([\s\S]*?)\n\s*\}/g)].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const body of blocks) {
      if (!body.includes("Cache-Control")) continue;
      for (const k of REQUIRED) {
        expect(body, `nginx location with Cache-Control missing ${k}`).toContain(k);
      }
    }
  });
});
