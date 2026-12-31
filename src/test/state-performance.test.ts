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
import { encryptText } from "@/mitigo/crypto.server.js";

const KEY = "test-key-0123456789abcdef0123456789abcdef";

function seedAccount(id: string, email: string) {
  stub.db.profiles = stub.db.profiles || [];
  stub.db.profiles.push({
    id,
    email,
    name: "Tester",
    job_role: "",
    org: "",
    tz: "UTC",
    skills: "",
    theme: "Dark",
    prefs: {},
    onboarded: true,
    created_at: new Date().toISOString(),
  });
  return stub.addUser(id, email, { full_name: "Tester" });
}

async function call(method: string, path: string, token: string, body?: any) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body) headers["content-type"] = "application/json";
  const res = await handleApi(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: await res.json() };
}

let token = "";
let pid = "";

beforeEach(async () => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  process.env.MITIGO_ENCRYPTION_KEY = KEY;
  token = seedAccount("user-a", "alice@example.com");
  const project = await call("POST", "/api/projects", token, { name: "Acme" });
  pid = project.json.id;
});

async function addAsset(name: string, creds: string) {
  const r = await call("POST", `/api/projects/${pid}/assets`, token, {
    name,
    type: "Web app",
    env: "Production",
    creds,
  });
  expect(r.status).toBe(200);
  return r.json.id as string;
}

describe("/api/state asset credentials", () => {
  it("returns decrypted credentials to a member who may manage assets", async () => {
    await addAsset("API gateway", "db-password-hunter2");
    const state = await call("GET", "/api/state", token);
    expect(state.status).toBe(200);
    expect(state.json.assets[0].creds).toBe("db-password-hunter2");
  });

  it("withholds credentials from a role without manage_assets", async () => {
    await addAsset("API gateway", "db-password-hunter2");
    // Bob is a plain Developer: he can see the asset, never its credentials.
    const bob = seedAccount("user-b", "bob@example.com");
    const invite = await call("POST", `/api/projects/${pid}/invite`, token, {
      email: "bob@example.com",
      role: "Developer",
    });
    await call("POST", "/api/invites/accept", bob, { token: invite.json.token });

    const state = await call("GET", "/api/state", bob);
    expect(state.json.assets).toHaveLength(1);
    expect(state.json.assets[0].name).toBe("API gateway");
    expect(state.json.assets[0].creds).toBe("");
  });

  it("stays fast when a workspace has many encrypted credentials", async () => {
    // Regression guard for the scrypt hot path: each asset credential used to
    // cost a fresh ~100 ms key derivation on every /api/state, so 25 assets
    // meant ~2.5 s of blocked CPU per page refresh. With the derived-key cache
    // the second refresh derives nothing and finishes in milliseconds.
    for (let i = 0; i < 25; i += 1) {
      const encrypted = encryptText(`secret-${i}`, KEY);
      await call("POST", `/api/projects/${pid}/assets`, token, {
        name: `asset-${i}`,
        type: "Web app",
        env: "Production",
        creds: `secret-${i}`,
      });
      expect(encrypted.startsWith("v2.")).toBe(true);
    }

    const first = await call("GET", "/api/state", token);
    expect(first.json.assets).toHaveLength(25);
    expect(first.json.assets.every((a: any) => a.creds.startsWith("secret-"))).toBe(true);

    const started = performance.now();
    const second = await call("GET", "/api/state", token);
    const elapsed = performance.now() - started;
    expect(second.json.assets).toHaveLength(25);
    expect(second.json.assets.every((a: any) => a.creds.startsWith("secret-"))).toBe(true);
    // 25 uncached derivations would be ~2.5 s; a cached refresh is single-digit ms.
    expect(elapsed).toBeLessThan(1000);
  }, 60000);
});
