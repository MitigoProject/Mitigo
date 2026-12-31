// The login page must only offer sign-in methods the Supabase project actually
// enables. Supabase answers "provider is not enabled" only after a click, so a
// hardcoded Google/Microsoft button is a dead end. These tests pin the public
// /api/auth/providers endpoint that the login page reads, and the passkey copy
// which used to promise a button that does not exist.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  mailConfigured: () => false,
  sendMail: async () => ({ ok: true }),
}));

// Provider status is cached for a minute inside api.server, so each case loads
// a fresh copy of the module rather than reusing a warm cache.
async function loadApi() {
  vi.resetModules();
  const mod = await import("@/mitigo/api.server.js");
  return mod.handleApi as (req: Request) => Promise<Response>;
}

const settings = (external: Record<string, boolean> = {}, extra: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      external: { email: true, google: false, azure: false, ...external },
      disable_signup: false,
      mailer_autoconfirm: false,
      passkeys_enabled: false,
      ...extra,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );

async function get(path: string, token?: string) {
  const handleApi = await loadApi();
  const headers: Record<string, string> = {};
  if (token) headers["authorization"] = `Bearer ${token}`;
  const res = await handleApi(new Request(`http://localhost${path}`, { headers }));
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env["SUPABASE_URL"] = "https://example.supabase.co";
  process.env["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_test";
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sign-in providers advertised to the login page", () => {
  it("reports email only when the project has no OAuth provider enabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings()),
    );
    const { status, json } = await get("/api/auth/providers");
    expect(status).toBe(200);
    expect(json["email"]).toBe(true);
    expect(json["google"]).toBe(false);
    expect(json["microsoft"]).toBe(false);
  });

  it("reports a provider as enabled when Supabase says so", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings({ google: true })),
    );
    const { json } = await get("/api/auth/providers");
    expect(json["google"]).toBe(true);
    expect(json["microsoft"]).toBe(false);
  });

  it("maps Supabase's azure provider to microsoft", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings({ azure: true })),
    );
    const { json } = await get("/api/auth/providers");
    expect(json["microsoft"]).toBe(true);
  });

  it("falls back to email-only when Supabase Auth is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const { status, json } = await get("/api/auth/providers");
    expect(status).toBe(200);
    expect(json["email"]).toBe(true);
    expect(json["google"]).toBe(false);
    expect(json["microsoft"]).toBe(false);
  });

  it("is public: no bearer token required", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings()),
    );
    const { status } = await get("/api/auth/providers");
    // a gated route answers 401 without a token; this one must not
    expect(status).toBe(200);
  });

  it("passkey status says passkeys are not implemented and are off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings({}, { passkeys_enabled: true })),
    );
    const token = stub.addUser("u-passkey", "passkey@example.com");
    const { json } = await get("/api/passkeys", token);
    expect(json["implemented"]).toBe(false);
    expect(String(json["note"])).toMatch(/not implemented/i);
    expect(String(json["note"])).not.toMatch(/button on the sign-in page/i);
  });

  it("passkey status is behind a session: anonymous callers get 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings()),
    );
    const { status } = await get("/api/passkeys");
    expect(status).toBe(401);
  });

  it("reports the full ordered oauth list the project enables, mapping azure to microsoft", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings({ google: true, github: true, azure: true, linkedin_oidc: true })),
    );
    const { json } = await get("/api/auth/providers");
    expect(json["oauth"]).toEqual(["google", "microsoft", "github", "linkedin"]);
  });

  it("reports an empty oauth list when no provider is enabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings()),
    );
    const { json } = await get("/api/auth/providers");
    expect(json["oauth"]).toEqual([]);
  });

  it("reports codeFlow false by default (email code needs SMTP + {{ .Token }})", async () => {
    delete process.env["MITIGO_AUTH_CODE_FLOW"];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => settings()),
    );
    const { json } = await get("/api/auth/providers");
    expect(json["codeFlow"]).toBe(false);
    expect(json["email"]).toBe(true);
  });

  it("reports codeFlow true when MITIGO_AUTH_CODE_FLOW is set", async () => {
    process.env["MITIGO_AUTH_CODE_FLOW"] = "true";
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => settings()),
      );
      const { json } = await get("/api/auth/providers");
      expect(json["codeFlow"]).toBe(true);
    } finally {
      delete process.env["MITIGO_AUTH_CODE_FLOW"];
    }
  });

  it("reports codeFlow false when Supabase Auth is unreachable", async () => {
    delete process.env["MITIGO_AUTH_CODE_FLOW"];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const { json } = await get("/api/auth/providers");
    expect(json["codeFlow"]).toBe(false);
    expect(json["known"]).toBe(false);
  });
});

// The route catalog must not infer `public: true` from the text layout between
// two `on(...)` calls: adding helper code between registrations used to steal
// the flag from the previous route (it moved /api/openapi.json to auth/providers).
describe("route catalog parses route options, not text layout", () => {
  it("keeps /api/openapi.json public and marks /api/auth/providers public", async () => {
    const { buildCatalog } = await import("../../scripts/route-catalog.mjs");
    const { catalog } = await buildCatalog();
    const openapi = catalog.find((r: any) => r.key === "GET /api/openapi.json");
    const providers = catalog.find((r: any) => r.key === "GET /api/auth/providers");
    const passkeys = catalog.find((r: any) => r.key === "GET /api/passkeys");
    expect(openapi?.isPublic).toBe(true);
    expect(providers?.isPublic).toBe(true);
    expect(passkeys?.isPublic).toBe(false);
  });
});
