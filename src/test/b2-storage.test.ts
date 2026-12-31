// Task 8: Backblaze B2 attachment storage, switched on only by
// MITIGO_STORAGE_DRIVER=b2. New uploads go to B2; files already in Supabase
// Storage stay readable where they are.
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

process.env.MITIGO_ENCRYPTION_KEY = "b2-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import {
  b2Config,
  b2DeleteObject,
  b2HeadObject,
  b2Origin,
  b2Presign,
  storageDriver,
} from "@/mitigo/storage.server.js";

const B2_ENV = {
  MITIGO_STORAGE_DRIVER: "b2",
  B2_KEY_ID: "key-id-test",
  B2_APP_KEY: "app-key-test",
  B2_BUCKET: "mitigo-attachments",
  B2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
  B2_REGION: "us-west-004",
};

const clearB2 = () => {
  for (const k of Object.keys(B2_ENV)) delete process.env[k];
};
const setB2 = () => {
  for (const [k, v] of Object.entries(B2_ENV)) process.env[k] = v;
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
  const proj = await call("POST", "/api/projects", { name: "B2 project" });
  const pid = proj.json.id as string;
  const rep = await call("POST", `/api/projects/${pid}/reports`, {
    title: "B2 finding",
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
  clearB2();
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
  clearB2();
});

describe("storage driver selection", () => {
  it("stays on Supabase unless every B2 setting is present", () => {
    expect(storageDriver({})).toBe("supabase");
    expect(storageDriver({ MITIGO_STORAGE_DRIVER: "b2" })).toBe("supabase");
    expect(storageDriver({ ...B2_ENV, B2_APP_KEY: "" })).toBe("supabase");
    expect(storageDriver({ ...B2_ENV, B2_ENDPOINT: "http://not-https" })).toBe("supabase");
    expect(storageDriver(B2_ENV)).toBe("b2");
    expect(storageDriver({ ...B2_ENV, MITIGO_STORAGE_DRIVER: "B2 " })).toBe("b2");
    expect(storageDriver({ ...B2_ENV, MITIGO_STORAGE_DRIVER: "supabase" })).toBe("supabase");
  });

  it("reports the endpoint origin only for a complete B2 config", () => {
    expect(b2Origin({})).toBe("");
    expect(b2Origin(B2_ENV)).toBe("https://s3.us-west-004.backblazeb2.com");
    expect(b2Config({ ...B2_ENV, B2_REGION: "" }).region).toBe("us-west-004");
  });
});

describe("B2 presigned URLs and object checks", () => {
  it("signs a PUT URL that names the bucket and object, with a signature in the query", async () => {
    const url = await b2Presign("PUT", "p1/r1/f1-big.bin", { expires: 900, env: B2_ENV });
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://s3.us-west-004.backblazeb2.com");
    expect(parsed.pathname).toBe("/mitigo-attachments/p1/r1/f1-big.bin");
    expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(parsed.searchParams.get("X-Amz-Credential")).toContain("key-id-test/");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    // The secret itself must never appear in the URL.
    expect(url).not.toContain("app-key-test");
  });

  it("read the real stored size with a signed HEAD, and null when absent", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 200,
        headers: { "content-length": "2048", "content-type": "application/octet-stream" },
      }),
    );
    const head = await b2HeadObject("p1/r1/f1.bin", { env: B2_ENV });
    expect(head).toEqual({ size: 2048, mime: "application/octet-stream" });
    const request = fetchMock.mock.calls[0][0] as Request;
    expect(request.method).toBe("HEAD");
    expect(request.url).toBe(
      "https://s3.us-west-004.backblazeb2.com/mitigo-attachments/p1/r1/f1.bin",
    );
    expect(request.headers.get("authorization")).toContain("AWS4-HMAC-SHA256");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await b2HeadObject("p1/r1/missing.bin", { env: B2_ENV })).toBeNull();
  });

  it("deletes through a signed DELETE and never throws", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await b2DeleteObject("p1/r1/f1.bin", { env: B2_ENV })).toBe(true);
    expect((fetchMock.mock.calls[0][0] as Request).method).toBe("DELETE");

    fetchMock.mockRejectedValueOnce(new Error("network down"));
    expect(await b2DeleteObject("p1/r1/f1.bin", { env: B2_ENV })).toBe(false);
  });
});

describe("uploads and downloads with the B2 driver", () => {
  it("keeps using Supabase when the driver is not switched on", async () => {
    const { ref } = await seedReport();
    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "a.bin",
      size: 3_000_000,
    });
    expect(ticket.status).toBe(200);
    expect(ticket.json.driver).toBe("supabase");
    expect(ticket.json.token).toBeTruthy();
    expect(ticket.json.signedUrl).toContain("storage.test/attachments/");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mints a presigned PUT URL instead of a Supabase token, and registers the real stored size", async () => {
    setB2();
    const { pid, ref } = await seedReport();

    const ticket = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "poc.zip",
      size: 1024,
    });
    expect(ticket.status).toBe(200);
    expect(ticket.json.driver).toBe("b2");
    expect(ticket.json.token).toBe("");
    const signed = new URL(ticket.json.signedUrl);
    expect(signed.origin).toBe("https://s3.us-west-004.backblazeb2.com");
    expect(signed.pathname.startsWith(`/mitigo-attachments/${pid}/`)).toBe(true);
    expect(signed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);

    // The client claimed 1024 bytes; the object that actually landed is 5 MB.
    // Register must trust the signed HEAD, not the claim.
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

  it("refuses a register when the upload never reached B2, and removes nothing", async () => {
    setB2();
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

  it("refuses an over-cap B2 upload at register time and deletes the stray object", async () => {
    setB2();
    process.env.MITIGO_STORAGE_PROJECT_MB = "1";
    const { ref } = await seedReport();
    // Ticket is refused already when the claimed size is over the cap.
    const over = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "huge.bin",
      size: 2 * 1024 * 1024,
    });
    expect(over.status).toBe(400);
    // A small claim that turns out to be big: register catches it with the HEAD.
    const small = await call("POST", `/api/reports/${ref}/files/ticket`, {
      name: "liar.bin",
      size: 2048,
    });
    expect(small.status).toBe(200);
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 200, headers: { "content-length": String(2 * 1024 * 1024) } }),
      ) // HEAD
      .mockResolvedValueOnce(new Response(null, { status: 204 })); // DELETE cleanup
    const reg = await call("POST", `/api/reports/${ref}/files/register`, {
      path: small.json.path,
      name: "liar.bin",
    });
    expect(reg.status).toBe(400);
    expect(reg.json.error).toMatch(/storage is full for this project/);
    expect((stub.db.files || []).length).toBe(0);
    const deleteCall = fetchMock.mock.calls.find(
      (c: any[]) => (c[0] as Request).method === "DELETE",
    );
    expect(deleteCall, "the stray object is removed from B2").toBeTruthy();
  });

  it("downloads a B2 object by redirecting to a one-minute presigned GET", async () => {
    setB2();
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
    // HEAD finds the object in B2, so the redirect targets B2.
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
    expect(loc.origin).toBe("https://s3.us-west-004.backblazeb2.com");
    expect(loc.pathname).toBe(`/mitigo-attachments/${ticket.json.path}`);
    expect(loc.searchParams.get("X-Amz-Expires")).toBe("60");
  });

  it("still serves an old Supabase object after the switch to B2", async () => {
    const { ref } = await seedReport();
    // An attachment uploaded while Supabase was the driver.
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

    // Now switch the driver on. B2 does not have the object (HEAD 404).
    setB2();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const dl = await handleApi(
      new Request(`http://localhost/api/files/${reg.json.id}`, {
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "198.51.100.78" },
      }),
    );
    expect(dl.status).toBe(302);
    expect(dl.headers.get("location")).toContain("/signed/attachments/");
  });

  it("deletes a file from B2 and the Supabase copy, so nothing is orphaned", async () => {
    setB2();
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
});

describe("health reports a half-finished B2 switch", () => {
  it("names the missing settings without ever echoing a value", async () => {
    clearB2();
    process.env.MITIGO_STORAGE_DRIVER = "b2";
    process.env.B2_KEY_ID = "key-id-test";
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
    expect(body.storage.wanted).toBe("b2");
    expect(body.storage.missing).toEqual(["B2_APP_KEY", "B2_BUCKET", "B2_ENDPOINT"]);
    expect(JSON.stringify(body)).not.toContain("key-id-test");
  });
});
