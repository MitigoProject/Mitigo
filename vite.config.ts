import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
import { fileURLToPath } from "node:url";

// Local development and the build both use the default Nitro preset; a target
// preset can still be chosen with NITRO_PRESET if one is ever needed.
const nitroPreset = process.env["NITRO_PRESET"] || "cloudflare-module";

// Same policy src/server.ts sets at runtime, declared here as well so a
// deployment that serves static assets through the preset (no per-request
// header code) still gets the policy. It cannot interpolate the Supabase
// project origin at build time, so it allows the Supabase host wildcard; the
// runtime policy replaces this with the exact project origin.
const CSP_HEADER =
  "default-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'self'; " +
  "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https://*.supabase.co; media-src 'self' blob:; font-src 'self' data:; " +
  // Object-storage uploads go straight from the browser: B2 under its endpoint
  // origin, Tigris under the virtual-hosted bucket, IDrive e2 under its cluster
  // host. The runtime policy in src/server.ts narrows these to the exact
  // origins that are configured.
  // IDrive e2 buckets live under a per-region cluster host
  // (e2-<region>.idrivee2-<n>.com), so the wildcard is https://*.idrivee2-*.com -
  // which is NOT a valid CSP source expression (a host may carry one "*"), and
  // browsers drop it. The runtime policy in src/server.ts interpolates the exact
  // configured origin, so that is what actually authorises an upload; this
  // static policy only has to stop breaking the console.
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.backblazeb2.com https://*.t3.storage.dev " +
  // Guest mode calls a free AI provider straight from the browser with the
  // guest's own key; signed-in users go through /api/ai/* server-side.
  "https://api.groq.com https://api.cloudflare.com https://generativelanguage.googleapis.com https://openrouter.ai";

export default defineConfig({
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      server: { entry: "server" },
      importProtection: {
        behavior: "error",
        client: { files: ["**/server/**"], specifiers: ["server-only"] },
      },
    }),
    nitro({
      preset: nitroPreset,
      routeRules: {
        "/assets/**": {
          headers: { "cache-control": "public, max-age=31536000, immutable" },
        },
        "/**": {
          headers: {
            "x-content-type-options": "nosniff",
            "x-frame-options": "SAMEORIGIN",
            "cache-control": "no-cache",
            "strict-transport-security": "max-age=31536000; includeSubDomains",
            "cross-origin-opener-policy": "same-origin-allow-popups",
            "referrer-policy": "strict-origin-when-cross-origin",
            "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
            "content-security-policy": CSP_HEADER,
          },
        },
      },
    }),
    viteReact(),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  css: { transformer: "lightningcss" },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
    ignoreOutdatedRequests: true,
  },
  server: { allowedHosts: true },
  ssr: { noExternal: ["@pandatix/js-cvss"] },
});
