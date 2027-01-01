// IDrive e2 attachment storage, switched on only by
// MITIGO_STORAGE_DRIVER=idrive, and as a third bucket in the stack
// (B2 -> Tigris -> IDrive e2) when it is configured behind another primary.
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
  mailConfigured: () => true,
  sendMail: async () => ({ ok: true }),
}));

process.env.MITIGO_ENCRYPTION_KEY = "idrive-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import {
  idriveConfig,
  idriveDeleteObject,
  idriveHeadObject,
  idriveOrigin,
  idrivePresign,
} from "@/mitigo/idrive.server.js";
import { storageCaps } from "@/mitigo/storage-caps.js";
import { storageDriver } from "@/mitigo/storage.server.js";
import { stackTotalMb, uploadDriverStack } from "@/mitigo/storage-stack.js";

const IDRIVE_ENV = {
  MITIGO_STORAGE_DRIVER: "idrive",
  IDRIVE_E2_ACCESS_KEY_ID: "idrive-key-id",
  IDRIVE_E2_SECRET_ACCESS_KEY: "idrive-secret",
  IDRIVE_E2_BUCKET: "mitigo-attachments",
  IDRIVE_E2_ENDPOINT: "https://q9z7.va.idrivee2-31.com",
};
const B2_ENV = {
  B2_KEY_ID: "b2-key-id",
  B2_APP_KEY: "b2-app-key",
  B2_BUCKET: "mitigo-attachments",
  B2_ENDPOINT: "https://s3.us-east-005.backblazeb2.com",
  B2_REGION: "us-east-005",
};

const clearAll = () => {
  for (const k of [
    ...Object.keys(IDRIVE_ENV),
    ...Object.keys(B2_ENV),
    "IDRIVE_E2_REGION",
    "TIGRIS_ACCESS_KEY_ID",
    "TIGRIS_SECRET_ACCESS_KEY",
    "TIGRIS_BUCKET",
    "TIGRIS_ENDPOINT",
    "MITIGO_STORAGE_TOTAL_MB",
    "MITIGO_STORAGE_PROJECT_MB",
    "MITIGO_STORAGE_OWNER_MB",
  ])
    delete process.env[k];
};
const setEnv = (env: Record<string, string>) => {
  clearAll();
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
};

const MB = 1024 * 1024;

describe("the IDrive e2 driver", () => {
  afterEach(clearAll);

  it("needs its four settings; the region defaults to us-east-1", () => {
    setEnv(IDRIVE_ENV);
    const cfg = idriveConfig();
    expect(cfg.complete).toBe(true);
    expect(cfg.region).toBe("us-east-1");
    expect(cfg.endpoint).toBe("https://q9z7.va.idrivee2-31.com");
    expect(storageDriver()).toBe("idrive");
    // a plain-http endpoint never activates
    expect(idriveConfig({ ...IDRIVE_ENV, IDRIVE_E2_ENDPOINT: "http://x.example" }).complete).toBe(
      false,
    );
    // missing secret -> the Supabase driver keeps working
    expect(storageDriver({ ...IDRIVE_ENV, IDRIVE_E2_SECRET_ACCESS_KEY: "" })).toBe("supabase");
  });

  it("lifts the deployment ceiling to 10000 MB, and 10000 MB is its own allowance", () => {
    expect(storageCaps({}, "idrive").totalMb).toBe(10000);
    expect(storageCapsSummaryIdrive()).toBe(10000);
  });

  it("addresses the bucket path-style and returns an https origin for the CSP", () => {
    setEnv(IDRIVE_ENV);
    expect(idriveOrigin()).toBe("https://q9z7.va.idrivee2-31.com");
    expect(idriveOrigin({})).toBe("");
  });

  it("presigns, heads and deletes against the configured bucket", async () => {
    setEnv(IDRIVE_ENV);
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: any, init: any) => {
        const req = typeof url === "object" && url && "url" in url ? url : null;
        calls.push(String(req ? req.url : url));
        const method = String((req && req.method) || init?.method || "GET").toUpperCase();
        if (method === "HEAD")
          return new Response(null, {
            status: 200,
            headers: { "content-length": "4096", "content-type": "application/pdf" },
          });
        return new Response(null, { status: 204 });
      }),
    );
    const put = await idrivePresign("PUT", "proj/rep/f-1-file.pdf", { expires: 900 });
    expect(put).toContain(
      "https://q9z7.va.idrivee2-31.com/mitigo-attachments/proj/rep/f-1-file.pdf",
    );
    expect(put).toContain("X-Amz-Signature=");
    const head = await idriveHeadObject("proj/rep/f-1-file.pdf");
    expect(head).toEqual({ size: 4096, mime: "application/pdf" });
    expect(await idriveDeleteObject("proj/rep/f-1-file.pdf")).toBe(true);
    expect(calls.some((u) => u.includes("/mitigo-attachments/"))).toBe(true);
    vi.unstubAllGlobals();
  });

  it("ignores a half-configured e2 bucket in the stack", () => {
    setEnv({ ...B2_ENV, MITIGO_STORAGE_DRIVER: "b2", IDRIVE_E2_ACCESS_KEY_ID: "only-the-id" });
    expect(uploadDriverStack()).toEqual(["b2"]);
  });
});

function storageCapsSummaryIdrive() {
  return storageCaps({}, "idrive").totalMb;
}

describe("the three-bucket stack", () => {
  afterEach(clearAll);

  it("puts IDrive e2 behind B2 and Tigris, and sums all three ceilings", () => {
    setEnv({
      ...B2_ENV,
      ...IDRIVE_ENV,
      MITIGO_STORAGE_DRIVER: "b2",
      TIGRIS_ACCESS_KEY_ID: "tid",
      TIGRIS_SECRET_ACCESS_KEY: "tsec",
      TIGRIS_BUCKET: "mitigo-attachments-tigris",
    });
    expect(uploadDriverStack()).toEqual(["b2", "tigris", "idrive"]);
    expect(stackTotalMb()).toBe(9000 + 5120 + 10000);
    clearAll();
  });

  it("uses e2 as the only bucket when it is the primary", () => {
    setEnv(IDRIVE_ENV);
    expect(uploadDriverStack()).toEqual(["idrive"]);
    expect(stackTotalMb()).toBe(10000);
  });
});

// ---------------------------------------------------------------------------
// The routes: a ticket signs for e2, register verifies with a HEAD, reads and
// deletes follow the row.
// ---------------------------------------------------------------------------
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
  return { status: res.status, json, location: res.headers.get("location") || "" };
}

async function seedReport() {
  const p = await call("POST", "/api/projects", { name: "Idrive" });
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
  clearAll();
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: any, init: any) => {
      const req = typeof url === "object" && url && "url" in url ? url : null;
      const u = String(req ? req.url : url);
      const method = String((req && req.method) || init?.method || "GET").toUpperCase();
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
  clearAll();
});

describe("routes on the IDrive e2 driver", () => {
  it("a ticket signs a PUT to the e2 bucket and register records the driver", async () => {
    setEnv(IDRIVE_ENV);
    const { pid, ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 1024,
    });
    expect(ticket.status).toBe(200);
    expect(ticket.json.driver).toBe("idrive");
    expect(ticket.json.signedUrl).toContain("https://q9z7.va.idrivee2-31.com/mitigo-attachments/");
    const path = ticket.json.path;
    stub.putObject("attachments", path, 1024);
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path,
      driver: "idrive",
      name: "a.bin",
      mime: "application/octet-stream",
    });
    expect(reg.status).toBe(200);
    const row = stub.db.files.find((f: any) => f.storage_path === path);
    expect(row?.storage_driver).toBe("idrive");
    expect(row?.project_id).toBe(pid);
  });

  it("a row recorded in e2 downloads from e2 and deletes only there", async () => {
    setEnv({ ...B2_ENV, ...IDRIVE_ENV, MITIGO_STORAGE_DRIVER: "b2" });
    const { pid, ref } = await seedReport();
    stub.putObject("attachments", `${pid}/${ref}/f_e2-e2.bin`, 1024);
    stub.db.files = [
      {
        id: "f_e2",
        project_id: pid,
        report_id: ref,
        name: "e2.bin",
        mime: "application/octet-stream",
        b64: "",
        size: 1024,
        uploaded_by: "user-a",
        storage_path: `${pid}/${ref}/f_e2-e2.bin`,
        storage_driver: "idrive",
        created_at: new Date().toISOString(),
      },
    ];
    const res = await call("GET", "/api/files/f_e2");
    expect(res.status).toBe(302);
    expect(res.location).toContain("q9z7.va.idrivee2-31.com");
    const del = await call("DELETE", "/api/files/f_e2");
    expect(del.status).toBe(200);
  });

  it("health and state name e2 in the stack", async () => {
    setEnv({ ...B2_ENV, ...IDRIVE_ENV, MITIGO_STORAGE_DRIVER: "b2" });
    await seedReport();
    const st = await call("GET", "/api/state");
    expect(st.json.storage.stack).toEqual(["b2", "idrive"]);
    expect(st.json.storage.caps.totalMb).toBe(9000 + 10000);
    const h = await call("GET", "/api/health");
    expect(h.json.storage.driver).toBe("b2");
    expect(h.json.storage.stack).toEqual(["b2", "idrive"]);
  });
});
