// Server storage ceilings. MITIGO_STORAGE_PROJECT_MB / _OWNER_MB / _TOTAL_MB
// are deployment settings the API enforces on every new upload; no project
// rule can raise them. Missing, zero or junk values fall back to the default,
// and the Backblaze driver lifts only the default deployment total (9000 MB).
import { beforeEach, describe, expect, it } from "vitest";

import {
  STORAGE_CAP_DEFAULTS,
  STORAGE_MB,
  storageCaps,
  storageCapsSummary,
} from "@/mitigo/storage-caps.js";

describe("storage caps", () => {
  it("defaults to 50 MB per project, 100 MB per owner, 900 MB total", () => {
    const caps = storageCaps({}, "supabase");
    expect(caps.projectMb).toBe(50);
    expect(caps.ownerMb).toBe(100);
    expect(caps.totalMb).toBe(900);
    expect(caps.projectBytes).toBe(50 * STORAGE_MB);
    expect(caps.ownerBytes).toBe(100 * STORAGE_MB);
    expect(caps.totalBytes).toBe(900 * STORAGE_MB);
  });

  it("lifts only the default total to 9000 MB when the B2 driver is active", () => {
    const caps = storageCaps({}, "b2");
    expect(caps.totalMb).toBe(9000);
    expect(caps.projectMb).toBe(50);
    expect(caps.ownerMb).toBe(100);
  });

  it("reads the ceilings from the environment", () => {
    const caps = storageCaps(
      {
        MITIGO_STORAGE_PROJECT_MB: "10",
        MITIGO_STORAGE_OWNER_MB: "25",
        MITIGO_STORAGE_TOTAL_MB: "200",
      },
      "supabase",
    );
    expect(caps).toMatchObject({ projectMb: 10, ownerMb: 25, totalMb: 200 });
  });

  it("falls back to the default for missing, zero, negative or junk values", () => {
    for (const bad of ["", "0", "-5", "abc", "NaN", "Infinity"]) {
      const caps = storageCaps(
        {
          MITIGO_STORAGE_PROJECT_MB: bad,
          MITIGO_STORAGE_OWNER_MB: bad,
          MITIGO_STORAGE_TOTAL_MB: bad,
        },
        "supabase",
      );
      expect(caps, bad).toMatchObject({
        projectMb: STORAGE_CAP_DEFAULTS.projectMb,
        ownerMb: STORAGE_CAP_DEFAULTS.ownerMb,
        totalMb: STORAGE_CAP_DEFAULTS.totalMb,
      });
    }
  });

  it("summarises the ceilings in MB for /api/state", () => {
    expect(storageCapsSummary({}, "supabase")).toEqual({
      projectMb: 50,
      ownerMb: 100,
      totalMb: 900,
    });
    expect(storageCapsSummary({ MITIGO_STORAGE_TOTAL_MB: "1200" }, "supabase").totalMb).toBe(1200);
  });
});

// The API side: the ceilings are enforced on uploads, nothing already stored
// is deleted, and no project setting can raise them.
import { makeSupabaseStub } from "./supabase-stub.test-helper";
import { vi } from "vitest";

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

const { handleApi } = await import("@/mitigo/api.server.js");

let token = "";
let seq = 0;

async function call(method: string, path: string, body?: any, caller = token) {
  seq += 1;
  const headers: Record<string, string> = {
    authorization: `Bearer ${caller}`,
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
    // response body is not JSON in this stub; ignore
  }
  return { status: res.status, json };
}

function seedAccount(id: string, email: string, name: string) {
  stub.db.profiles = stub.db.profiles || [];
  stub.db.profiles.push({
    id,
    email,
    name,
    job_role: "",
    org: "",
    tz: "UTC",
    skills: "",
    theme: "Dark",
    prefs: {},
    onboarded: true,
    created_at: new Date().toISOString(),
  });
  return stub.addUser(id, email, { full_name: name });
}

async function seedReport(caller = token) {
  const proj = await call("POST", "/api/projects", { name: "Storage cap project" }, caller);
  const pid = proj.json.id as string;
  const rep = await call(
    "POST",
    `/api/projects/${pid}/reports`,
    {
      title: "Cap",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    },
    caller,
  );
  // Address reports by their unique row id: two projects created by the same
  // account both hand out MTG-0001, which is correctly refused as ambiguous.
  return { pid, refId: rep.json.id as string, id: rep.json.id as string };
}

const kb = (n: number) => "A".repeat(n * 1024);

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
  delete process.env.MITIGO_STORAGE_PROJECT_MB;
  delete process.env.MITIGO_STORAGE_OWNER_MB;
  delete process.env.MITIGO_STORAGE_TOTAL_MB;
  token = seedAccount("user-a", "alice@example.com", "Alice");
});

describe("storage ceilings enforced by the API", () => {
  it("refuses an upload that would cross the per-project ceiling, even with the project quota raised", async () => {
    process.env.MITIGO_STORAGE_PROJECT_MB = "1";
    const { pid, refId } = await seedReport();
    // A project manager trying to lift the quota from the UI cannot raise the
    // server ceiling: the setting is accepted but the ceiling still refuses.
    await call("PATCH", `/api/projects/${pid}/rules`, { storageQuotaMb: 10240 });
    const first = await call("POST", `/api/reports/${refId}/files`, {
      name: "a.bin",
      mime: "application/octet-stream",
      b64: kb(700),
    });
    expect(first.status).toBe(200);
    const second = await call("POST", `/api/reports/${refId}/files`, {
      name: "b.bin",
      mime: "application/octet-stream",
      b64: kb(700),
    });
    expect(second.status).toBe(400);
    // The refusal says the project is full and points at a link; the ceiling
    // itself is documented, not printed.
    expect(second.json.error).toMatch(/storage is full for this project/);
    expect(second.json.error).toMatch(/Google Drive/);
    expect(second.json.error).not.toMatch(/\b1\s*MB/);
  });

  it("refuses an upload that would cross the per-owner ceiling across two projects", async () => {
    process.env.MITIGO_STORAGE_OWNER_MB = "1";
    const a = await seedReport();
    const b = await seedReport();
    expect(
      (
        await call("POST", `/api/reports/${a.refId}/files`, {
          name: "a.bin",
          mime: "application/octet-stream",
          b64: kb(700),
        })
      ).status,
    ).toBe(200);
    const over = await call("POST", `/api/reports/${b.refId}/files`, {
      name: "b.bin",
      mime: "application/octet-stream",
      b64: kb(700),
    });
    expect(over.status).toBe(400);
    expect(over.json.error).toMatch(/storage is full for this account/);
    expect(over.json.error).toMatch(/Google Drive/);
    expect(over.json.error).not.toMatch(/\b1\s*MB/);
  });

  it("refuses an upload that would cross the deployment total, and enforces it for ticket and register", async () => {
    process.env.MITIGO_STORAGE_TOTAL_MB = "1";
    const { refId } = await seedReport();
    expect(
      (
        await call("POST", `/api/reports/${refId}/files`, {
          name: "a.bin",
          mime: "application/octet-stream",
          b64: kb(700),
        })
      ).status,
    ).toBe(200);
    const ticket = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "b.bin",
      size: 700 * 1024,
    });
    expect(ticket.status).toBe(400);
    expect(ticket.json.error).toMatch(/storage is full on this deployment/);
    expect(ticket.json.error).toMatch(/OneDrive/);
    expect(ticket.json.error).not.toMatch(/\b1\s*MB/);
  });

  it("blocks only new uploads: existing files stay stored and downloadable, nothing is deleted", async () => {
    process.env.MITIGO_STORAGE_PROJECT_MB = "1";
    const { refId } = await seedReport();
    expect(
      (
        await call("POST", `/api/reports/${refId}/files`, {
          name: "keep.bin",
          mime: "application/octet-stream",
          b64: kb(700),
        })
      ).status,
    ).toBe(200);
    // Lower the ceiling below what is already stored.
    process.env.MITIGO_STORAGE_PROJECT_MB = "0.5";
    const blocked = await call("POST", `/api/reports/${refId}/files`, {
      name: "new.bin",
      mime: "application/octet-stream",
      b64: kb(10),
    });
    expect(blocked.status).toBe(400);
    expect(blocked.json.error).toMatch(/existing files stay downloadable/);
    // The stored row is untouched.
    expect((stub.db.files || []).length).toBe(1);
  });

  it("serialises parallel uploads on a project so together they cannot cross the ceiling", async () => {
    process.env.MITIGO_STORAGE_PROJECT_MB = "1";
    const { refId } = await seedReport();
    // kb(560) base64 decodes to 420 KB of bytes: two fit inside 1 MB, a third
    // would cross it.
    const results = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        call("POST", `/api/reports/${refId}/files`, {
          name: `p${i}.bin`,
          mime: "application/octet-stream",
          b64: kb(560),
        }),
      ),
    );
    const ok = results.filter((r) => r.status === 200).length;
    expect(ok).toBe(2);
    expect(results.filter((r) => r.status === 400).length).toBe(2);
    const total = (stub.db.files || []).reduce((n: number, f: any) => n + Number(f.size || 0), 0);
    expect(total).toBeLessThanOrEqual(1024 * 1024);
  });

  it("reports the driver and the ceilings in /api/state storage", async () => {
    process.env.MITIGO_STORAGE_TOTAL_MB = "300";
    await seedReport();
    const st = await call("GET", "/api/state");
    expect(st.json.storage.caps).toEqual({ projectMb: 50, ownerMb: 100, totalMb: 300 });
    expect(st.json.storage.driver).toBe("supabase");
  });
});
