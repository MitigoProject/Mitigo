// Compliance evidence mapping packs: turn live Mitigo data (findings +
// audit rows) into control-by-control evidence for SOC 2 / ISO 27001 / PCI.
// Pure functions - the same builders run in the browser, guest mode and
// (for server-side exports) api.server.js.

const DONE = ["Closed", "Risk Accepted", "Duplicate", "False Positive"];
const DAY = 864e5;

const sevCounts = (reports) => {
  const open = (reports || []).filter((r) => r.status !== "Draft" && !DONE.includes(r.status));
  const by = {};
  for (const r of open) by[r.severity] = (by[r.severity] || 0) + 1;
  return by;
};

export const COMPLIANCE_FRAMEWORKS = {
  soc2: {
    label: "SOC 2 (Trust Services Criteria)",
    controls: [
      {
        id: "CC6.1",
        title: "Logical access restricted to authorized users",
        evidence: (d) =>
          `${d.memberCount} project members across ${d.projectCount} projects; roles resolved server-side per request`,
      },
      {
        id: "CC6.6",
        title:
          "System boundaries protected (encryption in transit is TLS; secrets encrypted at rest)",
        evidence: () =>
          "Webhook signing secrets, backup credentials and asset credentials encrypted at rest (AES-256-GCM, scrypt KDF)",
      },
      {
        id: "CC7.2",
        title: "Vulnerabilities detected and remediated within policy",
        evidence: (d) =>
          `${d.openCount} open findings by severity: ${d.sevLine}; ${d.closed30} closed in the last 30 days`,
      },
      {
        id: "CC7.3",
        title: "Security incidents detected through monitoring",
        evidence: (d) =>
          `${d.auditCount} audit events retained; SLA breach notifications fire for overdue findings`,
      },
      {
        id: "CC8.1",
        title: "Changes authorized and tested before production",
        evidence: (d) =>
          `${d.closedCount} findings closed through the approval workflow with retest evidence`,
      },
    ],
  },
  iso27001: {
    label: "ISO/IEC 27001:2022 Annex A",
    controls: [
      {
        id: "A.5.15",
        title: "Access control",
        evidence: (d) =>
          `${d.memberCount} members with least-privilege roles across ${d.projectCount} projects`,
      },
      {
        id: "A.5.19",
        title: "Information security in supplier relationships",
        evidence: () =>
          "Findings tracked from discovery to verified closure with owners and due dates",
      },
      {
        id: "A.8.8",
        title: "Management of technical vulnerabilities",
        evidence: (d) => `${d.openCount} open vulnerabilities; severity split ${d.sevLine}`,
      },
      {
        id: "A.8.15",
        title: "Logging",
        evidence: (d) =>
          `${d.auditCount} audit events (who, what, when) retained in the append-only audit trail`,
      },
      {
        id: "A.8.24",
        title: "Use of cryptography",
        evidence: () =>
          "AES-256-GCM with scrypt key derivation for stored secrets; HMAC-SHA256 webhook signing",
      },
    ],
  },
  pci: {
    label: "PCI DSS v4 (selected requirements)",
    controls: [
      {
        id: "6.3.3",
        title: "Vulnerabilities identified and ranked by risk",
        evidence: (d) =>
          `${d.openCount} open findings ranked by CVSS/EPSS; severity split ${d.sevLine}`,
      },
      {
        id: "6.5.1",
        title: "Changes to production systems documented",
        evidence: (d) =>
          `${d.closedCount} findings reached verified closure with linked fix evidence`,
      },
      {
        id: "10.2",
        title: "Audit logs reviewed and retained",
        evidence: (d) => `${d.auditCount} audit events across monitored projects`,
      },
      {
        id: "11.3",
        title: "External vulnerabilities regularly tested",
        evidence: () =>
          "Scanner output (SARIF/CSV/Nuclei/Burp) imported as findings and tracked to closure",
      },
    ],
  },
};

export function buildEvidencePack({
  reports = [],
  audit = [],
  memberCount = 0,
  projectCount = 0,
  framework = "soc2",
  generatedAt = new Date().toISOString(),
}) {
  const fw = COMPLIANCE_FRAMEWORKS[framework] || COMPLIANCE_FRAMEWORKS.soc2;
  const by = sevCounts(reports);
  const now = Date.now();
  const d = {
    openCount: (reports || []).filter((r) => r.status !== "Draft" && !DONE.includes(r.status))
      .length,
    closedCount: (reports || []).filter((r) => r.status === "Closed").length,
    closed30: (reports || []).filter(
      (r) => r.closedAt && now - new Date(r.closedAt).getTime() < 30 * DAY,
    ).length,
    auditCount: (audit || []).length,
    memberCount,
    projectCount,
    sevLine: ["Critical", "High", "Medium", "Low", "Info"]
      .map((k) => `${k} ${by[k] || 0}`)
      .join(", "),
  };
  return {
    framework: fw.label,
    generatedAt,
    summary: d,
    rows: fw.controls.map((c) => ({
      control: c.id,
      requirement: c.title,
      evidence: c.evidence(d),
      status: "evidence attached",
    })),
  };
}

const csvCell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};

export function evidencePackCsv(pack) {
  const lines = [
    ["framework", pack.framework],
    ["generated_at", pack.generatedAt],
    [],
    ["control", "requirement", "evidence", "status"],
    ...(pack.rows || []).map((r) => [r.control, r.requirement, r.evidence, r.status]),
  ];
  return lines.map((row) => row.map(csvCell).join(",")).join("\n");
}
