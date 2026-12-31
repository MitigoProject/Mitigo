// The health endpoint is what uptime monitors and the /status page hit, so it
// must never be the thing that reports an outage: a slow or broken third
// party, a missing server setting or a cold start must all produce a JSON 200
// with the last known state, not a hang and not a 500.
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

process.env.MITIGO_ENCRYPTION_KEY = "health-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";

const saved: Record<string, string | undefined> = {};
const KEYS = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "MITIGO_STORAGE_DRIVER"];

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  stub.db.profiles = [
    {
      id: "user-a",
      email: "alice@example.com",
      name: "Alice",
      job_role: "",
      org: "",
      tz: "UTC",
      skills: "",
      theme: "Dark",
      prefs: {},
      onboarded: true,
      created_at: new Date().toISOString(),
    },
  ];
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const stubFetch = (impl: (req: Request) => Promise<Response>) =>
  vi.stubGlobal("fetch", vi.fn(impl));

describe("health stays up when a dependency is slow or broken", () => {
  it("answers 200 in JSON when a third-party probe hangs", async () => {
    // Every probe hangs forever (a stalled socket, not a rejection).
    stubFetch(() => new Promise<Response>(() => {}));
    const res = await handleApi(new Request("http://localhost/api/public/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("status");
    expect(body).toHaveProperty("services");
    // A hung probe is reported on that service, not as a dead endpoint.
    expect(body.services.osv.ok).toBe(false);
    expect(body.services.nvd.ok).toBe(false);
  }, 12_000);

  it("answers 200 when a third party rejects or returns 5xx", async () => {
    stubFetch(async () => {
      throw new Error("socket hang up");
    });
    const res = await handleApi(new Request("http://localhost/api/public/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("degraded");
    expect(body.services.osv.ok).toBe(false);
  });

  it("reports the database as up even when the third parties are down", async () => {
    stubFetch(async () => new Response("down", { status: 503 }));
    const res = await handleApi(new Request("http://localhost/api/public/health"));
    const body = await res.json();
    expect(body.services.database.ok).toBe(true);
    expect(body.dependenciesUp).toBe(true);
    expect(body.status).toBe("degraded");
  });

  it("never 500s when a required Supabase setting is missing", async () => {
    delete process.env.SUPABASE_URL;
    stubFetch(async () => new Response("ok", { status: 200 }));
    const res = await handleApi(new Request("http://localhost/api/public/health"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.misconfigured).toBe(true);
    expect(String(body.missing)).toContain("SUPABASE_URL");
  });

  it("answers on a cold start with no samples yet", async () => {
    stubFetch(async () => new Response("ok", { status: 200 }));
    const res = await handleApi(
      new Request("http://localhost/api/health", {
        headers: {
          authorization: `Bearer ${stub.addUser("user-a", "alice@example.com", {})}`,
          "x-forwarded-for": "198.51.100.201",
        },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.services).toBeTruthy();
    expect(body.at).toBeTruthy();
  });

  it("does not stampede: concurrent callers share one probe", async () => {
    let fetches = 0;
    stubFetch(async () => {
      fetches += 1;
      return new Response("ok", { status: 200 });
    });
    const calls = Array.from({ length: 8 }, (_, i) =>
      handleApi(
        new Request("http://localhost/api/public/health", {
          headers: { "x-forwarded-for": `198.51.100.${i + 1}` },
        }),
      ),
    );
    const results = await Promise.all(calls);
    expect(results.every((r) => r.status === 200)).toBe(true);
    // One probe run makes two outbound calls (osv + nvd), not eight times that.
    expect(fetches).toBeLessThanOrEqual(4);
  });
});

describe("request path resilience", () => {
  it("still answers a JSON 404 for an unknown route, never a thrown error", async () => {
    stubFetch(async () => new Response("ok", { status: 200 }));
    const res = await handleApi(new Request("http://localhost/api/does-not-exist"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("turns a malformed body into a 400, not a 500", async () => {
    stubFetch(async () => new Response("ok", { status: 200 }));
    const res = await handleApi(
      new Request("http://localhost/api/reports/x/files/ticket", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer nope" },
        body: "{not json",
      }),
    );
    expect(res.status).toBeLessThan(500);
  });
});
