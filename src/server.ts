import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntry: ServerEntry | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (serverEntry) return serverEntry;
  const m = await import("@tanstack/react-start/server-entry");
  serverEntry = (m.default ?? m) as ServerEntry;
  return serverEntry;
}

async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.

// The Supabase origin the browser talks to (auth + realtime websockets). Read
// from the same env the client uses so a self-hosted deployment on another
// project domain is not blocked by the policy.
function supabaseOrigin(): string {
  const raw =
    (typeof process !== "undefined" && process.env["VITE_SUPABASE_URL"]) ||
    (typeof process !== "undefined" && process.env["SUPABASE_URL"]) ||
    "";
  try {
    return raw ? new URL(raw).origin : "";
  } catch {
    return "";
  }
}

// The Backblaze B2 origin the browser uploads to when MITIGO_STORAGE_DRIVER=b2
// (presigned PUT, one-minute GET). Empty unless the driver is active and the
// endpoint is configured, so the policy is unchanged for every other
// deployment.
function b2Origin(): string {
  const driver = String(
    (typeof process !== "undefined" && process.env["MITIGO_STORAGE_DRIVER"]) || "",
  )
    .trim()
    .toLowerCase();
  if (driver !== "b2") return "";
  const raw = String((typeof process !== "undefined" && process.env["B2_ENDPOINT"]) || "").trim();
  try {
    return raw ? new URL(raw).origin : "";
  } catch {
    return "";
  }
}

// The Tigris origin the browser uploads to when MITIGO_STORAGE_DRIVER=tigris.
// Tigris rejects path-style URLs, so the bucket is a subdomain of the endpoint:
// https://<bucket>.t3.storage.dev. Empty unless the driver is active and the
// bucket name is usable in a hostname (no dots), so the policy is unchanged
// for every other deployment.
function tigrisOrigin(): string {
  const driver = String(
    (typeof process !== "undefined" && process.env["MITIGO_STORAGE_DRIVER"]) || "",
  )
    .trim()
    .toLowerCase();
  if (driver !== "tigris") return "";
  const bucket = String(
    (typeof process !== "undefined" && process.env["TIGRIS_BUCKET"]) || "",
  ).trim();
  if (!bucket || bucket.includes(".")) return "";
  const raw = String(
    (typeof process !== "undefined" && process.env["TIGRIS_ENDPOINT"]) || "https://t3.storage.dev",
  ).trim();
  try {
    const host = raw ? new URL(raw).host : "";
    return host ? `https://${bucket}.${host}` : "";
  } catch {
    return "";
  }
}

// The IDrive e2 origin the browser uploads to when MITIGO_STORAGE_DRIVER=idrive
// or when e2 is the overflow bucket. e2 buckets are path-addressed, so the
// endpoint itself (https://<cluster>.idrivee2-NN.com) is the origin. Empty
// unless every setting is present, so the policy is unchanged elsewhere.
function idriveOrigin(): string {
  const bucket = String(
    (typeof process !== "undefined" && process.env["IDRIVE_E2_BUCKET"]) || "",
  ).trim();
  const keyId = String(
    (typeof process !== "undefined" && process.env["IDRIVE_E2_ACCESS_KEY_ID"]) || "",
  ).trim();
  const secret = String(
    (typeof process !== "undefined" && process.env["IDRIVE_E2_SECRET_ACCESS_KEY"]) || "",
  ).trim();
  const raw = String(
    (typeof process !== "undefined" && process.env["IDRIVE_E2_ENDPOINT"]) || "",
  ).trim();
  if (!bucket || !keyId || !secret || !raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

// Baseline response hardening: stop MIME sniffing, trim referrer leakage, deny
// browser features the app never uses, and let OAuth popups keep their opener.
//
// Content-Security-Policy: the app hydrates with one inline bootstrap script
// (appearance, reads localStorage only) and sets inline style attributes, so
// script-src needs 'unsafe-inline' for hydration to run - React escapes all
// rendered values and markdown is rendered to a whitelist of tags, so this does
// not re-open script injection from content. Everything else is locked to this
// origin plus the Supabase project (auth + realtime websocket). connect-src also
// allows api.osv.dev / nvd because the connectors call them server-side through
// /api/* - the browser itself only uses relative URLs and Supabase.
function withSecurityHeaders(response: Response, pathname = ""): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("x-content-type-options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("referrer-policy"))
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!headers.has("permissions-policy"))
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (!headers.has("cross-origin-opener-policy"))
    headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  if (!headers.has("strict-transport-security"))
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (!headers.has("x-frame-options")) headers.set("X-Frame-Options", "SAMEORIGIN");
  if (!headers.has("content-security-policy")) {
    const sb = supabaseOrigin();
    const sbWs = sb ? sb.replace(/^https:/, "wss:") : "";
    const b2 = b2Origin();
    const tigris = tigrisOrigin();
    const idrive = idriveOrigin();
    // Guest mode has no server, so a guest who pastes their own free AI key
    // calls the provider straight from the browser. These four are the only
    // third-party origins the browser may reach; signed-in users never use
    // them (all AI calls go through /api/ai/* server-side).
    const aiHosts =
      "https://api.groq.com https://api.cloudflare.com https://generativelanguage.googleapis.com https://openrouter.ai";
    const connect = ["'self'", sb, sbWs, b2, tigris, idrive, aiHosts].filter(Boolean).join(" ");
    const img = ["'self'", "data:", "blob:", sb].filter(Boolean).join(" ");
    const media = ["'self'", "blob:"].join(" ");
    headers.set(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
        "frame-ancestors 'self'",
        // one inline hydration bootstrap script; see the comment above
        "script-src 'self' 'unsafe-inline'",
        // inline style attributes and <style> blocks; no remote stylesheets
        "style-src 'self' 'unsafe-inline'",
        `img-src ${img}`,
        `media-src ${media}`,
        "font-src 'self' data:",
        `connect-src ${connect}`,
      ].join("; "),
    );
  }
  // Hashed client assets never change under their URL; cache them long.
  // HTML documents declare no policy by default - without one, browsers
  // heuristically cache the page and can be left pointing at chunk files
  // that no longer exist after a deploy (blank app, dead buttons).
  // Always revalidate HTML; API responses keep their declared policy.
  if (pathname.startsWith("/assets/") && !headers.has("cache-control"))
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  else if (
    (headers.get("content-type") ?? "").includes("text/html") &&
    !headers.has("cache-control")
  )
    headers.set("Cache-Control", "no-cache");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const pathname = (() => {
      try {
        return new URL(request.url).pathname;
      } catch {
        return "";
      }
    })();
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response), pathname);
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        pathname,
      );
    }
  },
};
