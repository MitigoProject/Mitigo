import { describe, expect, it } from "vitest";

import {
  normalizeSeverity,
  parseFindingsCsv,
  parseImportFile,
  parseSarif,
} from "@/mitigo/importers.js";

describe("severity normalization", () => {
  it("maps words and numbers onto the five severities", () => {
    expect(normalizeSeverity("critical")).toBe("Critical");
    expect(normalizeSeverity("Moderate")).toBe("Medium");
    expect(normalizeSeverity("9.8")).toBe("Critical");
    expect(normalizeSeverity("7.5")).toBe("High");
    expect(normalizeSeverity("5")).toBe("Medium");
    expect(normalizeSeverity("2.1")).toBe("Low");
    expect(normalizeSeverity("0")).toBe("Info");
    expect(normalizeSeverity("")).toBe("Medium");
    expect(normalizeSeverity(undefined, "Low")).toBe("Low");
  });
});

describe("SARIF import", () => {
  const sarif = JSON.stringify({
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [
      {
        tool: {
          driver: {
            name: "CodeScanner",
            rules: [
              {
                id: "SQLI-1",
                shortDescription: { text: "SQL injection" },
                fullDescription: { text: "User input reaches a query." },
              },
            ],
          },
        },
        results: [
          {
            ruleId: "SQLI-1",
            level: "error",
            message: { text: "Unsanitized input in login query" },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: "src/login.ts" },
                  region: { startLine: 42 },
                },
              },
            ],
            properties: { "security-severity": "9.1" },
          },
          { ruleId: "SQLI-1", message: { text: "CVE-2024-3094 pattern in dependency" } },
        ],
      },
    ],
  });

  it("extracts findings with severity, asset and CVE", () => {
    const out = parseSarif(sarif);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "Unsanitized input in login query",
      severity: "Critical",
      assetName: "src/login.ts:42",
      cve: "",
    });
    expect(out[0].description).toContain("CodeScanner");
    expect(out[1].cve).toBe("CVE-2024-3094");
  });

  it("rejects non-JSON and run-less documents", () => {
    expect(() => parseSarif("not json")).toThrow(/Not valid JSON/);
    expect(() => parseSarif("{}")).toThrow(/No SARIF runs/);
  });

  it("reads a CodeQL SARIF result: rule id in the body, CWE from the rule tags", () => {
    const codeql = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: {
              name: "CodeQL",
              rules: [
                {
                  id: "js/sql-injection",
                  shortDescription: { text: "Database query built from user-controlled sources" },
                  fullDescription: {
                    text: "Building a database query from user-controlled sources can let an attacker change the query.",
                  },
                  properties: { tags: ["security", "external/cwe/cwe-089"] },
                },
              ],
            },
          },
          results: [
            {
              ruleId: "js/sql-injection",
              ruleIndex: 0,
              message: { text: "This query string depends on a user-provided value." },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: "src/routes/orders.js" },
                    region: { startLine: 88, startColumn: 12 },
                  },
                },
              ],
              properties: { "security-severity": "8.8" },
            },
          ],
        },
      ],
    });
    const out = parseSarif(codeql);
    expect(out).toHaveLength(1);
    expect(out[0].severity).toBe("High");
    expect(out[0].assetName).toBe("src/routes/orders.js:88");
    expect(out[0].cwe).toBe("CWE-089");
    expect(out[0].rule).toBe("js/sql-injection");
    expect(out[0].description).toContain("Rule: js/sql-injection");
    expect(out[0].description).toContain("CodeQL");
  });

  it("leaves CWE empty when no rule or message carries one", () => {
    const out = parseSarif(sarif);
    expect(out[0].cwe).toBe("");
    expect(out[0].rule).toBe("SQLI-1");
  });
});

describe("CSV import", () => {
  it("parses quoted fields and HackerOne-style headers", () => {
    const csv = [
      "title,severity,description,cve,url",
      '"Stored XSS, reflected in search",High,"Script ""injected"" via q param",CVE-2023-12345,https://app.example/search',
      "Outdated TLS,low,Server still offers TLS 1.0,,https://app.example:8443",
    ].join("\n");
    const out = parseFindingsCsv(csv);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      severity: "High",
      cve: "CVE-2023-12345",
      assetName: "https://app.example/search",
    });
    expect(out[0].title).toContain("Stored XSS, reflected");
    expect(out[0].description).toContain('Script "injected"');
    expect(out[1].severity).toBe("Low");
  });

  it("rejects CSVs without title/description columns", () => {
    expect(() => parseFindingsCsv("foo,bar\n1,2")).toThrow(/title\/name or description/);
    expect(() => parseFindingsCsv("title\n")).toThrow(/at least one/);
  });

  it("dispatches by extension and by content sniffing", () => {
    expect(parseImportFile("scan.sarif", '{"version":"2.1.0","runs":[{"results":[]}]}')).toEqual(
      [],
    );
    expect(parseImportFile("export.csv", "title,severity\nBug,High")).toHaveLength(1);
    expect(
      parseImportFile("data.json", '{"runs":[{"results":[{"message":{"text":"x"}}]}]}'),
    ).toHaveLength(1);
  });
});
