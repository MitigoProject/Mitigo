import { describe, it, expect } from "vitest";
import {
  parseBurpXml,
  parseNucleiJsonl,
  parseDependabotJson,
  parseAssetsCsv,
} from "../mitigo/importers.js";
import { digestCounts, buildUserDigest, buildProjectDigest } from "../mitigo/digest.js";
import { buildEvidencePack, evidencePackCsv } from "../mitigo/compliance.js";
import { addBusinessDays, businessDaysBetween } from "../mitigo/tracker-data.js";
import {
  mttrTrends,
  slaBurndown,
  assetHeatmap,
  cweCoverage,
  dormantFindings,
  retestPassRate,
  periodCompare,
  duplicateSuggestions,
} from "../mitigo/metrics.js";
import { OPENAPI_SPEC } from "../mitigo/openapi.js";

const NOW = new Date("2026-06-15T12:00:00Z").getTime();
const iso = (ms: number) => new Date(ms).toISOString();

describe("new importers", () => {
  it("parses Burp XML issues", () => {
    const xml = `<issues><issue><type>1</type><name>SQL injection</name><host ip="1.2.3.4">example.com</host><path>/login</path><severity>High</severity><issueBackground>Background text</issueBackground><issueDetail>Detail with CVE-2024-3094</issueDetail></issue></issues>`;
    const rows = parseBurpXml(xml);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("SQL injection");
    expect(rows[0].severity).toBe("High");
    expect(rows[0].assetName).toBe("example.com/login");
    expect(rows[0].cve).toBe("CVE-2024-3094");
  });
  it("parses Nuclei JSONL", () => {
    const line = JSON.stringify({
      templateID: "cve-2021-44228",
      info: { name: "Log4Shell", severity: "critical", description: "RCE via JNDI" },
      host: "https://app.example.com",
      matched_at: "https://app.example.com/",
    });
    const rows = parseNucleiJsonl(line);
    expect(rows[0].title).toBe("Log4Shell");
    expect(rows[0].severity).toBe("Critical");
    expect(rows[0].assetName).toBe("https://app.example.com");
  });
  it("parses Dependabot alerts", () => {
    const doc = JSON.stringify([
      {
        security_advisory: {
          summary: "Prototype pollution",
          severity: "high",
          cve_id: "CVE-2022-25883",
          description: "Bad parse",
        },
        dependency: { package: { name: "json5" } },
        vulnerability: { vulnerable_version_range: "<2.2.2" },
      },
    ]);
    const rows = parseDependabotJson(doc);
    expect(rows[0].title).toContain("json5");
    expect(rows[0].severity).toBe("High");
    expect(rows[0].cve).toBe("CVE-2022-25883");
  });
  it("parses asset CSV with aliases", () => {
    const rows = parseAssetsCsv(
      "Hostname,Environment,Risk,Owner\napi.example.com,Production,critical,Platform\n,Production,High,Skip\nweb.example.com,Staging,low,Web",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: "api.example.com",
      env: "Production",
      criticality: "Critical",
      ownerName: "Platform",
    });
    expect(rows[1].criticality).toBe("Low");
  });
});

describe("digests", () => {
  const reports = [
    { status: "Reported", severity: "Critical", createdAt: iso(NOW - 3600e3) },
    { status: "In Progress", severity: "High", createdAt: iso(NOW - 5 * 864e5) },
    {
      status: "Closed",
      severity: "High",
      createdAt: iso(NOW - 9 * 864e5),
      closedAt: iso(NOW - 3600e3),
    },
    { status: "Draft", severity: "Low", createdAt: iso(NOW - 3600e3) },
  ];
  it("counts digests", () => {
    const c = digestCounts(reports, NOW);
    expect(c.open).toBe(2);
    expect(c.bySeverity.Critical).toBe(1);
    expect(c.newLast24h).toBe(1);
    expect(c.closedLast24h).toBe(1);
  });
  it("builds user and project digests", () => {
    const u = buildUserDigest({
      userName: "Asha",
      reports,
      notifications: [{ text: "Assigned MTG-0001", read: false, at: iso(NOW - 3600e3) }],
      now: NOW,
    });
    expect(u.subject).toContain("2 open");
    expect(u.text).toContain("Asha");
    const p = buildProjectDigest({
      projectName: "Acme",
      summary: {
        open: 3,
        overdue: 1,
        mttrDays: 4.5,
        newLast30: 2,
        closedLast30: 1,
        bySeverity: { Critical: 1 },
      },
      branding: { color: "#123456" },
    });
    expect(p.text).toContain("Overdue SLA: 1");
    expect(p.html).toContain("#123456");
  });
});

describe("compliance packs", () => {
  it("builds all frameworks", () => {
    const reports = [
      { status: "Reported", severity: "High", createdAt: iso(NOW - 864e5) },
      {
        status: "Closed",
        severity: "Low",
        createdAt: iso(NOW - 864e5),
        closedAt: iso(NOW - 3600e3),
      },
    ];
    for (const fw of ["soc2", "iso27001", "pci"]) {
      const pack = buildEvidencePack({
        reports,
        audit: [{}, {}],
        memberCount: 4,
        projectCount: 2,
        framework: fw,
      });
      expect(pack.rows.length).toBeGreaterThan(2);
      expect(pack.summary.openCount).toBe(1);
      expect(pack.rows[0].evidence).toBeTruthy();
    }
    const csv = evidencePackCsv(buildEvidencePack({ reports, audit: [], framework: "pci" }));
    expect(csv).toContain("6.3.3");
    expect(csv).toContain("framework");
  });
});

describe("holiday-aware business days", () => {
  it("skips weekends and holidays", () => {
    const fri = new Date("2026-06-12T10:00:00").getTime(); // Friday
    const withHoliday = addBusinessDays(fri, 1, ["2026-06-15"]); // Monday is a holiday -> Tuesday
    expect(new Date(withHoliday).getDay()).toBe(2);
    const plain = addBusinessDays(fri, 1);
    expect(new Date(plain).getDay()).toBe(1);
    expect(businessDaysBetween(fri, plain)).toBe(1);
    expect(businessDaysBetween(fri, withHoliday, ["2026-06-15"])).toBe(1);
  });
});

describe("analytics helpers", () => {
  const rulesFor = () => ({ sla: { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 0 } });
  const reports = [
    {
      id: "1",
      refId: "MTG-0001",
      title: "SQL injection in login",
      severity: "High",
      status: "Closed",
      projectId: "p1",
      assetId: "a1",
      endpoint: "/login",
      cwe: "CWE-89",
      createdAt: iso(NOW - 10 * 864e5),
      closedAt: iso(NOW - 6 * 864e5),
      assigneeId: "u1",
      history: [{ at: iso(NOW - 864e5), status: "Fixed" }],
      reval: { status: "passed" },
    },
    {
      id: "2",
      refId: "MTG-0002",
      title: "SQL injection in search",
      severity: "Critical",
      status: "Reported",
      projectId: "p1",
      assetId: "a1",
      endpoint: "/search",
      cwe: "CWE-89",
      owasp: "A03:2021",
      createdAt: iso(NOW - 40 * 864e5),
      assigneeId: "u2",
      history: [],
      reval: { status: "failed" },
    },
    {
      id: "3",
      refId: "MTG-0003",
      title: "Reflected XSS in profile",
      severity: "Medium",
      status: "In Progress",
      projectId: "p1",
      assetId: "",
      endpoint: "/profile",
      cwe: "CWE-79",
      createdAt: iso(NOW - 200 * 864e5),
      assigneeId: "u1",
      history: [{ at: iso(NOW - 200 * 864e5), status: "Reported" }],
    },
  ];
  it("mttr trends buckets by close month", () => {
    const trends = mttrTrends(reports, { months: 3, now: NOW });
    expect(trends).toHaveLength(3);
    const withHigh = trends.find((b) => b.by.High != null);
    expect(withHigh?.by.High).toBe(4);
  });
  it("sla burndown counts overdue at day end", () => {
    const bd = slaBurndown(reports, rulesFor, { days: 5, now: NOW });
    expect(bd).toHaveLength(5);
    expect(bd[4].overdue).toBeGreaterThanOrEqual(2);
  });
  it("asset heatmap and cwe coverage", () => {
    const heat = assetHeatmap(reports, (r) => r.assetId || "none");
    expect(heat[0].asset).toBe("a1");
    const cov = cweCoverage(reports);
    expect(cov[0].key).toBe("CWE-89");
    expect(cov[0].count).toBe(2);
  });
  it("dormant and retest pass rate", () => {
    const dormant = dormantFindings(reports, { days: 90, now: NOW });
    expect(dormant.map((r) => r.id)).toEqual(["3"]);
    const rate = retestPassRate(reports);
    expect(rate.find((r) => r.assigneeId === "u1")?.rate).toBe(100);
    expect(rate.find((r) => r.assigneeId === "u2")?.rate).toBe(0);
  });
  it("period compare and duplicates", () => {
    const cmp = periodCompare(reports, { days: 30, now: NOW });
    expect(cmp.newCur).toBe(1);
    const dupes = duplicateSuggestions(reports, reports[0]);
    expect(dupes[0].id).toBe("2");
  });
});

describe("openapi spec", () => {
  it("describes the core endpoints", () => {
    expect(OPENAPI_SPEC.openapi).toBe("3.1.0");
    expect(Object.keys(OPENAPI_SPEC.paths).length).toBeGreaterThan(20);
    expect(OPENAPI_SPEC.paths["/api/public/health"].get).toBeTruthy();
    expect(OPENAPI_SPEC.paths["/api/reports/:ref/comments/:cid/react"].post).toBeTruthy();
  });
});
