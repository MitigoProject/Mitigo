const SEVERITY_MAP = [
  [/critical/i, "Critical"],
  [/high/i, "High"],
  [/medium|moderate/i, "Medium"],
  [/low/i, "Low"],
  [/info|informational|none/i, "Info"],
];

export function normalizeSeverity(v, fallback = "Medium") {
  const s = String(v ?? "").trim();
  for (const [re, sev] of SEVERITY_MAP) if (re.test(s)) return sev;
  const n = Number(s);
  if (Number.isFinite(n) && s !== "") {
    if (n >= 9) return "Critical";
    if (n >= 7) return "High";
    if (n >= 4) return "Medium";
    if (n > 0) return "Low";
    return "Info";
  }
  return fallback;
}

const CVE_IN_TEXT = /CVE-\d{4}-\d{4,}/i;

function cleanText(v, max) {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export const MAX_IMPORT_FINDINGS = 200;

/** Pull a CWE id out of a SARIF rule's tags ("external/cwe/cwe-089") or text. */
function cweFromSarif(rule, res) {
  const tags = [...(rule?.properties?.tags || []), ...(res?.properties?.tags || [])].map(String);
  for (const t of tags) {
    const m = /cwe[-/](\d{1,5})/i.exec(t);
    if (m) return "CWE-" + String(Number(m[1])).padStart(3, "0");
  }
  const text = JSON.stringify(rule || {}) + JSON.stringify(res || {});
  const m = /\bCWE-\d{1,5}\b/i.exec(text);
  return m ? m[0].toUpperCase() : "";
}

export function parseSarif(text) {
  let doc;
  try {
    doc = JSON.parse(String(text || ""));
  } catch {
    throw new Error("Not valid JSON - expected a SARIF file");
  }
  const runs = Array.isArray(doc?.runs) ? doc.runs : [];
  if (!runs.length && doc?.$schema === undefined && !doc?.version)
    throw new Error("No SARIF runs found in this file");
  const out = [];
  for (const run of runs) {
    const toolName = cleanText(run?.tool?.driver?.name || "", 60);
    const rules = new Map();
    for (const r of run?.tool?.driver?.rules || []) if (r?.id) rules.set(r.id, r);
    for (const res of run?.results || []) {
      if (!res) continue;
      const rule = rules.get(res.ruleId) || {};
      const title = cleanText(
        res.message?.text ||
          rule.shortDescription?.text ||
          rule.fullDescription?.text ||
          res.ruleId ||
          "Untitled finding",
        200,
      );
      const props = res.properties || {};
      const level = res.level || rule.defaultConfiguration?.level || "";
      const severity = normalizeSeverity(props.severity || props["security-severity"] || level);
      const loc = (res.locations || [])[0]?.physicalLocation || {};
      const uri = cleanText(loc.artifactLocation?.uri || "", 200);
      const startLine = loc.region?.startLine ? `:${loc.region.startLine}` : "";
      const assetName = uri ? uri + startLine : "";
      // The rule id (for example js/sql-injection from CodeQL) is useful in the
      // report body: it names the check that fired and makes a finding
      // repeatable across scans.
      const ruleId = cleanText(res.ruleId || rule.id || "", 80);
      const bodyParts = [
        rule.fullDescription?.text && String(rule.fullDescription.text) !== title
          ? String(rule.fullDescription.text)
          : "",
        res.message?.text && String(res.message.text) !== title ? String(res.message.text) : "",
        ruleId ? `Rule: ${ruleId}` : "",
        toolName ? `Imported from SARIF (${toolName})` : "Imported from SARIF",
      ].filter(Boolean);
      const description = bodyParts.join("\n\n").slice(0, 8000);
      const cve = (CVE_IN_TEXT.exec(JSON.stringify(res)) || [])[0]?.toUpperCase() || "";
      const cwe = cweFromSarif(rule, res);
      out.push({ title, severity, description, assetName, cve, cwe, rule: ruleId });
      if (out.length >= MAX_IMPORT_FINDINGS) break;
    }
    if (out.length >= MAX_IMPORT_FINDINGS) break;
  }
  return out;
}

function splitCsvRow(line) {
  const cells = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      cells.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const COLUMN_ALIASES = {
  title: ["title", "name", "-name", "vulnerability", "issue", "summary"],
  severity: ["severity", "risk", "priority", "cvss severity"],
  description: ["description", "details", "detail", "impact", "evidence", "notes"],
  cve: ["cve", "cve id", "vulnerability id", "reference"],
  asset: ["asset", "asset name", "host", "url", "target", "endpoint", "affected asset"],
};

export function parseFindingsCsv(text) {
  const raw = String(text || "");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) throw new Error("CSV needs a header row plus at least one finding row");
  const header = splitCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/^﻿/, "").trim());
  const col = {};
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx >= 0) col[field] = idx;
  }
  if (col.title === undefined && col.description === undefined) {
    throw new Error(
      "Could not find title/name or description columns - expected headers like title,severity,description",
    );
  }
  const out = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvRow(line);
    const get = (f) => (col[f] !== undefined ? cells[col[f]] || "" : "");
    const title = cleanText(get("title") || get("description"), 200);
    if (!title) continue;
    const cveMatch = CVE_IN_TEXT.exec(get("cve") + " " + get("description") + " " + title);
    out.push({
      title,
      severity: normalizeSeverity(get("severity")),
      description: cleanText(get("description") || title, 8000),
      assetName: cleanText(get("asset"), 200),
      cve: cveMatch ? cveMatch[0].toUpperCase() : "",
    });
    if (out.length >= MAX_IMPORT_FINDINGS) break;
  }
  if (!out.length) throw new Error("No findings found in this CSV");
  return out;
}

// Entities are decoded FIRST and the text is never re-scanned as HTML: a
// literal "&lt;script&gt;" in an imported file becomes the plain text
// "<script>", not a tag that the later regexes would strip. Script and style
// bodies are removed before other tags, and a stray closing tag with
// whitespace or attributes (<\/script >) is matched too.
// Single-pass entity decode: one regex over the original text, so the result
// of one replacement is never re-scanned by another. Then tags are removed with
// a linear scanner (indexOf), which needs no regex at all: script and style
// bodies go first (an unterminated one is dropped to end of input), then every
// remaining tag is replaced by a space.
const ENTITY_MAP = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};
const stripTags = (s) => {
  const decoded = String(s || "").replace(
    /&(?:nbsp|amp|lt|gt|quot|#39);/gi,
    (entity) => ENTITY_MAP[entity.toLowerCase()] ?? entity,
  );
  const withoutRawBodies = (text, open, close) => {
    let out = "";
    let i = 0;
    for (;;) {
      const a = text.indexOf(open, i);
      if (a === -1) {
        out += text.slice(i);
        break;
      }
      out += text.slice(i, a) + " ";
      const end = text.indexOf(close, a + open.length);
      if (end === -1) break;
      i = end + close.length;
    }
    return out;
  };
  let text = withoutRawBodies(decoded, "<script", "</script");
  text = withoutRawBodies(text, "<style", "</style");
  const out = [];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf("<", i);
    if (lt === -1) {
      out.push(text.slice(i));
      break;
    }
    out.push(text.slice(i, lt));
    const gt = text.indexOf(">", lt + 1);
    if (gt === -1) {
      out.push(text.slice(lt));
      break;
    }
    out.push(" ");
    i = gt + 1;
  }
  return out.join("").replace(/\s+/g, " ").trim();
};

const pickTag = (block, tag) => {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i").exec(block);
  return m ? m[1] : "";
};

export function parseBurpXml(text) {
  const raw = String(text || "");
  const blocks = raw.match(/<issue>[\s\S]*?<\/issue>/gi) || [];
  if (!blocks.length) throw new Error("No Burp <issue> elements found in this XML");
  const out = [];
  for (const block of blocks) {
    const title = cleanText(stripTags(pickTag(block, "name") || pickTag(block, "type")), 200);
    if (!title) continue;
    const host = cleanText(stripTags(pickTag(block, "host")), 200);
    const path = cleanText(stripTags(pickTag(block, "path")), 200);
    const descParts = [
      stripTags(pickTag(block, "issueBackground")),
      stripTags(pickTag(block, "issueDetail")),
      "Imported from Burp Suite",
    ].filter(Boolean);
    const description = descParts.join("\n\n").slice(0, 8000);
    const cve = (CVE_IN_TEXT.exec(block) || [])[0]?.toUpperCase() || "";
    out.push({
      title,
      severity: normalizeSeverity(stripTags(pickTag(block, "severity"))),
      description,
      assetName: [host, path].filter(Boolean).join(""),
      cve,
    });
    if (out.length >= MAX_IMPORT_FINDINGS) break;
  }
  if (!out.length) throw new Error("No findings found in this Burp XML");
  return out;
}

export function parseNucleiJsonl(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    let doc;
    try {
      doc = JSON.parse(s);
    } catch {
      continue;
    }
    const info = doc.info || {};
    const title = cleanText(info.name || doc.templateID || doc["template-id"] || "", 200);
    if (!title) continue;
    const host = cleanText(doc.host || doc.matched_at || doc.url || "", 200);
    const descParts = [
      String(info.description || ""),
      doc.matched_at && doc.matched_at !== host ? `Matched at ${doc.matched_at}` : "",
      doc.templateID ? `Nuclei template ${doc.templateID}` : "Imported from Nuclei",
    ].filter(Boolean);
    const hay = JSON.stringify(doc);
    const cve =
      (CVE_IN_TEXT.exec(hay) || [])[0]?.toUpperCase() ||
      ((info.reference || "") + "").match(/CVE-\d{4}-\d{4,}/i)?.[0]?.toUpperCase() ||
      "";
    out.push({
      title,
      severity: normalizeSeverity(info.severity || doc.severity),
      description: descParts.join("\n\n").slice(0, 8000),
      assetName: host,
      cve,
    });
    if (out.length >= MAX_IMPORT_FINDINGS) break;
  }
  if (!out.length)
    throw new Error("No Nuclei findings found (expected JSON lines with template info)");
  return out;
}

export function parseDependabotJson(text) {
  let doc;
  try {
    doc = JSON.parse(String(text || ""));
  } catch {
    throw new Error("Not valid JSON - expected a Dependabot alerts export");
  }
  const alerts = Array.isArray(doc) ? doc : Array.isArray(doc?.alerts) ? doc.alerts : null;
  if (!alerts) throw new Error("No Dependabot alerts array found in this JSON");
  const out = [];
  for (const a of alerts) {
    const adv = a.security_advisory || a.securityAdvisory || {};
    const dep = a.dependency || {};
    const pkg = dep.package?.name || dep.package_name || "";
    const title = cleanText(
      adv.summary || adv.ghsa_id || adv.cve_id || "Dependency vulnerability",
      200,
    );
    const vuln = a.vulnerability || {};
    const descParts = [
      String(adv.description || ""),
      vuln.vulnerable_version_range ? `Vulnerable: ${vuln.vulnerable_version_range}` : "",
      vuln.first_patched_version?.identifier
        ? `First patched: ${vuln.first_patched_version.identifier}`
        : "",
      adv.html_url ? `Advisory: ${adv.html_url}` : "Imported from Dependabot alerts",
    ].filter(Boolean);
    const cve =
      (CVE_IN_TEXT.exec(JSON.stringify(a)) || [])[0]?.toUpperCase() ||
      String(adv.cve_id || "").toUpperCase();
    out.push({
      title: pkg ? cleanText(`${title} in ${pkg}`, 200) : title,
      severity: normalizeSeverity(adv.severity || a.severity),
      description: descParts.join("\n\n").slice(0, 8000),
      assetName: cleanText(pkg, 200),
      cve: CVE_IN_TEXT.test(cve) ? cve : "",
    });
    if (out.length >= MAX_IMPORT_FINDINGS) break;
  }
  if (!out.length) throw new Error("No Dependabot alerts found in this file");
  return out;
}

const ASSET_ALIASES = {
  name: ["name", "asset", "hostname", "host", "asset name"],
  env: ["env", "environment"],
  criticality: ["criticality", "risk", "importance"],
  ownerName: ["owner", "owner name", "team"],
  type: ["type", "kind", "category"],
  url: ["url", "link", "endpoint", "address"],
};

export function parseAssetsCsv(text) {
  const raw = String(text || "");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) throw new Error("CSV needs a header row plus at least one asset row");
  const header = splitCsvRow(lines[0]).map((h) =>
    h
      .toLowerCase()
      .replace(/^\uFEFF/, "")
      .trim(),
  );
  const col = {};
  for (const [field, aliases] of Object.entries(ASSET_ALIASES)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx >= 0) col[field] = idx;
  }
  if (col.name === undefined)
    throw new Error(
      "Could not find a name/asset/host column - expected headers like name,env,criticality",
    );
  const out = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvRow(line);
    const get = (f) => (col[f] !== undefined ? cells[col[f]] || "" : "");
    const name = cleanText(get("name"), 200);
    if (!name) continue;
    const crit = normalizeSeverity(get("criticality"));
    out.push({
      name,
      env: cleanText(get("env"), 40) || "Production",
      criticality: ["Critical", "High", "Medium", "Low"].includes(crit) ? crit : "Medium",
      ownerName: cleanText(get("ownerName"), 80),
      type: cleanText(get("type"), 40) || "Other",
      url: cleanText(get("url"), 300),
    });
    if (out.length >= 500) break;
  }
  if (!out.length) throw new Error("No assets found in this CSV");
  return out;
}

export function parseImportFile(name, text) {
  const lower = String(name || "").toLowerCase();
  const trimmed = String(text || "").trimStart();
  if (trimmed.startsWith("<")) return parseBurpXml(text);
  if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) return parseNucleiJsonl(text);
  if (trimmed.startsWith("[")) return parseDependabotJson(text);
  if (lower.endsWith(".sarif") || lower.endsWith(".json") || trimmed.startsWith("{")) {
    try {
      return parseSarif(text);
    } catch (e) {
      try {
        return parseDependabotJson(text);
      } catch {
        throw e;
      }
    }
  }
  const jsonLines = trimmed.split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
  if (
    jsonLines.length > 1 &&
    jsonLines.length === trimmed.split(/\r?\n/).filter((l) => l.trim()).length
  ) {
    try {
      return parseNucleiJsonl(text);
    } catch {
      /* fall through to CSV error */
    }
  }
  return parseFindingsCsv(text);
}
