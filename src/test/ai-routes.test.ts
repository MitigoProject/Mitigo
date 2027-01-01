// The AI routes end to end through the real router and the fake Supabase
// client: what happens with no key, with a server key, with a user's own key,
// when the provider answers 401/429/500, and that a stored key never comes
// back out in a response.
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

process.env.MITIGO_ENCRYPTION_KEY = "ai-test-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";

let token = "";
let seq = 0;

async function call(method: string, path: string, body?: any) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body) headers["content-type"] = "application/json";
  seq += 1;
  headers["x-forwarded-for"] = `198.51.100.${(seq % 50) + 1}`;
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
    json = null;
  }
  return { status: res.status, json, text: JSON.stringify(json ?? "") };
}

const AI_ENV = [
  "GROQ_API_KEY",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "CLOUDFLARE_AI_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "AI_PROVIDER",
  "AI_MODEL",
];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  for (const k of AI_ENV) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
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
  for (const k of AI_ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const okChat = (text: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("AI status", () => {
  it("reports not configured when no key is set anywhere", async () => {
    const r = await call("GET", "/api/ai/status");
    expect(r.status).toBe(200);
    expect(r.json.configured).toBe(false);
    expect(r.json.ownKey).toBe(false);
    expect(r.json.envProviders).toEqual([]);
    // The provider table always ships, with the free-tier terms.
    expect(r.json.providers.length).toBe(4);
    expect(r.json.providers.find((p: any) => p.id === "gemini").trainsOnFree).toBe(true);
  });

  it("names the server provider it found, and never returns the key", async () => {
    process.env.GROQ_API_KEY = "gsk-super-secret-4711";
    const r = await call("GET", "/api/ai/status");
    expect(r.json.configured).toBe(true);
    expect(r.json.provider).toBe("Groq");
    expect(r.text).not.toContain("gsk-super-secret-4711");
  });
});

describe("AI suggestions", () => {
  it("refuses with a clear message when nothing is configured (no 500)", async () => {
    const r = await call("POST", "/api/ai/suggest", {
      task: "remediation",
      finding: { title: "IDOR" },
    });
    expect(r.status).toBe(503);
    expect(r.json.error).toMatch(/GROQ_API_KEY/);
    expect(r.json.error).toMatch(/Settings/);
  });

  it("validates the task and the finding before calling a provider", async () => {
    const noTask = await call("POST", "/api/ai/suggest", { task: "nope", finding: { title: "x" } });
    expect(noTask.status).toBe(400);
    const noTitle = await call("POST", "/api/ai/suggest", { task: "remediation", finding: {} });
    expect(noTitle.status).toBe(400);
  });

  it("returns a proposal from the provider and never writes to a report", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    const fetchMock = vi.fn(async () =>
      okChat(JSON.stringify({ remediation: "Use a parameterised query." })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const r = await call("POST", "/api/ai/suggest", {
      task: "remediation",
      finding: { title: "SQL injection", remediation: "" },
    });
    expect(r.status).toBe(200);
    expect(r.json.patch.remediation).toBe("Use a parameterised query.");
    expect(r.json.provider).toBe("Groq");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer gsk_x");
    // No report row was created by a suggestion.
    expect((stub.db.reports || []).length).toBe(0);
  });

  it("does not overwrite text the reporter already wrote", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okChat('{"remediation":"Model text"}')),
    );
    const r = await call("POST", "/api/ai/suggest", {
      task: "remediation",
      finding: { title: "XSS", remediation: "My own remediation" },
    });
    expect(r.json.patch.remediation).toBeUndefined();
    expect(r.json.ignored).toContain("remediation");
  });

  it("turns a provider refusal into a clear 503, a quota into 429, and never echoes the prompt", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("invalid api key", { status: 401 })),
    );
    const refused = await call("POST", "/api/ai/suggest", {
      task: "remediation",
      finding: { title: "SECRET-FINDING-TITLE" },
    });
    expect(refused.status).toBe(503);
    expect(refused.json.error).toMatch(/refused the key/);
    expect(refused.text).not.toContain("SECRET-FINDING-TITLE");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("slow down", { status: 429 })),
    );
    const quota = await call("POST", "/api/ai/suggest", {
      task: "remediation",
      finding: { title: "x" },
    });
    expect(quota.status).toBe(429);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("boom", { status: 500 })),
    );
    const down = await call("POST", "/api/ai/suggest", {
      task: "remediation",
      finding: { title: "x" },
    });
    expect(down.status).toBe(502);
  });

  it("fills nothing when the model answer is not JSON", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okChat("I cannot help with that.")),
    );
    const r = await call("POST", "/api/ai/suggest", {
      task: "impact",
      finding: { title: "x", impact: "" },
    });
    expect(r.status).toBe(200);
    expect(r.json.patch).toEqual({});
  });
});

describe("a user's own free key", () => {
  it("stores the key encrypted, uses it before the server key, and never returns it", async () => {
    process.env.GROQ_API_KEY = "server-key";
    const save = await call("PATCH", "/api/me/ai-key", {
      provider: "openrouter",
      apiKey: "sk-or-own-9",
    });
    expect(save.status).toBe(200);
    expect(save.json.ownKey).toBe(true);
    expect(save.text).not.toContain("sk-or-own-9");

    // The row holds ciphertext, not the key itself.
    const row = (stub.db.profiles || []).find((p: any) => p.id === "user-a");
    expect(row.prefs.ai.keyEnc).toBeTruthy();
    expect(JSON.stringify(row.prefs.ai)).not.toContain("sk-or-own-9");

    // /api/me must not hand the ciphertext to the browser either.
    const me = await call("GET", "/api/me");
    expect(me.text).not.toContain("keyEnc");

    const fetchMock = vi.fn(async () => okChat('{"impact":"Data exposure"}'));
    vi.stubGlobal("fetch", fetchMock);
    const r = await call("POST", "/api/ai/suggest", {
      task: "impact",
      finding: { title: "x", impact: "" },
    });
    expect(r.status).toBe(200);
    expect(r.json.provider).toBe("OpenRouter (free models)");
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer sk-or-own-9");
  });

  it("needs the account id for Cloudflare and refuses a key too long", async () => {
    const noAcct = await call("PATCH", "/api/me/ai-key", {
      provider: "cloudflare",
      apiKey: "cf-token",
    });
    expect(noAcct.status).toBe(400);
    const tooLong = await call("PATCH", "/api/me/ai-key", {
      provider: "groq",
      apiKey: "x".repeat(500),
    });
    expect(tooLong.status).toBe(400);
    const unknown = await call("PATCH", "/api/me/ai-key", { provider: "evil", apiKey: "k" });
    expect(unknown.status).toBe(400);
  });

  it("can be removed, after which the server key applies again", async () => {
    process.env.GROQ_API_KEY = "server-key";
    await call("PATCH", "/api/me/ai-key", { provider: "openrouter", apiKey: "sk-or-own-9" });
    const gone = await call("DELETE", "/api/me/ai-key");
    expect(gone.status).toBe(200);
    expect(gone.json.ownKey).toBe(false);
    const status = await call("GET", "/api/ai/status");
    expect(status.json.provider).toBe("Groq");
    expect(status.json.ownKey).toBe(false);
  });

  it("a signed-in stranger cannot read another account's key", async () => {
    await call("PATCH", "/api/me/ai-key", { provider: "groq", apiKey: "gsk-alice-private" });
    // Bob has his own (empty) profile: his status is his own.
    stub.db.profiles.push({
      id: "user-b",
      email: "bob@example.com",
      name: "Bob",
      job_role: "",
      org: "",
      tz: "UTC",
      skills: "",
      theme: "Dark",
      prefs: {},
      onboarded: true,
      created_at: new Date().toISOString(),
    });
    token = stub.addUser("user-b", "bob@example.com", { full_name: "Bob" });
    const status = await call("GET", "/api/ai/status");
    expect(status.json.ownKey).toBe(false);
    expect(status.text).not.toContain("gsk-alice-private");
  });
});

describe("whole-report drafting", () => {
  it("refuses an empty brief and an unconfigured deployment", async () => {
    const empty = await call("POST", "/api/ai/report", { brief: "   " });
    expect(empty.status).toBe(400);
    const off = await call("POST", "/api/ai/report", { brief: "IDOR on /orders" });
    expect(off.status).toBe(503);
    expect(off.json.error).toMatch(/GROQ_API_KEY/);
  });

  it("returns a whole draft from the provider and writes no row", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okChat(
          JSON.stringify({
            title: "IDOR in order lookup",
            type: "Broken access control",
            endpoint: "/api/orders/:id",
            cwe: "CWE-639",
            severity: "High",
            description: "Any signed-in user can read another tenant's order.",
            steps: "1. Sign in as A\n2. Request B's order",
            remediation: "Enforce ownership on the order lookup.",
            secret: "nope",
          }),
        ),
      ),
    );
    const r = await call("POST", "/api/ai/report", { brief: "IDOR on /api/orders/:id" });
    expect(r.status).toBe(200);
    expect(r.json.draft.title).toBe("IDOR in order lookup");
    expect(r.json.draft.severity).toBe("High");
    expect(r.json.draft.secret).toBeUndefined();
    expect(r.json.provider).toBe("Groq");
    expect((stub.db.reports || []).length).toBe(0);
  });

  it("a non-JSON reply yields an empty draft rather than a 500", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okChat("I cannot help with that.")),
    );
    const r = await call("POST", "/api/ai/report", { brief: "IDOR" });
    expect(r.status).toBe(200);
    expect(r.json.draft).toEqual({});
    expect(r.json.filled).toEqual([]);
  });

  it("maps a provider failure the same way as the suggestion route", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("rate limited", { status: 429 })),
    );
    const r = await call("POST", "/api/ai/report", { brief: "IDOR on SECRET-PATH" });
    expect(r.status).toBe(429);
    expect(r.text).not.toContain("SECRET-PATH");
  });
});

describe("docs guidance route", () => {
  it("answers from the guide with no AI configured at all", async () => {
    const r = await call("POST", "/api/docs/ask", {
      question: "how do I restore a deleted project",
    });
    expect(r.status).toBe(200);
    expect(r.json.docsOnly).toBe(true);
    expect(r.json.sources.length).toBeGreaterThan(0);
    for (const s of r.json.sources) {
      expect(s.slug).toMatch(/^[a-z0-9-]+$/);
      expect(s.title.length).toBeGreaterThan(0);
    }
  });

  it("refuses an empty question and reports a no-match without calling a provider", async () => {
    const empty = await call("POST", "/api/docs/ask", { question: "  " });
    expect(empty.status).toBe(400);
    process.env.GROQ_API_KEY = "gsk_x";
    const fetchMock = vi.fn(async () => okChat('{"answer":"x"}'));
    vi.stubGlobal("fetch", fetchMock);
    const none = await call("POST", "/api/docs/ask", { question: "zzzzqqq" });
    expect(none.status).toBe(200);
    expect(none.json.noMatch).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the provider when configured, and cites only the excerpts it sent", async () => {
    process.env.GROQ_API_KEY = "gsk_x";
    const fetchMock = vi.fn(async () =>
      okChat(
        JSON.stringify({
          answer: "Open the Trash view on the Projects page.",
          sources: ["made-up-slug", "trash-and-restore"],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const r = await call("POST", "/api/docs/ask", {
      question: "how do I restore a deleted project",
    });
    expect(r.status).toBe(200);
    expect(r.json.docsOnly).toBe(false);
    expect(r.json.answer).toContain("Trash");
    // The invented slug is dropped; every source is one of the excerpts sent.
    for (const s of r.json.sources) expect(s.slug).toBe("trash-and-restore");
    const [, init] = fetchMock.mock.calls[0] as any;
    expect(init.headers.Authorization).toBe("Bearer gsk_x");
    expect(init.body).toContain("[trash-and-restore]");
  });
});
