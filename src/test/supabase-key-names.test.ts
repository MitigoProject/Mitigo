// Supabase renamed its server-only key: the dashboard now hands out a secret
// key (sb_secret_...) labelled "secret key", while older projects, the docs and
// this repo's scripts use the legacy service_role JWT name. Both must work, and
// /api/public/health must report the server as configured when either is set.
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

import { handleApi } from "@/mitigo/api.server.js";

async function health() {
  const res = await handleApi(new Request("http://localhost/api/public/health"));
  const json = (await res.json()) as Record<string, any>;
  return {
    status: res.status,
    misconfigured: json["misconfigured"],
    missing: String(json["missing"] ?? ""),
  };
}

const ENV_KEYS = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "MITIGO_ENCRYPTION_KEY",
];

const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env["SUPABASE_URL"] = "https://example.supabase.co";
  process.env["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_test";
  process.env["MITIGO_ENCRYPTION_KEY"] = "test-key-0123456789abcdef0123456789abcdef";
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("accepted names for the server key", () => {
  it("reports the server key as missing when neither name is set", async () => {
    const h = await health();
    expect(h.misconfigured).toBe(true);
    // the message names both accepted variables so the fix is obvious
    expect(h.missing).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(h.missing).toMatch(/SUPABASE_SECRET_KEY/);
  });

  it("is configured with the legacy SUPABASE_SERVICE_ROLE_KEY", async () => {
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "eyJlegacy-service-role-jwt";
    const h = await health();
    expect(h.misconfigured).toBeUndefined();
    expect(h.missing).toBe("");
  });

  it("is configured with the newer SUPABASE_SECRET_KEY", async () => {
    process.env["SUPABASE_SECRET_KEY"] = "sb_secret_test";
    const h = await health();
    expect(h.misconfigured).toBeUndefined();
    expect(h.missing).toBe("");
  });

  it("still reports an empty string as missing", async () => {
    process.env["SUPABASE_SECRET_KEY"] = "   ";
    const h = await health();
    expect(h.misconfigured).toBe(true);
    expect(h.missing).toMatch(/SUPABASE_SECRET_KEY/);
  });

  it("prefers SUPABASE_SERVICE_ROLE_KEY when both are set", async () => {
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "legacy";
    process.env["SUPABASE_SECRET_KEY"] = "new";
    const h = await health();
    expect(h.misconfigured).toBeUndefined();
  });
});
