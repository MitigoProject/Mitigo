import { describe, expect, it } from "vitest";
import { mapNvdCve } from "@/mitigo/connectors.js";

const nvdPayload = {
  id: "CVE-2026-1000",
  published: "2026-12-20T10:00:00.000",
  lastModified: "2026-12-21T10:00:00.000",
  descriptions: [
    { lang: "en", value: "A long enough English description of the vulnerability for a feed row." },
  ],
  metrics: {
    cvssMetricV31: [
      {
        primary: true,
        cvssData: {
          version: "3.1",
          vectorString: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
          baseScore: 9.8,
          baseSeverity: "CRITICAL",
        },
      },
    ],
  },
  weaknesses: [{ description: [{ value: "CWE-79" }] }],
  references: [{ url: "https://example.com/advisory" }],
};

describe("recent CVE feed mapping", () => {
  it("maps an NVD record into the row shape the feed renders", () => {
    const v = mapNvdCve(nvdPayload)!;
    expect(v.id).toBe("CVE-2026-1000");
    expect(v.summary).toContain("English description");
    expect(v.cvss?.score).toBeGreaterThan(0);
    expect(v.severity).toMatch(/CRITICAL|Critical/);
    expect(v.cwe).toBe("CWE-79");
    expect(v.references[0].url).toBe("https://example.com/advisory");
    expect(v.published).toBe("2026-12-20T10:00:00.000");
  });

  it("tolerates a record with no metrics and no weaknesses", () => {
    const v = mapNvdCve({ id: "CVE-2026-1001", descriptions: [] })!;
    expect(v.id).toBe("CVE-2026-1001");
    expect(v.cvss).toBeNull();
    expect(v.cwe).toBe("");
  });
});
