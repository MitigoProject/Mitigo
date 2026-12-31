// A full store is not a dead end. The refusal names the ceiling that was
// crossed AND the way forward: share the evidence as a Google Drive or
// OneDrive link instead (a link costs no storage), or delete old files.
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

process.env.MITIGO_ENCRYPTION_KEY = "full-store-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import { STORAGE_FULL_HELP, storageFullMessage } from "@/mitigo/poc-links.js";
import { isStorageFull } from "@/mitigo/api.js";

let token = "";
let seq = 0;
async function call(method: string, path: string, body?: any) {
  seq += 1;
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "x-forwarded-for": `198.51.100.${(seq % 50) + 1}`,
  };
  if (body) headers["content-type"] = "application/json";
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
    /* non-JSON */
  }
  return { status: res.status, json };
}

async function seedReport() {
  const p = await call("POST", "/api/projects", { name: "Full store" });
  const pid = p.json.id as string;
  const r = await call("POST", `/api/projects/${pid}/reports`, {
    title: "Finding",
    severity: "Low",
    impact: "i",
    steps: "s",
    poc: "p",
    remediation: "r",
  });
  return { pid, ref: r.json.id as string };
}

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
  delete process.env.MITIGO_STORAGE_TOTAL_MB;
  delete process.env.MITIGO_STORAGE_PROJECT_MB;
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
  token = stub.addUser("user-a", "alice@example.com", { full_name: "Alice" });
});

describe("the storage-full refusal explains the ceiling and the way out", () => {
  it("names the ceiling, mentions the link option and points at the Storage card", () => {
    const text = storageFullMessage("Storage limit: this deployment can hold 1 MB.");
    expect(text).toContain("this deployment can hold 1 MB");
    expect(text).toMatch(/Google Drive/);
    expect(text).toMatch(/OneDrive/);
    expect(text).toMatch(/Proof-of-concept file links/);
    expect(text).toMatch(/existing files stay stored and downloadable/i);
    expect(text).toContain(STORAGE_FULL_HELP);
  });

  it("a refused upload over the deployment ceiling carries the full guidance", async () => {
    process.env.MITIGO_STORAGE_TOTAL_MB = "0.001"; // 1 KB, effectively full
    const { ref } = await seedReport();
    const res = await call("POST", `/api/reports/${ref}/files`, {
      name: "big.bin",
      mime: "application/octet-stream",
      b64: Buffer.from("x".repeat(4096)).toString("base64"),
    });
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/storage is full on this deployment/);
    expect(res.json.error).toMatch(/Google Drive/);
    expect(res.json.error).toMatch(/OneDrive/);
    // no ceiling number in the refusal
    expect(res.json.error).not.toMatch(/\b\d+\s*MB/);
  });

  it("a refused ticket over the per-project ceiling carries the same guidance", async () => {
    process.env.MITIGO_STORAGE_PROJECT_MB = "0.001";
    const { ref } = await seedReport();
    const res = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "big.bin",
      size: 4096,
    });
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/storage is full for this project/);
    expect(res.json.error).toMatch(/Google Drive/);
    expect(res.json.error).not.toMatch(/\b\d+\s*MB/);
  });

  it("the refused text is still recognised as a storage refusal on the client", async () => {
    process.env.MITIGO_STORAGE_PROJECT_MB = "0.001";
    const { ref } = await seedReport();
    const res = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "big.bin",
      size: 4096,
    });
    expect(isStorageFull(new Error(res.json.error))).toBe(true);
  });

  it("the client-side error check spots a storage refusal, not a network error", () => {
    expect(isStorageFull(new Error("Storage limit: one project can hold 50 MB"))).toBe(true);
    expect(isStorageFull(new Error("This project has 10 MB of storage and 1 MB is left"))).toBe(
      true,
    );
    expect(isStorageFull(new Error("Failed to fetch"))).toBe(false);
    expect(isStorageFull(new Error("Files must be under 25 MB (project setting)"))).toBe(false);
  });
});
