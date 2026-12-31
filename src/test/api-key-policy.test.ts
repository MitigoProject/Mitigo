// The API key allowlist itself, checked against the router's real route list:
// every allowlist entry must name a route that exists, no route may be both
// forbidden and allowed, and the scopes must be ordered by inclusion (comment
// is read plus the comment writes; full is a superset of read).
import { describe, expect, it } from "vitest";
import { API_KEY_FORBIDDEN, apiKeyAllowedRoutes, apiKeyDenial } from "@/mitigo/api-key-policy.js";
import { API_ROUTES } from "./route-catalog.test-helper";

const registered = new Set(API_ROUTES.map((r) => r.key));

describe("API key allowlist", () => {
  it("only names routes that are actually registered", () => {
    for (const scope of ["read", "comment", "full"]) {
      const unknown = [...apiKeyAllowedRoutes(scope)].filter((k) => !registered.has(k));
      expect(unknown, `scope ${scope} names unregistered routes`).toEqual([]);
    }
    expect(API_KEY_FORBIDDEN.filter((k) => !registered.has(k))).toEqual([]);
  });

  it("never allows a forbidden route in any scope", () => {
    for (const scope of ["read", "comment", "full"]) {
      const allowed = apiKeyAllowedRoutes(scope);
      const both = API_KEY_FORBIDDEN.filter((k) => allowed.has(k));
      expect(both, `scope ${scope} allows a forbidden route`).toEqual([]);
    }
  });

  it("keeps the scopes nested: read is inside comment, comment is inside full", () => {
    const read = apiKeyAllowedRoutes("read");
    const comment = apiKeyAllowedRoutes("comment");
    const full = apiKeyAllowedRoutes("full");
    for (const k of read) expect(comment.has(k), k).toBe(true);
    for (const k of comment) expect(full.has(k), k).toBe(true);
    expect(comment.size).toBe(read.size + 2);
  });

  it("denies unknown and missing scopes (default deny)", () => {
    for (const scope of ["", "admin", "write", "READ", undefined, null]) {
      expect(
        apiKeyDenial("GET /api/projects/:pid/branding", scope as any),
        String(scope),
      ).toBeTruthy();
      expect(apiKeyAllowedRoutes(scope as any).size).toBe(0);
    }
  });

  it("denies every route that is not on the allowlist", () => {
    const allowed = apiKeyAllowedRoutes("comment");
    const denied = API_ROUTES.map((r) => r.key).filter((k) => !allowed.has(k));
    expect(denied.length).toBeGreaterThan(80);
    for (const k of denied) expect(apiKeyDenial(k, "comment"), k).toBeTruthy();
    for (const k of allowed) expect(apiKeyDenial(k, "comment"), k).toBeNull();
  });

  it("a read key cannot call any write route, and comment adds only comment writes", () => {
    for (const r of API_ROUTES) {
      if (r.method === "GET") continue;
      expect(apiKeyAllowedRoutes("read").has(r.key), `read ${r.key}`).toBe(false);
      const commentWrites = apiKeyAllowedRoutes("comment").has(r.key);
      const isCommentRoute =
        r.key === "POST /api/reports/:ref/comments" ||
        r.key === "POST /api/reports/:ref/comments/:cid/react";
      expect(commentWrites, `comment ${r.key}`).toBe(isCommentRoute);
    }
  });
});
