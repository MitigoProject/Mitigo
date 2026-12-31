// Session-handling deep test: every way a session token can be invalid must be
// refused, and a valid token for one account must never act as another.
//
// The Supabase Auth stub now models expiry and revocation (getUser returns an
// error and no user), so these are real assertions about the server's auth
// path, not mocks of its result.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseStub } from "./supabase-stub.test-helper";

const stub = makeSupabaseStub();

vi.mock("@/integrations/supabase/client.server", () => ({
  get supabaseAdmin() {
    return stub.client;
  },
  get supabasePublic() {
    return stub.client;
  },
}));

vi.mock("@/mitigo/mailer.server.js", () => ({
  mailConfigured: () => true,
  sendMail: async () => ({ ok: true }),
}));

process.env.MITIGO_ENCRYPTION_KEY = "session-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";

let tokenA = "";
let tokenB = "";
let seq = 0;

async function call(method: string, path: string, token: string | null, body?: any, ip?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  seq += 1;
  headers["x-forwarded-for"] = ip || `198.51.100.${(seq % 60) + 1}`;
  const res = await handleApi(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

beforeEach(() => {
  seq += 1;
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  tokenA = stub.addUser("user-a", "alice@example.com", { full_name: "Alice" });
  tokenB = stub.addUser("user-b", "bob@example.com", { full_name: "Bob" });
  stub.db.profiles = [
    { id: "user-a", email: "alice@example.com", name: "Alice", onboarded: true, prefs: {} },
    { id: "user-b", email: "bob@example.com", name: "Bob", onboarded: true, prefs: {} },
  ];
});

describe("session handling", () => {
  it("no token, a garbage token and an expired token are all refused", async () => {
    expect((await call("GET", "/api/state", null)).status).toBe(401);
    expect((await call("GET", "/api/state", "not-a-real-jwt")).status).toBe(401);

    const expired = stub.addToken("expired-token", "user-a", "alice@example.com");
    stub.expireToken(expired, Date.now() - 60_000);
    const res = await call("GET", "/api/state", expired);
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.json)).not.toContain("Alice");
  });

  it("a token revoked by 'sign out everywhere' stops working immediately", async () => {
    const extra = stub.addToken("second-token", "user-a", "alice@example.com");
    // Works before sign-out.
    expect((await call("GET", "/api/state", extra)).status).toBe(200);

    const signout = await call("POST", "/api/me/signout-everywhere", tokenA);
    expect(signout.status).toBe(200);

    // The other device's token no longer authenticates.
    const after = await call("GET", "/api/state", extra);
    expect(after.status).toBe(401);
    expect(JSON.stringify(after.json)).not.toContain("Alice");
  });

  it("a token for one account never acts as another and never reads the other's project", async () => {
    const created = await call("POST", "/api/projects", tokenA, { name: "Alice Secret Project" });
    expect(created.status).toBe(200);

    // Bob's token is valid but his own account, with no membership.
    const bobState = await call("GET", "/api/state", tokenB);
    expect(bobState.status).toBe(200);
    expect(JSON.stringify(bobState.json)).not.toContain("Alice Secret Project");
    expect((bobState.json.projects || []).length).toBe(0);

    // Bob cannot read Alice's project by hand-crafted id with his own token.
    const direct = await call("GET", `/api/projects/${created.json.id}`, tokenB);
    expect(direct.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(direct.json)).not.toContain("Alice Secret Project");
  });

  it("a bare token without the 'Bearer ' prefix is still accepted by the auth path", async () => {
    // The server strips "Bearer " only if present, then always runs the token
    // through Supabase Auth (getUser). A raw token therefore authenticates;
    // an invalid raw value is refused. What matters is that possession of the
    // token - not the header spelling - is what grants access.
    const bare = await handleApi(
      new Request("http://localhost/api/state", {
        method: "GET",
        headers: { authorization: tokenA, "x-forwarded-for": "198.51.100.77" },
      }),
    );
    expect(bare.status).toBe(200);

    const junk = await handleApi(
      new Request("http://localhost/api/state", {
        method: "GET",
        headers: { authorization: "junk", "x-forwarded-for": "198.51.100.78" },
      }),
    );
    expect(junk.status).toBe(401);
  });

  it("an API key is bound to its project and its creator, not a full account session", async () => {
    const project = await call("POST", "/api/projects", tokenA, { name: "Key Project" });
    const keyRes = await call("POST", `/api/projects/${project.json.id}/keys`, tokenA, {
      name: "CI key",
      scopes: "read",
    });
    expect(keyRes.status).toBe(200);
    const apiKey = keyRes.json.token as string;
    expect(apiKey.startsWith("mtg_")).toBe(true);

    // An API key is not a full account session: account endpoints refuse it
    // (403) even though the key is valid, and it cannot sign the user out.
    for (const [m, p] of [
      ["GET", "/api/state"],
      ["GET", "/api/me"],
      ["POST", "/api/me/signout-everywhere"],
      ["POST", "/api/auth/signout-everywhere"],
    ] as const) {
      const res = await call(m, p, apiKey);
      expect(res.status, `${m} ${p}`).toBe(403);
    }
    // It works for its own project's API surface (a simple project-scoped GET).
    const reports = await call("GET", `/api/projects/${project.json.id}/branding`, apiKey);
    expect(reports.status).toBe(200);
  });

  it("an API key with an allowed-IP list refuses requests from another IP", async () => {
    const project = await call("POST", "/api/projects", tokenA, { name: "IP Project" });
    const keyRes = await call("POST", `/api/projects/${project.json.id}/keys`, tokenA, {
      name: "IP-locked key",
      allowedIps: "203.0.113.5",
    });
    expect(keyRes.status).toBe(200);
    const apiKey = keyRes.json.token as string;

    // Correct IP works (on a project API endpoint, since keys cannot call /api/state).
    const good = await call(
      "GET",
      `/api/projects/${project.json.id}/branding`,
      apiKey,
      undefined,
      "203.0.113.5",
    );
    expect(good.status).toBe(200);
    // A different IP is refused with 403, never 200.
    const bad = await call(
      "GET",
      `/api/projects/${project.json.id}/branding`,
      apiKey,
      undefined,
      "203.0.113.9",
    );
    expect(bad.status).toBe(403);
  });

  it("an expired API key is refused with 401", async () => {
    const project = await call("POST", "/api/projects", tokenA, { name: "Expiring Key Project" });
    const keyRes = await call("POST", `/api/projects/${project.json.id}/keys`, tokenA, {
      name: "Expiring key",
    });
    expect(keyRes.status).toBe(200);
    const apiKey = keyRes.json.token as string;

    // Force the stored expiry into the past.
    const row = (stub.db.api_keys || []).find((k: any) => k.prefix === apiKey.slice(0, 10));
    expect(row).toBeTruthy();
    row.expires_at = new Date(Date.now() - 60_000).toISOString();

    const res = await call("GET", `/api/projects/${project.json.id}/branding`, apiKey);
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.json)).not.toContain("Expiring Key Project");
  });
});
