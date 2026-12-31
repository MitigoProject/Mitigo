// Tigris attachment storage, switched on only by MITIGO_STORAGE_DRIVER=tigris.
// Supabase holds the database and the user data; attachment bytes live in
// object storage. New uploads go to Tigris; files already in the legacy
// Supabase Storage bucket stay readable where they are.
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

process.env.MITIGO_ENCRYPTION_KEY = "tigris-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import { storageCaps } from "@/mitigo/storage-caps.js";
import { storageDriver } from "@/mitigo/storage.server.js";
import {
  tigrisConfig,
  tigrisDeleteObject,
  tigrisHeadObject,
  tigrisOrigin,
  tigrisPresign,
} from "@/mitigo/tigris.server.js";

const TIGRIS_ENV = {
  MITIGO_STORAGE_DRIVER: "tigris",
  TIGRIS_ACCESS_KEY_ID: "tid_test_key",
  TIGRIS_SECRET_ACCESS_KEY: "tsec_test_secret",
  TIGRIS_BUCKET: "mitigo-attachments",
  TIGRIS_ENDPOINT: "https://t3.storage.dev",
};

const clearTigris = () => {
  for (const k of Object.keys(TIGRIS_ENV)) delete process.env[k];
};
const setTigris = () => {
  for (const [k, v] of Object.entries(TIGRIS_ENV)) process.env[k] = v;
};

let token = "";
let seq = 0;
let fetchMock: ReturnType<typeof vi.fn>;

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
    // response body is not JSON in this stub; ignore
  }
  return { status: res.status, json, res };
}

async function seedReport() {
  const proj = await call("POST", "/api/projects", { name: "Tigris project" });
  const pid = proj.json.id as string;
  const rep = await call("POST", `/api/projects/${pid}/reports`, {
    title: "Tigris finding",
    severity: "Low",
    impact: "i",
    steps: "s",
    poc: "p",
    remediation: "r",
  });
  return { pid, ref: rep.json.id as string };
}

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
  clearTigris();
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
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearTigris();
});

describe("Tigris driver selection and configuration", () => {
  it("activates only when every Tigris setting is present and usable", () => {
    expect(storageDriver({})).toBe("supabase");
    expect(storageDriver({ MITIGO_STORAGE_DRIVER: "tigris" })).toBe("supabase");
    expect(storageDriver({ ...TIGRIS_ENV, TIGRIS_SECRET_ACCESS_KEY: "" })).toBe("supabase");
    expect(storageDriver({ ...TIGRIS_ENV, TIGRIS_BUCKET: "has.a.dot" })).toBe("supabase");
    expect(storageDriver({ ...TIGRIS_ENV, TIGRIS_ENDPOINT: "http://not-https" })).toBe("supabase");
    expect(storageDriver(TIGRIS_ENV)).toBe("tigris");
    expect(storageDriver({ ...TIGRIS_ENV, MITIGO_STORAGE_DRIVER: " Tigris " })).toBe("tigris");
    expect(storageDriver({ ...TIGRIS_ENV, MITIGO_STORAGE_DRIVER: "b2" })).toBe("supabase");
  });

  it("defaults the endpoint to t3.storage.dev and always signs region auto", () => {
    const cfg = tigrisConfig({ ...TIGRIS_ENV, TIGRIS_ENDPOINT: "" });
    expect(cfg.endpoint).toBe("https://t3.storage.dev");
    expect(cfg.region).toBe("auto");
    expect(cfg.complete).toBe(true);
  });

  it("uses virtual-hosted URLs, never the path-style form Tigris rejects", () => {
    expect(tigrisOrigin({})).toBe("");
    expect(tigrisOrigin(TIGRIS_ENV)).toBe("https://mitigo-attachments.t3.storage.dev");
    expect(tigrisOrigin({ ...TIGRIS_ENV, TIGRIS_BUCKET: "a.b" })).toBe("");
  });

  it("lifts only the default deployment total to 5120 MB", () => {
    const caps = storageCaps({}, "tigris");
    expect(caps.totalMb).toBe(5120);
    expect(caps.projectMb).toBe(50);
    expect(caps.ownerMb).toBe(100);
    // An explicit override still wins.
    expect(storageCaps({ MITIGO_STORAGE_TOTAL_MB: "300" }, "tigris").totalMb).toBe(300);
  });
});

describe("Tigris presigned URLs and object checks", () => {
  it("signs a PUT URL for the virtual-hosted bucket with the signature in the query", async () => {
    const url = await tigrisPresign("PUT", "p1/r1/f1-big.bin", { expires: 900, env: TIGRIS_ENV });
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://mitigo-attachments.t3.storage.dev");
    expect(parsed.pathname).toBe("/p1/r1/f1-big.bin");
    expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(parsed.searchParams.get("X-Amz-Credential")).toContain("tid_test_key/");
    // Tigris always signs with region "auto".
    expect(parsed.searchParams.get("X-Amz-Credential")).toContain("/auto/s3/");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    // The secret itself must never appear in the URL.
    expect(url).not.toContain("tsec_test_secret");
  });

  it("reads the real stored size with a signed HEAD, and null when absent", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 200,
        headers: { "content-length": "2048", "content-type": "application/octet-stream" },
      }),
    );
    const head = await tigrisHeadObject("p1/r1/f1.bin", { env: TIGRIS_ENV });
    expect(head).toEqual({ size: 2048, mime: "application/octet-stream" });
    const request = fetchMock.mock.calls[0][0] as Request;
    expect(request.method).toBe("HEAD");
    expect(request.url).toBe("https://mitigo-attachments.t3.storage.dev/p1/r1/f1.bin");
    expect(request.headers.get("authorization")).toContain("AWS4-HMAC-SHA256");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await tigrisHeadObject("p1/r1/missing.bin", { env: TIGRIS_ENV })).toBeNull();
  });

  it("deletes through a signed DELETE and never throws", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await tigrisDeleteObject("p1/r1/f1.bin", { env: TIGRIS_ENV })).toBe(true);
    expect((fetchMock.mock.calls[0][0] as Request).method).toBe("DELETE");

    fetchMock.mockRejectedValueOnce(new Error("network down"));
    expect(await tigrisDeleteObject("p1/r1/f1.bin", { env: TIGRIS_ENV })).toBe(false);
  });
});

describe("uploads and downloads with the Tigris driver", () => {
  it("mints a presigned PUT URL and registers the real stored size", async () => {
    setTigris();
    const { pid, ref } = await seedReport();

    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "poc.zip",
      size: 1024,
    });
    expect(ticket.status).toBe(200);
    expect(ticket.json.driver).toBe("tigris");
    expect(ticket.json.token).toBe("");
    const signed = new URL(ticket.json.signedUrl);
    expect(signed.origin).toBe("https://mitigo-attachments.t3.storage.dev");
    expect(signed.pathname).toBe(`/${ticket.json.path}`);
    expect(ticket.json.path.startsWith(`${pid}/`)).toBe(true);
    expect(signed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);

    // The client claimed 1024 bytes; the object that actually landed is 5 MB.
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "content-length": String(5 * 1024 * 1024) } }),
    );
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      name: "poc.zip",
    });
    expect(reg.status).toBe(200);
    const row = (stub.db.files || []).find((f: any) => f.id === reg.json.id);
    expect(row.size).toBe(5 * 1024 * 1024);
    expect(row.storage_path).toBe(ticket.json.path);
    expect(row.b64).toBe("");
  });

  it("refuses a register when the upload never reached Tigris", async () => {
    setTigris();
    const { ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "ghost.bin",
      size: 1024,
    });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      name: "ghost.bin",
    });
    expect(reg.status).toBe(400);
    expect(reg.json.error).toMatch(/did not reach storage/);
    expect((stub.db.files || []).length).toBe(0);
  });

  it("downloads a Tigris object by redirecting to a one-minute presigned GET", async () => {
    setTigris();
    const { ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 2048,
    });
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "content-length": "2048" } }),
    );
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      name: "a.bin",
    });
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "content-length": "2048" } }),
    );
    const dl = await handleApi(
      new Request(`http://localhost/api/files/${reg.json.id}`, {
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "198.51.100.77" },
      }),
    );
    expect(dl.status).toBe(302);
    const loc = new URL(dl.headers.get("location")!);
    expect(loc.origin).toBe("https://mitigo-attachments.t3.storage.dev");
    expect(loc.pathname).toBe(`/${ticket.json.path}`);
    expect(loc.searchParams.get("X-Amz-Expires")).toBe("60");
  });

  it("still serves an old Supabase object after the switch to Tigris", async () => {
    const { ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "old.bin",
      size: 2048,
    });
    stub.putObject("attachments", ticket.json.path, 2048);
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      name: "old.bin",
    });
    expect(reg.status).toBe(200);

    setTigris();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const dl = await handleApi(
      new Request(`http://localhost/api/files/${reg.json.id}`, {
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "198.51.100.78" },
      }),
    );
    expect(dl.status).toBe(302);
    expect(dl.headers.get("location")).toContain("/signed/attachments/");
  });

  it("deletes a file from Tigris and the Supabase copy, so nothing is orphaned", async () => {
    setTigris();
    const { ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 2048,
    });
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "content-length": "2048" } }),
    );
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: ticket.json.path,
      name: "a.bin",
    });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const del = await call("DELETE", `/api/files/${reg.json.id}`);
    expect(del.status).toBe(200);
    expect(fetchMock.mock.calls.some((c: any[]) => (c[0] as Request).method === "DELETE")).toBe(
      true,
    );
    expect((stub.db.files || []).length).toBe(0);
  });

  it("reports the active driver and the 5120 MB ceiling in /api/state", async () => {
    setTigris();
    await seedReport();
    const st = await call("GET", "/api/state");
    expect(st.json.storage.driver).toBe("tigris");
    expect(st.json.storage.caps.totalMb).toBe(5120);
  });
});

describe("health reports a half-finished Tigris switch", () => {
  it("names the missing settings without ever echoing a value", async () => {
    clearTigris();
    process.env.MITIGO_STORAGE_DRIVER = "tigris";
    process.env.TIGRIS_ACCESS_KEY_ID = "tid_test_key";
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const res = await handleApi(
      new Request("http://localhost/api/health", {
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "198.51.100.90" },
      }),
    );
    const body = await res.json();
    expect(body.storage.driver).toBe("supabase");
    expect(body.storage.wanted).toBe("tigris");
    expect(body.storage.missing).toEqual(["TIGRIS_SECRET_ACCESS_KEY", "TIGRIS_BUCKET"]);
    expect(JSON.stringify(body)).not.toContain("tid_test_key");
  });
});
