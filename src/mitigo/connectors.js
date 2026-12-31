import { parseVector, scoreCvss, severityOf } from "./cvss.js";

export const CVE_RE = /^CVE-\d{4}-\d{4,}$/i;
export const isCveId = (s) =>
  CVE_RE.test(
    String(s || "")
      .trim()
      .toUpperCase(),
  );
export const normCveId = (s) =>
  String(s || "")
    .trim()
    .toUpperCase();

export function cvssFromVectorString(vector) {
  const v = String(vector || "").trim();
  if (!v) return null;
  const version = v.toUpperCase().startsWith("CVSS:4.0") ? "4.0" : "3.1";
  const picked = parseVector(version, v);
  if (Object.values(picked).some((x) => !x)) return null;
  const scored = scoreCvss(version, picked);
  if (scored.score === undefined) return null;
  return { version, vector: scored.vector, score: scored.score, severity: scored.severity };
}

export function mapOsvVuln(v) {
  if (!v || typeof v !== "object") return null;
  const scored = (v.severity || [])
    .map((s) => cvssFromVectorString(s.score))
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
  const best = scored[0] || null;
  const cwe =
    (v.affected || [])
      .flatMap((a) => (a.database_specific?.cwe_ids || []).map(String))
      .find((x) => /^CWE-\d+$/.test(x)) || "";
  const affected = (v.affected || [])
    .slice(0, 6)
    .map((a) => {
      const pkg = [a.package?.ecosystem, a.package?.name].filter(Boolean).join(" ");
      const versions = (a.versions || []).slice(0, 4);
      const ranges = (a.ranges || [])
        .flatMap((r) =>
          (r.events || []).map((e) =>
            Object.entries(e)
              .map(([k, val]) => `${k}: ${val}`)
              .join(" "),
          ),
        )
        .slice(0, 3);
      return [pkg, versions.length ? `versions ${versions.join(", ")}` : "", ...ranges]
        .filter(Boolean)
        .join(" - ");
    })
    .filter(Boolean);
  return {
    id: String(v.id || ""),
    summary: String(v.summary || "").slice(0, 300),
    details: String(v.details || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1800),
    aliases: (v.aliases || []).map(String).slice(0, 8),
    cvss: best,
    cwe,
    affected,
    references: (v.references || [])
      .filter((r) => /^https?:/i.test(r.url || ""))
      .map((r) => ({ type: String(r.type || "WEB"), url: String(r.url).slice(0, 500) }))
      .slice(0, 12),
    published: v.published || v.modified || "",
    source: "OSV",
  };
}

export function mapNvdCve(cve) {
  if (!cve || typeof cve !== "object") return null;
  const en = (cve.descriptions || []).find((d) => d.lang === "en")?.value || "";
  const metrics = cve.metrics || {};
  const pick = (list) => (list || []).find((m) => m.primary) || (list || [])[0];
  const m =
    pick(metrics.cvssMetricV40) || pick(metrics.cvssMetricV31) || pick(metrics.cvssMetricV30);
  let cvss = null;
  if (m?.cvssData?.vectorString) {
    cvss = cvssFromVectorString(m.cvssData.vectorString) || {
      version: m.cvssData.version || "",
      vector: m.cvssData.vectorString,
      score: m.cvssData.baseScore,
      severity: m.cvssData.baseSeverity || severityOf(Number(m.cvssData.baseScore) || 0),
    };
  }
  const cwe =
    (cve.weaknesses || [])
      .flatMap((w) => (w.description || []).map((d) => String(d.value)))
      .find((x) => /^CWE-\d+$/.test(x)) || "";
  return {
    id: String(cve.id || ""),
    summary: en.replace(/\s+/g, " ").trim().slice(0, 300),
    details: en.replace(/\s+/g, " ").trim().slice(0, 1800),
    cvss,
    cwe,
    severity: cvss?.severity || "",
    published: cve.published || "",
    modified: cve.lastModified || "",
    references: (cve.references || [])
      .filter((r) => /^https?:/i.test(r.url || ""))
      .map((r) => ({ type: "WEB", url: String(r.url).slice(0, 500) }))
      .slice(0, 12),
    source: "NVD",
  };
}

export function mapKevEntry(e) {
  if (!e || typeof e !== "object") return null;
  return {
    cveId: String(e.cveID || ""),
    vendorProject: String(e.vendorProject || ""),
    product: String(e.product || ""),
    vulnerabilityName: String(e.vulnerabilityName || ""),
    shortDescription: String(e.shortDescription || "").slice(0, 300),
    requiredAction: String(e.requiredAction || ""),
    dueDate: String(e.dueDate || ""),
    dateAdded: String(e.dateAdded || ""),
    ransomware: String(e.knownRansomwareCampaignUse || ""),
  };
}

export const findKev = (catalog, cveId) => {
  const id = normCveId(cveId);
  const hit = (catalog?.vulnerabilities || []).find((e) => normCveId(e.cveID) === id);
  return hit ? mapKevEntry(hit) : null;
};

export function parseEpss(payload) {
  const row = Array.isArray(payload?.data) ? payload.data[0] : null;
  if (!row || typeof row !== "object") return null;
  const score = Number(row.epss);
  const percentile = Number(row.percentile);
  if (!Number.isFinite(score)) return null;
  return {
    cveId: String(row.cve || ""),
    score,
    percentile: Number.isFinite(percentile) ? Math.round(percentile * 1000) / 10 : null,
    date: String(row.date || ""),
  };
}
