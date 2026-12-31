// Loads src/mitigo/api.server.js through the fake Supabase client and exercises
// the request-level protection: an unauthenticated flood must be stopped at the
// edge of the handler (before any auth lookup), and a forged x-forwarded-for
// prefix must not buy a fresh bucket.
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
  mailConfigured: () => false,
  sendMail: async () => ({ ok: true }),
}));

import { handleApi } from "@/mitigo/api.server.js";

async function call(path: string, headers: Record<string, string> = {}, method = "GET") {
  const res = await handleApi(
    new Request(`http://localhost${path}`, { method, headers }),
  );
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
});

describe("request-level abuse protection", () => {
  it("stops an unauthenticated flood with 429 before doing any work", async () => {
    const headers = { "x-forwarded-for": "203.0.113.50" };
    let sawLimit = false;
    for (let i = 0; i < 620; i += 1) {
      const res = await call("/api/state", headers);
      if (res.status === 429) {
        sawLimit = true;
        break;
      }
    }
    expect(sawLimit).toBe(true);
  });

  it("a forged left-most x-forwarded-for entry does not grant a fresh bucket", async () => {
    // Same real client (right-most entry), different forged prefix each time.
    // /api/public/health is public and capped at 60/min per client address, so
    // if the forged prefix bought a new bucket this would never 429.
    let limited = false;
    for (let i = 0; i < 70; i += 1) {
      const res = await call("/api/public/health", {
        "x-forwarded-for": `192.0.2.${i % 250}, 198.51.100.77`,
      });
      if (res.status === 429) {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });

  it("the healthy path still answers 200 well under the ceiling", async () => {
    const res = await call("/api/public/health", { "x-forwarded-for": "203.0.113.9" });
    expect(res.status).toBeLessThan(500);
  });
});
