// Extended finding details (affected versions, business impact and any
// project-defined custom fields). The database has no generic JSON column on
// reports, so the server packs these into the description column inside a
// delimited block and hands them back parsed (see api.server.js /api/state),
// which keeps every other part of the app - exports included - working with
// clean text. This codec is shared by the server, the editor and exports.

export const DETAILS_OPEN = '<!--mitigo-details-->'
export const DETAILS_CLOSE = '<!--/mitigo-details-->'
const BLOCK_RE = /<!--mitigo-details-->[\s\S]*?<!--\/mitigo-details-->\s*/
const BLOCK_RE_ALL = new RegExp(BLOCK_RE.source, 'g')

export const emptyDetails = () => ({ affectedVersions: '', businessImpact: '', custom: {} })

// Normalizes anything coming from a client or a stored block into the one
// shape the app uses. Values are clamped; custom keys are slug-safe.
export function sanitizeDetails(input) {
  const d = emptyDetails()
  if (!input || typeof input !== 'object') return d
  d.affectedVersions = String(input.affectedVersions || '').slice(0, 4000)
  d.businessImpact = String(input.businessImpact || '').slice(0, 4000)
  if (input.custom && typeof input.custom === 'object') {
    for (const [k, v] of Object.entries(input.custom).slice(0, 30)) {
      if (/^[a-z0-9_-]{1,30}$/.test(k)) d.custom[k] = String(v ?? '').slice(0, 2000)
    }
  }
  return d
}

export function detailsIsEmpty(d) {
  const s = sanitizeDetails(d)
  return !s.affectedVersions.trim() && !s.businessImpact.trim() && !Object.values(s.custom).some(v => String(v).trim())
}

// Splits a stored description into { clean, details }.
export function parseDetails(description) {
  const text = String(description || '')
  const m = text.match(/<!--mitigo-details-->([\s\S]*?)<!--\/mitigo-details-->/)
  let details = emptyDetails()
  if (m) {
    try { details = sanitizeDetails(JSON.parse(m[1])) } catch { /* corrupted block: drop it */ }
  }
  const clean = text.replace(BLOCK_RE_ALL, '').replace(/\n{3,}/g, '\n\n').trimEnd()
  return { clean, details }
}

// Removes any existing block, then appends the details JSON when non-empty.
export function packDetails(description, details) {
  const clean = String(description || '').replace(BLOCK_RE_ALL, '').trimEnd()
  const s = sanitizeDetails(details)
  if (detailsIsEmpty(s)) return clean
  return `${clean}${clean ? '\n\n' : ''}${DETAILS_OPEN}\n${JSON.stringify(s)}\n${DETAILS_CLOSE}`
}

// "Label: value" lines for documents/exports, built from the project's field definitions.
export function customFieldLines(details, customFields = []) {
  const s = sanitizeDetails(details)
  return (customFields || [])
    .map(f => [f.label || f.key, String(s.custom[f.key] ?? '').trim()])
    .filter(([, v]) => v)
    .map(([label, v]) => `${label}: ${v}`)
}
