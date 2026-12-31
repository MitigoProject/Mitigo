import { describe, expect, it } from "vitest";

import {
  cvssFromVectorString,
  findKev,
  isCveId,
  mapNvdCve,
  mapOsvVuln,
  parseEpss,
} from "@/mitigo/connectors.js";

describe("cve id validation", () => {
  it("accepts well-formed ids and rejects lookalikes", () => {
    expect(isCveId("CVE-2024-3094")).toBe(true);
    expect(isCveId("cve-2021-44228")).toBe(true);
    expect(isCveId("CVE-2024-309")).toBe(false);
    expect(isCveId("https://evil.example/CVE-2024-3094")).toBe(false);
    expect(isCveId("CVE-2024-3094/../../etc")).toBe(false);
    expect(isCveId("")).toBe(false);
  });
});

describe("cvss from vector strings", () => {
  it("scores 3.1 and 4.0 vectors", () => {
    expect(cvssFromVectorString("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toMatchObject({
      version: "3.1",
      score: 9.8,
      severity: "Critical",
    });
    expect(
      cvssFromVectorString("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"),
    ).toMatchObject({ version: "4.0", score: 9.3, severity: "Critical" });
  });

  it("returns null for incomplete input", () => {
    expect(cvssFromVectorString("AV:N")).toBeNull();
    expect(cvssFromVectorString("")).toBeNull();
    expect(cvssFromVectorString("nonsense")).toBeNull();
  });
});

describe("upstream mapping", () => {
  it("maps an OSV record", () => {
    const m = mapOsvVuln({
      id: "CVE-2024-3094",
      summary: "XZ backdoor",
      details: "Malicious code in xz utils.",
      severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H" }],
      affected: [
        {
          package: { ecosystem: "Debian", name: "xz-utils" },
          database_specific: { cwe_ids: ["CWE-506"] },
          versions: ["5.6.0", "5.6.1"],
        },
      ],
      references: [
        { type: "WEB", url: "https://nvd.nist.gov/vuln/detail/CVE-2024-3094" },
        { type: "EVIL", url: "javascript:x" },
      ],
    });
    expect(m?.cwe).toBe("CWE-506");
    expect(m?.cvss?.score).toBe(10);
    expect(m?.affected[0]).toContain("xz-utils");
    expect(m?.references).toHaveLength(1);
    expect(m?.references[0].url).toContain("nvd.nist.gov");
  });

  it("maps an NVD record", () => {
    const m = mapNvdCve({
      id: "CVE-2021-44228",
      descriptions: [
        { lang: "en", value: "Log4j RCE" },
        { lang: "es", value: "ignorado" },
      ],
      metrics: {
        cvssMetricV31: [
          {
            primary: true,
            cvssData: {
              vectorString: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H",
              baseScore: 10,
              baseSeverity: "CRITICAL",
            },
          },
        ],
      },
      weaknesses: [{ description: [{ lang: "en", value: "CWE-20" }] }],
      references: [{ url: "https://logging.apache.org/" }],
      published: "2021-12-10T10:15:00.000",
      lastModified: "2023-01-01T00:00:00.000",
    });
    expect(m?.summary).toBe("Log4j RCE");
    expect(m?.cwe).toBe("CWE-20");
    expect(m?.cvss?.severity).toBe("Critical");
    expect(m?.references[0].url).toContain("apache.org");
  });

  it("finds KEV entries case-insensitively and misses cleanly", () => {
    const catalog = {
      vulnerabilities: [
        {
          cveID: "CVE-2021-44228",
          vendorProject: "Apache",
          product: "Log4j",
          vulnerabilityName: "Log4Shell",
          dateAdded: "2021-12-10",
          dueDate: "2021-12-24",
          shortDescription: "RCE",
          requiredAction: "Patch",
          knownRansomwareCampaignUse: "Known",
        },
      ],
    };
    expect(findKev(catalog, "cve-2021-44228")?.vulnerabilityName).toBe("Log4Shell");
    expect(findKev(catalog, "CVE-2024-3094")).toBeNull();
  });
});

describe("EPSS parsing", () => {
  it("parses score and percentile from the FIRST API shape", () => {
    const payload = {
      status: "OK",
      total: 1,
      data: [{ cve: "CVE-2021-44228", epss: "0.97463", percentile: "0.99924", date: "2026-12-29" }],
    };
    expect(parseEpss(payload)).toEqual({
      cveId: "CVE-2021-44228",
      score: 0.97463,
      percentile: 99.9,
      date: "2026-12-29",
    });
  });

  it("returns null for missing or malformed payloads", () => {
    expect(parseEpss(null)).toBeNull();
    expect(parseEpss({ data: [] })).toBeNull();
    expect(parseEpss({ data: [{ epss: "not-a-number" }] })).toBeNull();
  });
});
