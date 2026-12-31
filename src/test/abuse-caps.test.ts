// Abuse caps are deployment policy, not tenant settings: nothing a project
// manager can change raises them. These tests pin the defaults, the env
// overrides (with junk values falling back), the allowlist, and the two
// endpoints that enforce them: the daily report cap on POST
// /api/projects/:pid/reports and the per-address signup check.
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

process.env.MITIGO_ENCRYPTION_KEY = "abuse-cap-key-0123456789abcdef0123456789abcdef";

import { handleApi } from "@/mitigo/api.server.js";
import {
  ABUSE_CAP_DEFAULTS,
  ABUSE_WINDOW_MS,
  abuseCaps,
  abuseWindowStart,
  allowlistedEmail,
  capReached,
  parseAllowlist,
  reportCapMessage,
  signupCapMessage,
} from "@/mitigo/abuse-caps.js";

const ENV_KEYS = [
  "MITIGO_DAILY_REPORTS_PER_USER",
  "MITIGO_SIGNUPS_PER_IP_PER_DAY",
  "MITIGO_SIGNUP_ALLOWLIST",
  "MITIGO_REPORT_CAP_ALLOWLIST",
];
const saved: Record<string, string | undefined> = {};

let token = "";
let seq = 0;

async function call(method: string, path: string, body?: any, as = token, ip = "") {
  seq += 1;
  const headers: Record<string, string> = {
    "x-forwarded-for": ip || `198.51.100.${(seq % 50) + 1}`,
  };
  if (as) headers.authorization = `Bearer ${as}`;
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
    /* non-JSON body */
  }
  return { status: res.status, json };
}

async function seedProject() {
  const p = await call("POST", "/api/projects", { name: "Caps project" });
  return p.json.id as string;
}

beforeEach(() => {
  for (const k of Object.keys(stub.db)) delete stub.db[k];
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
    ),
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
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("abuse caps configuration", () => {
  it("defaults to 30 reports a day per person and 4 signups a day per address", () => {
    expect(ABUSE_CAP_DEFAULTS).toEqual({ dailyReportsPerUser: 30, signupsPerIpPerDay: 4 });
    const caps = abuseCaps({});
    expect(caps.dailyReportsPerUser).toBe(30);
    expect(caps.signupsPerIpPerDay).toBe(4);
    expect(caps.windowMs).toBe(24 * 60 * 60 * 1000);
  });

  it("reads overrides from the environment and ignores junk", () => {
    expect(abuseCaps({ MITIGO_DAILY_REPORTS_PER_USER: "5" }).dailyReportsPerUser).toBe(5);
    for (const bad of ["", "0", "-3", "abc", "NaN"]) {
      expect(abuseCaps({ MITIGO_DAILY_REPORTS_PER_USER: bad }).dailyReportsPerUser).toBe(30);
      expect(abuseCaps({ MITIGO_SIGNUPS_PER_IP_PER_DAY: bad }).signupsPerIpPerDay).toBe(4);
    }
  });

  it("treats the window as rolling 24 hours, not a calendar day", () => {
    const now = Date.UTC(2026, 0, 2, 3, 0, 0);
    expect(abuseWindowStart(now)).toBe(new Date(now - ABUSE_WINDOW_MS).toISOString());
  });

  it("matches allowlist entries by address or @domain, ignoring case and spacing", () => {
    expect(parseAllowlist(" Alice@Example.com , @corp.test ")).toEqual([
      "alice@example.com",
      "@corp.test",
    ]);
    expect(allowlistedEmail("ALICE@example.com", "alice@example.com")).toBe(true);
    expect(allowlistedEmail("bob@corp.test", "@corp.test")).toBe(true);
    expect(allowlistedEmail("bob@other.test", "@corp.test")).toBe(false);
    expect(allowlistedEmail("", "@corp.test")).toBe(false);
  });

  it("a count at or over the cap is refused, unless allowlisted", () => {
    expect(capReached(29, 30)).toBe(false);
    expect(capReached(30, 30)).toBe(true);
    expect(capReached(31, 30)).toBe(true);
    expect(capReached(99, 30, true)).toBe(false);
  });

  it("the cap messages explain the window and the way forward, without printing the caps", () => {
    const reports = reportCapMessage(ABUSE_WINDOW_MS);
    expect(reports).toContain("24 hours");
    expect(reports).toContain("Existing reports stay readable");
    expect(reports).toContain("draft");
    expect(reports).not.toMatch(/\b30\b/);
    expect(reports).not.toMatch(/\b4 accounts\b/);
    const signup = signupCapMessage(ABUSE_WINDOW_MS);
    expect(signup).toContain("24 hours");
    expect(signup).toContain("Sign in with an account you already have");
    expect(signup).not.toMatch(/\b4 accounts\b/);
    // No em or en dashes in user-facing strings (house style).
    expect(reports).not.toMatch(/[\u2013\u2014]/);
    expect(signup).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("daily report cap on POST /api/projects/:pid/reports", () => {
  it("refuses the 31st report in 24 hours with a 429 that explains the cap", async () => {
    const pid = await seedProject();
    // 30 reported today, one per minute of the last day.
    const now = Date.now();
    stub.db.reports = Array.from({ length: 30 }, (_, i) => ({
      id: `r-old-${i}`,
      project_id: pid,
      ref_id: `MTG-${i}`,
      seq: i,
      reporter_id: "user-a",
      created_at: new Date(now - i * 60_000).toISOString(),
      status: "Reported",
    }));
    const res = await call("POST", `/api/projects/${pid}/reports`, {
      title: "One too many",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    });
    expect(res.status).toBe(429);
    expect(res.json.error).toContain("reporting allowance for the last 24 hours");
    expect(res.json.error).not.toMatch(/\b30\b/);
  });

  it("allows the 30th report when only 29 exist in the window", async () => {
    const pid = await seedProject();
    const now = Date.now();
    stub.db.reports = Array.from({ length: 29 }, (_, i) => ({
      id: `r-old-${i}`,
      project_id: pid,
      ref_id: `MTG-${i}`,
      seq: i,
      reporter_id: "user-a",
      created_at: new Date(now - i * 60_000).toISOString(),
      status: "Reported",
    }));
    const res = await call("POST", `/api/projects/${pid}/reports`, {
      title: "Fits",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    });
    expect(res.status).toBe(200);
  });

  it("does not count reports older than the window, or other people's", async () => {
    const pid = await seedProject();
    stub.db.reports = [
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `r-old-${i}`,
        project_id: pid,
        ref_id: `MTG-${i}`,
        seq: i,
        reporter_id: "user-a",
        created_at: new Date(Date.now() - 48 * 3600_000 - i).toISOString(),
        status: "Reported",
      })),
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `r-other-${i}`,
        project_id: pid,
        ref_id: `OTH-${i}`,
        seq: i,
        reporter_id: "user-b",
        created_at: new Date().toISOString(),
        status: "Reported",
      })),
    ];
    const res = await call("POST", `/api/projects/${pid}/reports`, {
      title: "Fresh window",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    });
    expect(res.status).toBe(200);
  });

  it("drafts count towards the cap (a draft is still a report row)", async () => {
    const pid = await seedProject();
    const now = Date.now();
    stub.db.reports = Array.from({ length: 30 }, (_, i) => ({
      id: `r-old-${i}`,
      project_id: pid,
      ref_id: `MTG-${i}`,
      seq: i,
      reporter_id: "user-a",
      created_at: new Date(now - i * 60_000).toISOString(),
      status: "Draft",
    }));
    const res = await call("POST", `/api/projects/${pid}/reports`, {
      title: "A draft",
      draft: true,
    });
    expect(res.status).toBe(429);
  });

  it("an allowlisted address is exempt from the report cap", async () => {
    const pid = await seedProject();
    process.env.MITIGO_REPORT_CAP_ALLOWLIST = "@example.com";
    stub.db.reports = Array.from({ length: 31 }, (_, i) => ({
      id: `r-old-${i}`,
      project_id: pid,
      ref_id: `MTG-${i}`,
      seq: i,
      reporter_id: "user-a",
      created_at: new Date().toISOString(),
      status: "Reported",
    }));
    const res = await call("POST", `/api/projects/${pid}/reports`, {
      title: "Exempt",
      severity: "Low",
      impact: "i",
      steps: "s",
      poc: "p",
      remediation: "r",
    });
    expect(res.status).toBe(200);
  });
});

describe("signup check per client address", () => {
  it("allows a new address and reports the remaining allowance", async () => {
    const res = await call(
      "POST",
      "/api/auth/signup-check",
      { email: "new@example.com" },
      "",
      "203.0.113.7",
    );
    expect(res.status).toBe(200);
    expect(res.json.allowed).toBe(true);
    expect(res.json.remaining).toBe(3);
  });

  it("refuses the fifth new account from one address in 24 hours", async () => {
    for (let i = 0; i < 4; i++) {
      const ok = await call(
        "POST",
        "/api/auth/signup-check",
        { email: `person${i}@example.com` },
        "",
        "203.0.113.8",
      );
      expect(ok.json.allowed).toBe(true);
    }
    const res = await call(
      "POST",
      "/api/auth/signup-check",
      { email: "person5@example.com" },
      "",
      "203.0.113.8",
    );
    expect(res.json.allowed).toBe(false);
    expect(res.json.error).toContain("Too many new accounts");
    expect(res.json.error).not.toMatch(/\b4 accounts\b/);
  });

  it("a different address from the same client is counted separately", async () => {
    for (let i = 0; i < 4; i++) {
      await call(
        "POST",
        "/api/auth/signup-check",
        { email: `p${i}@example.com` },
        "",
        "203.0.113.9",
      );
    }
    const res = await call(
      "POST",
      "/api/auth/signup-check",
      { email: "p9@example.com" },
      "",
      "203.0.113.10",
    );
    expect(res.json.allowed).toBe(true);
  });

  it("a returning account (email already has a profile) is never refused", async () => {
    for (let i = 0; i < 4; i++) {
      await call(
        "POST",
        "/api/auth/signup-check",
        { email: `q${i}@example.com` },
        "",
        "203.0.113.11",
      );
    }
    const res = await call(
      "POST",
      "/api/auth/signup-check",
      { email: "alice@example.com" },
      "",
      "203.0.113.11",
    );
    expect(res.json.allowed).toBe(true);
    expect(res.json.returning).toBe(true);
  });

  it("an allowlisted address skips the per-address counter", async () => {
    process.env.MITIGO_SIGNUP_ALLOWLIST = "@corp.test";
    for (let i = 0; i < 6; i++) {
      const res = await call(
        "POST",
        "/api/auth/signup-check",
        { email: `staff${i}@corp.test` },
        "",
        "203.0.113.12",
      );
      expect(res.json.allowed).toBe(true);
    }
  });

  it("logs the count only as a hash, never the address itself", async () => {
    await call(
      "POST",
      "/api/auth/signup-check",
      { email: "secret@example.com" },
      "",
      "203.0.113.13",
    );
    const rows = (stub.db.login_events || []).filter((r: any) => r.kind === "signup");
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain("secret@example.com");
    expect(JSON.stringify(rows)).not.toContain("203.0.113.13");
  });
});

describe("/api/limits reports the caps and the caller's usage", () => {
  it("returns the cap, the used count and the remaining allowance", async () => {
    const pid = await seedProject();
    stub.db.reports = Array.from({ length: 3 }, (_, i) => ({
      id: `r-${i}`,
      project_id: pid,
      ref_id: `MTG-${i}`,
      seq: i,
      reporter_id: "user-a",
      created_at: new Date().toISOString(),
      status: "Reported",
    }));
    const res = await call("GET", "/api/limits");
    expect(res.status).toBe(200);
    expect(res.json.reports.cap).toBe(30);
    expect(res.json.reports.used).toBe(3);
    expect(res.json.reports.remaining).toBe(27);
    expect(res.json.signups.cap).toBe(4);
  });
});
