// Two attachment buckets, one stack: Backblaze B2 first (its own allowance
// fills first), Tigris behind it as overflow. A file's bucket is recorded on
// its row so reads and deletes always go to the bucket that actually holds it,
// and the deployment ceiling is the sum of the stack's allowances.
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

process.env.MITIGO_ENCRYPTION_KEY = "stack-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import {
  stackBudgetMb,
  stackTotalMb,
  uploadDriverStack,
  objectDriverReady,
  pickUploadDriver,
} from "@/mitigo/storage-stack.js";

const B2 = {
  MITIGO_STORAGE_DRIVER: "b2",
  B2_KEY_ID: "keyid",
  B2_APP_KEY: "appkey",
  B2_BUCKET: "mitigo-attachments",
  B2_ENDPOINT: "https://s3.us-east-005.backblazeb2.com",
  B2_REGION: "us-east-005",
};
const TIGRIS = {
  TIGRIS_ACCESS_KEY_ID: "tid_test",
  TIGRIS_SECRET_ACCESS_KEY: "tsec_test",
  TIGRIS_BUCKET: "mitigo-attachments-tigris",
  TIGRIS_ENDPOINT: "https://t3.storage.dev",
};
const ALL = { ...B2, ...TIGRIS };
const CAPS_KEYS = [
  "MITIGO_STORAGE_TOTAL_MB",
  "MITIGO_STORAGE_PROJECT_MB",
  "MITIGO_STORAGE_OWNER_MB",
  "MITIGO_STORAGE_DRIVER",
];
const clearEnv = () => {
  for (const k of [...Object.keys(ALL), ...CAPS_KEYS]) delete process.env[k];
};
const setEnv = (env: Record<string, string>) => {
  clearEnv();
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
};

const MB = 1024 * 1024;

describe("the upload stack", () => {
  afterEach(clearEnv);

  it("is just the primary when only one bucket is configured", () => {
    setEnv(B2);
    expect(uploadDriverStack()).toEqual(["b2"]);
    setEnv({ ...TIGRIS, MITIGO_STORAGE_DRIVER: "tigris" });
    expect(uploadDriverStack()).toEqual(["tigris"]);
    expect(uploadDriverStack({})).toEqual(["supabase"]);
  });

  it("puts a configured second bucket behind the primary (B2 first, Tigris overflow)", () => {
    setEnv(ALL);
    expect(uploadDriverStack()).toEqual(["b2", "tigris"]);
  });

  it("ignores a half-configured overflow bucket", () => {
    setEnv({ ...B2, TIGRIS_ACCESS_KEY_ID: "tid_only" });
    expect(uploadDriverStack()).toEqual(["b2"]);
    expect(objectDriverReady("tigris")).toBe(false);
  });

  it("sums the allowances of the stack into the deployment ceiling", () => {
    setEnv(ALL);
    const b = stackBudgetMb();
    expect(b.stack).toEqual(["b2", "tigris"]);
    expect(b.primaryMb).toBe(9000);
    expect(b.totalMb).toBe(9000 + 5120);
    expect(stackTotalMb()).toBe(14120);
    // A single driver keeps its own allowance.
    setEnv(B2);
    expect(stackTotalMb()).toBe(9000);
    expect(stackBudgetMb().primaryMb).toBe(9000);
  });

  it("an explicit operator override still wins over the stack total", () => {
    setEnv({ ...ALL, MITIGO_STORAGE_TOTAL_MB: "100" });
    expect(stackTotalMb()).toBe(100);
  });

  it("fills the primary until its allowance is used, then spills", () => {
    setEnv(ALL);
    expect(pickUploadDriver(process.env, 0, 10 * MB)).toBe("b2");
    expect(pickUploadDriver(process.env, 8990 * MB, 5 * MB)).toBe("b2");
    // crossing the 9000 MB allowance spills to Tigris
    expect(pickUploadDriver(process.env, 8999 * MB, 10 * MB)).toBe("tigris");
    expect(pickUploadDriver(process.env, 12000 * MB, 10 * MB)).toBe("tigris");
  });

  it("a single-driver deployment never spills", () => {
    setEnv(B2);
    expect(pickUploadDriver(process.env, 9999 * MB, 10 * MB)).toBe("b2");
  });
});

// ---------------------------------------------------------------------------
// The routes: a ticket signs for the stack's chosen bucket, register records
// the bucket on the row, and reads/deletes follow the row.
// ---------------------------------------------------------------------------
let token = "";
let seq = 0;
let fetchCalls: Array<{ url: string; method: string }> = [];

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
  return { status: res.status, json, location: res.headers.get("location") || "" };
}

async function seedReport() {
  const p = await call("POST", "/api/projects", { name: "Stack" });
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
  clearEnv();
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
  fetchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: any, init: any) => {
      // aws4fetch hands fetch a Request object, not a URL string.
      const req = typeof url === "object" && url && "url" in url ? url : null;
      const u = String(req ? req.url : url);
      const method = String((req && req.method) || init?.method || "GET").toUpperCase();
      fetchCalls.push({ url: u, method });
      // The object stores are faked with the Map stub.putObject fills: a HEAD
      // answers when the path is present (404 when it is not), a DELETE removes
      // it, and a presigned PUT is treated as received.
      const match = [...stub.objects.keys()].find((key) => u.includes(key.split("/").pop()!));
      if (method === "HEAD") {
        if (!match) return new Response(null, { status: 404 });
        const known = stub.objects.get(match)!;
        return new Response(null, {
          status: 200,
          headers: {
            "content-length": String(known.size ?? 10),
            "content-type": known.contentType || "application/octet-stream",
          },
        });
      }
      if (method === "DELETE") {
        if (match) stub.objects.delete(match);
        return new Response(null, { status: match ? 204 : 404 });
      }
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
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

afterEach(() => {
  vi.unstubAllGlobals();
  clearEnv();
});

describe("tickets sign for the bucket the stack picks", () => {
  it("uses B2 while the deployment has room, and reports it", async () => {
    setEnv(ALL);
    const { ref } = await seedReport();
    const res = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 1024,
    });
    expect(res.status).toBe(200);
    expect(res.json.driver).toBe("b2");
    expect(res.json.signedUrl).toContain("s3.us-east-005.backblazeb2.com");
  });

  it("spills the ticket to Tigris once B2 has used its allowance", async () => {
    // The seeded 8999 MB file has to be legal for its project and owner, so the
    // per-project/per-owner ceilings are raised for this test; the point being
    // tested is the deployment ceiling spilling into the overflow bucket.
    setEnv({ ...ALL, MITIGO_STORAGE_PROJECT_MB: "50000", MITIGO_STORAGE_OWNER_MB: "50000" });
    const { pid, ref } = await seedReport();
    // Pretend the deployment already holds 8999 MB in B2.
    stub.db.files = [
      {
        id: "f_huge",
        project_id: pid,
        report_id: ref,
        name: "huge.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 8999 * MB,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_huge-huge.bin`,
        storage_driver: "b2",
        created_at: new Date().toISOString(),
      },
    ];
    const res = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "b.bin",
      size: 10 * MB,
    });
    expect(res.status).toBe(200);
    expect(res.json.driver).toBe("tigris");
    expect(res.json.signedUrl).toContain("mitigo-attachments-tigris.t3.storage.dev");
  });

  it("refuses once the whole stack is full, with the plain storage-full message", async () => {
    setEnv({ ...ALL, MITIGO_STORAGE_PROJECT_MB: "50000", MITIGO_STORAGE_OWNER_MB: "50000" });
    const { pid, ref } = await seedReport();
    stub.db.files = [
      {
        id: "f_full",
        project_id: pid,
        report_id: ref,
        name: "full.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 14121 * MB, // over the 9000 + 5120 stack total
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_full-full.bin`,
        storage_driver: "tigris",
        created_at: new Date().toISOString(),
      },
    ];
    const res = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "c.bin",
      size: 10 * MB,
    });
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/storage is full on this deployment/);
    expect(res.json.error).toMatch(/Google Drive/);
  });

  it("still refuses an upload over the FIRST bucket's allowance for a project", async () => {
    setEnv(ALL);
    const { pid, ref } = await seedReport();
    // This project is over its own 50 MB project ceiling, and the stack total
    // being higher must not let it through.
    stub.db.files = [
      {
        id: "f_big",
        project_id: pid,
        report_id: ref,
        name: "big.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 60 * MB,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_big-big.bin`,
        storage_driver: "b2",
        created_at: new Date().toISOString(),
      },
    ];
    const res = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "d.bin",
      size: 1024,
    });
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/storage is full for this project/);
  });
});

describe("register records the bucket on the row", () => {
  it("stores storage_driver from the ticket, after verifying the object with a HEAD", async () => {
    setEnv(ALL);
    const { pid, ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 1024,
    });
    const path = ticket.json.path;
    stub.putObject("attachments", path, 2048);
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path,
      driver: "b2",
      name: "a.bin",
      mime: "application/octet-stream",
    });
    if (reg.status !== 200) console.log("REGISTER ERROR", JSON.stringify(reg.json));
    expect(reg.status).toBe(200);
    const row = stub.db.files.find((f: any) => f.storage_path === path);
    expect(row?.storage_driver).toBe("b2");
    // the HEAD checked the B2 endpoint, not Tigris
    expect(fetchCalls.some((c) => c.method === "HEAD" && c.url.includes("backblazeb2"))).toBe(true);
  });

  it("ignores a driver that is not on the stack and falls back to the primary", async () => {
    setEnv(ALL);
    const { ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 1024,
    });
    stub.putObject("attachments", ticket.json.path, 1024);
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      driver: "supabase", // not on the stack; the primary is B2
      name: "a.bin",
    });
    expect(reg.status).toBe(200);
    const row = stub.db.files.find((f: any) => f.storage_path === ticket.json.path);
    expect(row?.storage_driver).toBe("b2");
  });

  it("records the tigris bucket when the ticket spilled there", async () => {
    setEnv({ ...ALL, MITIGO_STORAGE_PROJECT_MB: "50000", MITIGO_STORAGE_OWNER_MB: "50000" });
    const { pid, ref } = await seedReport();
    stub.db.files = [
      {
        id: "f_huge",
        project_id: pid,
        report_id: ref,
        name: "huge.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 8999 * MB,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_huge-huge.bin`,
        storage_driver: "b2",
        created_at: new Date().toISOString(),
      },
    ];
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "spill.bin",
      size: 10 * MB,
    });
    expect(ticket.json.driver).toBe("tigris");
    stub.putObject("attachments", ticket.json.path, 10 * MB);
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      driver: "tigris",
      name: "spill.bin",
    });
    expect(reg.status).toBe(200);
    const row = stub.db.files.find((f: any) => f.storage_path === ticket.json.path);
    expect(row?.storage_driver).toBe("tigris");
  });
});

describe("reads and deletes follow the row's bucket", () => {
  it("a row recorded in tigris downloads from Tigris even while B2 is the primary", async () => {
    setEnv(ALL);
    const { pid, ref } = await seedReport();
    stub.db.files = [
      {
        id: "f_tig",
        project_id: pid,
        report_id: ref,
        name: "t.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 1024,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_tig-t.bin`,
        storage_driver: "tigris",
        created_at: new Date().toISOString(),
      },
    ];
    stub.putObject("attachments", `${pid}/${ref}/f_tig-t.bin`, 1024);
    const res = await call("GET", "/api/files/f_tig");
    expect(res.status).toBe(302);
    expect(res.location).toContain("mitigo-attachments-tigris.t3.storage.dev");
  });

  it("a legacy row with no recorded bucket still downloads (falls back across the stack)", async () => {
    setEnv(ALL);
    const { pid, ref } = await seedReport();
    stub.db.files = [
      {
        id: "f_old",
        project_id: pid,
        report_id: ref,
        name: "old.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 1024,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_old-old.bin`,
        storage_driver: "",
        created_at: new Date().toISOString(),
      },
    ];
    stub.putObject("attachments", `${pid}/${ref}/f_old-old.bin`, 1024);
    const res = await call("GET", "/api/files/f_old");
    expect(res.status).toBe(302);
    expect(res.location).toContain("backblazeb2");
  });

  it("deleting a tigris row removes the object from Tigris, not B2", async () => {
    setEnv(ALL);
    const { pid, ref } = await seedReport();
    stub.db.files = [
      {
        id: "f_del",
        project_id: pid,
        report_id: ref,
        name: "d.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 1024,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_del-d.bin`,
        storage_driver: "tigris",
        created_at: new Date().toISOString(),
      },
    ];
    const res = await call("DELETE", "/api/files/f_del");
    expect(res.status).toBe(200);
    const deletes = fetchCalls.filter((c) => c.method === "DELETE");
    expect(deletes.some((c) => c.url.includes("tigris"))).toBe(true);
    expect(deletes.some((c) => c.url.includes("backblazeb2"))).toBe(false);
  });
});

describe("state and health report the stack", () => {
  it("/api/state carries the stack and the summed ceiling", async () => {
    setEnv(ALL);
    await seedReport();
    const st = await call("GET", "/api/state");
    expect(st.json.storage.stack).toEqual(["b2", "tigris"]);
    expect(st.json.storage.caps.totalMb).toBe(14120);
  });

  it("/api/health names the stack and a half-configured overflow bucket", async () => {
    setEnv({ ...B2, TIGRIS_ACCESS_KEY_ID: "tid_only" });
    await seedReport();
    const res = await call("GET", "/api/health");
    expect(res.json.storage.driver).toBe("b2");
    expect(res.json.storage.overflowIncomplete).toEqual([
      { driver: "tigris", missing: ["TIGRIS_SECRET_ACCESS_KEY", "TIGRIS_BUCKET"] },
    ]);
    expect(JSON.stringify(res.json)).not.toContain("tid_only");
  });
});
