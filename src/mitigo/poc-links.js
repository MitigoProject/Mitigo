// External PoC file links (Google Drive / OneDrive).
//
// A reporter can paste a link to a large PoC archive (poc.zip, a screen
// recording, a packet capture) instead of uploading it into Mitigo. The file
// then stays in the reporter's own Google Drive or OneDrive: it saves Mitigo
// storage and keeps high-sensitivity evidence with the reporter.
//
// This is a separate field from References: a reference is further reading, a
// PoC link is the reproduction evidence itself. Mitigo never fetches the link.
// The value is validated against a small host allowlist, stored as text, and
// rendered as a plain anchor the reader opens in their own browser - there is
// no server-side request, so no SSRF surface.
//
// Uploads are still allowed; a link is simply an option for big files.

export const POC_LINK_HOSTS = [
  "drive.google.com",
  "docs.google.com",
  "onedrive.live.com",
  "1drv.ms",
];
export const POC_LINK_MAX = 5;

export const POC_LINK_HELP =
  "Paste a Google Drive or OneDrive link instead of uploading a large file such as poc.zip. " +
  "Mitigo stores the link only and never downloads the file. Share the file with the people " +
  'who need it (sharing with specific people is safer than "anyone with the link").';

// Shown when an upload is refused because storage is full. Uploading is not a
// dead end: the evidence can live in the reporter's own free drive or bucket,
// and Mitigo keeps the link. Listed as concrete, free options so the reporter
// does not have to guess.
export const STORAGE_FULL_HELP =
  "Storage is full, so new uploads are blocked - existing files stay stored and " +
  "downloadable. Share the evidence as a link instead: paste a Google Drive (drive.google.com), " +
  "OneDrive (1drv.ms / onedrive.live.com) link into the Proof-of-concept file links field on the " +
  "report, or any free https host you control (Dropbox, Mega, a private S3 bucket with a " +
  "presigned link). Mitigo stores the link only and never downloads the file. Deleting old " +
  "attachments in the Storage card also frees space straight away.";

const MAX_LINE = 500;

/**
 * Normalise a PoC link field. Accepts a newline separated string (the editor
 * textarea) or an array of lines. Returns { ok, value, links } on success or
 * { ok: false, error } with a message safe to show a reporter.
 */
export function normalizePocLinks(input) {
  const lines = (
    Array.isArray(input) ? input.map((x) => String(x ?? "")) : String(input ?? "").split(/\r?\n/)
  )
    .map((s) => s.trim())
    .filter(Boolean);
  if (!lines.length) return { ok: true, value: "", links: [] };
  if (lines.length > POC_LINK_MAX) {
    return { ok: false, error: `Add at most ${POC_LINK_MAX} PoC links (one per line)` };
  }
  const out = [];
  for (const line of lines) {
    if (line.length > MAX_LINE)
      return { ok: false, error: `A PoC link is too long (${MAX_LINE} characters maximum)` };
    let url;
    try {
      url = new URL(line);
    } catch {
      return {
        ok: false,
        error: `"${line.slice(0, 60)}" is not a full link - it must start with https://`,
      };
    }
    if (url.protocol !== "https:") return { ok: false, error: "PoC links must use https://" };
    if (url.username || url.password)
      return { ok: false, error: "Remove the username and password from the PoC link" };
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!POC_LINK_HOSTS.includes(host)) {
      return {
        ok: false,
        error: `PoC links must be Google Drive or OneDrive links (${POC_LINK_HOSTS.join(", ")})`,
      };
    }
    const clean = url.toString();
    if (!out.includes(clean)) out.push(clean);
  }
  return { ok: true, value: out.join("\n"), links: out };
}

/**
 * The safe links in a stored PoC link field, for rendering and exports. Only
 * https URLs are returned, so a row edited outside the API cannot produce a
 * javascript: or data: anchor.
 */
/**
 * The refusal text for a full store: the specific ceiling that was crossed,
 * then the way forward (a link instead of an upload). One helper so every
 * upload path explains the same thing.
 */
export const storageFullMessage = (reason) =>
  `${String(reason || "Storage is full").trim()} ${STORAGE_FULL_HELP}`;

export const pocLinkList = (value) =>
  String(value ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^https:\/\/\S+$/i.test(s));
