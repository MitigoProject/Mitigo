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
  mailConfigured: () => true,
  sendMail: async () => ({ ok: true }),
}));

import { handleApi } from "@/mitigo/api.server.js";

let token = "";
let clientSeq = 0;

function seedAccount() {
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
  return stub.addUser("user-a", "alice@example.com", { full_name: "Alice" });
}

async function call(method: string, path: string, body?: any, rawToken = token) {
  const headers: Record<string, string> = { authorization: `Bearer ${rawToken}` };
  if (body) headers["content-type"] = "application/json";
  headers["x-forwarded-for"] = `198.51.100.${(clientSeq % 50) + 1}`;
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
  const proj = await call("POST", "/api/projects", { name: "Storage" });
  const pid = proj.json.id as string;
  const rep = await call("POST", `/api/projects/${pid}/reports`, {
    title: "Ticket",
    severity: "Low",
    impact: "i",
    steps: "s",
    poc: "p",
    remediation: "r",
  });
  return { pid, refId: rep.json.refId as string };
}

beforeEach(() => {
  clientSeq += 1;
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
  token = seedAccount();
});

describe("direct-to-storage attachments", () => {
  it("mints a signed ticket, registers the upload and stores only metadata", async () => {
    const { pid, refId } = await seedReport();

    const ticket = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "big.bin",
      size: 9 * 1024 * 1024,
    });
    expect(ticket.status).toBe(200);
    expect(ticket.json.token).toBeTruthy();
    expect(ticket.json.path.startsWith(`${pid}/`)).toBe(true);

    stub.putObject("attachments", ticket.json.path, 9 * 1024 * 1024, "application/octet-stream");
    const reg = await call("POST", `/api/reports/${refId}/files/register`, {
      path: ticket.json.path,
      name: "big.bin",
      mime: "application/octet-stream",
    });
    expect(reg.status).toBe(200);
    expect(reg.json.id).toBeTruthy();

    const row = (stub.db.files || []).find((f: any) => f.id === reg.json.id);
    expect(row).toBeTruthy();
    expect(row.b64).toBe("");
    expect(row.storage_path).toBe(ticket.json.path);
    expect(row.size).toBe(9 * 1024 * 1024);
  });

  it("refuses a ticket over the per-file cap and over the project quota", async () => {
    const { pid, refId } = await seedReport();

    const tooBig = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "huge.bin",
      size: 26 * 1024 * 1024,
    });
    expect(tooBig.status).toBe(400);
    expect(tooBig.json.error).toMatch(/under 25 MB/);

    await call("PATCH", `/api/projects/${pid}/rules`, { storageQuotaMb: 10 });
    const first = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "a.bin",
      size: 7 * 1024 * 1024,
    });
    expect(first.status).toBe(200);
    stub.putObject("attachments", first.json.path, 7 * 1024 * 1024);
    expect(
      (
        await call("POST", `/api/reports/${refId}/files/register`, {
          path: first.json.path,
          name: "a.bin",
        })
      ).status,
    ).toBe(200);

    const second = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "b.bin",
      size: 5 * 1024 * 1024,
    });
    expect(second.status).toBe(400);
    expect(second.json.error).toMatch(/10 MB of storage/);
  });

  it("re-checks the quota at register time and removes the stray object", async () => {
    const { pid, refId } = await seedReport();
    await call("PATCH", `/api/projects/${pid}/rules`, { storageQuotaMb: 5 });
    const ticket = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "a.bin",
      size: 4 * 1024 * 1024,
    });
    expect(ticket.status).toBe(200);

    // The quota is lowered between ticket and register.
    await call("PATCH", `/api/projects/${pid}/rules`, { storageQuotaMb: 1 });
    stub.putObject("attachments", ticket.json.path, 4 * 1024 * 1024);
    const reg = await call("POST", `/api/reports/${refId}/files/register`, {
      path: ticket.json.path,
      name: "a.bin",
    });
    expect(reg.status).toBe(400);
    expect(reg.json.error).toMatch(/of storage/);
    expect(stub.objects.has(`attachments/${ticket.json.path}`)).toBe(false);
  });

  it("rejects a register path that belongs to another report", async () => {
    const { pid, refId } = await seedReport();
    const other = await call("POST", `/api/projects/${pid}/reports`, {
      title: "Second",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    });
    const ticket = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "a.bin",
      size: 1024,
    });
    stub.putObject("attachments", ticket.json.path, 1024);
    const reg = await call("POST", `/api/reports/${other.json.refId}/files/register`, {
      path: ticket.json.path,
      name: "a.bin",
    });
    expect(reg.status).toBe(400);
    expect(reg.json.error).toMatch(/Unrecognised attachment path/);
  });

  it("downloads a stored file by redirecting to a short-lived signed URL and deletes the object", async () => {
    const { refId } = await seedReport();
    const ticket = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "a.bin",
      size: 2048,
    });
    stub.putObject("attachments", ticket.json.path, 2048);
    const reg = await call("POST", `/api/reports/${refId}/files/register`, {
      path: ticket.json.path,
      name: "a.bin",
    });

    const dl = await handleApi(
      new Request(`http://localhost/api/files/${reg.json.id}`, {
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "198.51.100.9" },
      }),
    );
    expect(dl.status).toBe(302);
    expect(dl.headers.get("location")).toContain("/signed/attachments/");

    await call("DELETE", `/api/files/${reg.json.id}`);
    expect(stub.objects.has(`attachments/${ticket.json.path}`)).toBe(false);
  });

  it("serves legacy inline rows from their b64 body", async () => {
    const { pid, refId } = await seedReport();
    const rep = (stub.db.reports || []).find((r: any) => r.ref_id === refId);
    stub.db.files = [
      {
        id: "f-legacy",
        project_id: pid,
        report_id: rep.id,
        name: "old.txt",
        mime: "text/plain",
        b64: Buffer.from("hello").toString("base64"),
        size: 5,
        uploaded_by: "user-a",
        created_at: new Date().toISOString(),
      },
    ];
    const dl = await handleApi(
      new Request("http://localhost/api/files/f-legacy", {
        headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "198.51.100.11" },
      }),
    );
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("hello");
  });

  it("reports per-project storage in /api/state", async () => {
    const { pid, refId } = await seedReport();
    const ticket = await call("POST", `/api/reports/${refId}/files/ticket`, {
      name: "a.bin",
      size: 4096,
    });
    stub.putObject("attachments", ticket.json.path, 4096);
    await call("POST", `/api/reports/${refId}/files/register`, {
      path: ticket.json.path,
      name: "a.bin",
    });
    const st = await call("GET", "/api/state");
    expect(st.json.storage.byProject[pid].bytes).toBe(4096);
    expect(st.json.storage.byProject[pid].maxFileSizeMb).toBe(25);
    expect(st.json.storage.totalBytes).toBe(4096);
  });
});
