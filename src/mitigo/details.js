export const DETAILS_OPEN = "<!--mitigo-details-->";
export const DETAILS_CLOSE = "<!--/mitigo-details-->";
const BLOCK_RE = /<!--mitigo-details-->[\s\S]*?<!--\/mitigo-details-->\s*/;
const BLOCK_RE_ALL = new RegExp(BLOCK_RE.source, "g");

export const emptyDetails = () => ({
  affectedVersions: "",
  businessImpact: "",
  pocLinks: "",
  custom: {},
});

export function sanitizeDetails(input) {
  const d = emptyDetails();
  if (!input || typeof input !== "object") return d;
  d.affectedVersions = String(input.affectedVersions || "").slice(0, 4000);
  d.businessImpact = String(input.businessImpact || "").slice(0, 4000);
  // External PoC links (Google Drive / OneDrive): stored as newline-separated
  // https URLs, nothing else. The API validates the host allowlist before
  // calling this; here only the shape is enforced, so a hand-edited row can
  // never turn into a javascript:/data: link.
  d.pocLinks = String(input.pocLinks || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^https:\/\/\S+$/i.test(s))
    .slice(0, 5)
    .map((s) => s.slice(0, 500))
    .join("\n");
  if (input.custom && typeof input.custom === "object") {
    for (const [k, v] of Object.entries(input.custom).slice(0, 30)) {
      if (/^[a-z0-9_-]{1,30}$/.test(k)) d.custom[k] = String(v ?? "").slice(0, 2000);
    }
  }
  return d;
}

export function detailsIsEmpty(d) {
  const s = sanitizeDetails(d);
  return (
    !s.affectedVersions.trim() &&
    !s.businessImpact.trim() &&
    !s.pocLinks.trim() &&
    !Object.values(s.custom).some((v) => String(v).trim())
  );
}

export function parseDetails(description) {
  const text = String(description || "");
  const m = text.match(/<!--mitigo-details-->([\s\S]*?)<!--\/mitigo-details-->/);
  let details = emptyDetails();
  if (m) {
    try {
      details = sanitizeDetails(JSON.parse(m[1]));
    } catch {}
  }
  const clean = text
    .replace(BLOCK_RE_ALL, "")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
  return { clean, details };
}

export function packDetails(description, details) {
  const clean = String(description || "")
    .replace(BLOCK_RE_ALL, "")
    .trimEnd();
  const s = sanitizeDetails(details);
  if (detailsIsEmpty(s)) return clean;
  return `${clean}${clean ? "\n\n" : ""}${DETAILS_OPEN}\n${JSON.stringify(s)}\n${DETAILS_CLOSE}`;
}

export function customFieldLines(details, customFields = []) {
  const s = sanitizeDetails(details);
  return (customFields || [])
    .map((f) => [f.label || f.key, String(s.custom[f.key] ?? "").trim()])
    .filter(([, v]) => v)
    .map(([label, v]) => `${label}: ${v}`);
}
