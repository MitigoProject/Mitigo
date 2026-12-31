// External PoC links (Google Drive / OneDrive) travel in details.pocLinks and
// are answered straight from the stored report: the server never fetches them.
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

const { handleApi } = await import("@/mitigo/api.server.js");

let token = "";
let seq = 0;
let fetchMock: ReturnType<typeof vi.fn>;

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

async function seedReport(extra: any = {}) {
  const proj = await call("POST", "/api/projects", { name: "PoC links project" });
  const pid = proj.json.id as string;
  const rep = await call("POST", `/api/projects/${pid}/reports`, {
    title: "Finding",
    severity: "Low",
    impact: "i",
    steps: "s",
    poc: "p",
    remediation: "r",
    ...extra,
  });
  return { pid, id: rep.json.id as string, refId: rep.json.refId as string };
}

const LINK = "https://drive.google.com/file/d/abc/view";

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  stub.objects.clear();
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
  fetchMock = vi.fn().mockRejectedValue(new Error("the server must never fetch a PoC link"));
  vi.stubGlobal("fetch", fetchMock);
});

describe("external PoC links", () => {
  it("stores an allowed link on create and returns it in /api/state", async () => {
    const { id } = await seedReport({ details: { pocLinks: LINK } });
    const st = await call("GET", "/api/state");
    const r = st.json.reports.find((x: any) => x.id === id);
    expect(r.pocLinks).toBe(LINK);
    expect(r.description).not.toContain("drive.google.com");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a link on any other host, an http link, or a script URL", async () => {
    const { pid } = await seedReport();
    for (const bad of [
      "https://evil.example/poc.zip",
      "http://drive.google.com/x",
      "javascript:alert(1)",
    ]) {
      const out = await call("POST", `/api/projects/${pid}/reports`, {
        title: "Bad link",
        severity: "Low",
        impact: "i",
        steps: "s",
        poc: "p",
        remediation: "r",
        details: { pocLinks: bad },
      });
      expect(out.status, bad).toBe(400);
    }
  });

  it("keeps the link when an edit does not mention it, and updates it when the edit does", async () => {
    const { id } = await seedReport({ details: { pocLinks: LINK } });
    await call("PATCH", `/api/reports/${id}`, { title: "Renamed" });
    let st = await call("GET", "/api/state");
    expect(st.json.reports.find((x: any) => x.id === id).pocLinks).toBe(LINK);

    await call("PATCH", `/api/reports/${id}`, { details: { pocLinks: "https://1drv.ms/u/s!abc" } });
    st = await call("GET", "/api/state");
    expect(st.json.reports.find((x: any) => x.id === id).pocLinks).toBe("https://1drv.ms/u/s!abc");

    const bad = await call("PATCH", `/api/reports/${id}`, {
      details: { pocLinks: "https://evil.example/x" },
    });
    expect(bad.status).toBe(400);
  });

  it("still lets a reporter upload a file instead of a link", async () => {
    const { id } = await seedReport({ details: { pocLinks: LINK } });
    const up = await call("POST", `/api/reports/${id}/files`, {
      name: "poc.zip",
      mime: "application/zip",
      b64: Buffer.from("PK\u0003\u0004").toString("base64"),
    });
    expect(up.status).toBe(200);
    expect((stub.db.files || []).length).toBe(1);
  });
});

describe("a report reference that exists in two projects", () => {
  it("is refused as ambiguous with the report id named, instead of opening the wrong report", async () => {
    const a = await seedReport();
    const b = await seedReport();
    // Both projects handed out the same reference.
    expect(a.refId).toBe("MTG-0001");
    expect(b.refId).toBe("MTG-0001");
    // Reading by the bare reference is refused as ambiguous (the list still has both).
    const byRef = await call("PATCH", "/api/reports/MTG-0001", { title: "Wrong target" });
    expect(byRef.status).toBe(409);
    expect(byRef.json.error).toMatch(/more than one of your projects/);
    expect(byRef.json.error).toContain(a.id);
    expect(byRef.json.error).toContain(b.id);
    // Neither report was touched.
    const st = await call("GET", "/api/state");
    expect(st.json.reports.map((x: any) => x.title)).toEqual(["Finding", "Finding"]);
    // The unique row id still resolves and edits the right report.
    const byId = await call("PATCH", `/api/reports/${a.id}`, { title: "Edited by id" });
    expect(byId.status).toBe(200);
    const after = await call("GET", "/api/state");
    expect(after.json.reports.find((x: any) => x.id === a.id).title).toBe("Edited by id");
    expect(after.json.reports.find((x: any) => x.id === b.id).title).toBe("Finding");
  });
});
