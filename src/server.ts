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

// Baseline response hardening that cannot break rendering: stop MIME sniffing,
// trim referrer leakage, deny browser features the app never uses, and let
// OAuth popups keep their opener. Deliberately no X-Frame-Options/CSP here -
// the app is legitimately embedded (editor previews) and hydration uses
// inline scripts, so a strict policy would break the product, not attackers.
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
  // Hashed client assets never change under their URL; cache them long.
  // HTML documents declare no policy by default - without one, browsers
  // heuristically cache the page and can be left pointing at chunk files
  // that no longer exist after a deploy (blank app, dead buttons).
  // Always revalidate HTML; API responses keep their declared policy.
  if (pathname.startsWith("/assets/") && !headers.has("cache-control"))
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  else if ((headers.get("content-type") ?? "").includes("text/html") && !headers.has("cache-control"))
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
