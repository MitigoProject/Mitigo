const SEVERITY_MAP = [
  [/critical/i, 'Critical'],
  [/high/i, 'High'],
  [/medium|moderate/i, 'Medium'],
  [/low/i, 'Low'],
  [/info|informational|none/i, 'Info'],
]

export function normalizeSeverity(v, fallback = 'Medium') {
  const s = String(v ?? '').trim()
  for (const [re, sev] of SEVERITY_MAP) if (re.test(s)) return sev
  const n = Number(s)
  if (Number.isFinite(n) && s !== '') {
    if (n >= 9) return 'Critical'
    if (n >= 7) return 'High'
    if (n >= 4) return 'Medium'
    if (n > 0) return 'Low'
    return 'Info'
  }
  return fallback
}

const CVE_IN_TEXT = /CVE-\d{4}-\d{4,}/i

function cleanText(v, max) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

export const MAX_IMPORT_FINDINGS = 200

export function parseSarif(text) {
  let doc
  try { doc = JSON.parse(String(text || '')) } catch { throw new Error('Not valid JSON - expected a SARIF file') }
  const runs = Array.isArray(doc?.runs) ? doc.runs : []
  if (!runs.length && doc?.$schema === undefined && !doc?.version) throw new Error('No SARIF runs found in this file')
  const out = []
  for (const run of runs) {
    const toolName = cleanText(run?.tool?.driver?.name || '', 60)
    const rules = new Map()
    for (const r of run?.tool?.driver?.rules || []) if (r?.id) rules.set(r.id, r)
    for (const res of run?.results || []) {
      if (!res) continue
      const rule = rules.get(res.ruleId) || {}
      const title = cleanText(
        res.message?.text || rule.shortDescription?.text || rule.fullDescription?.text || res.ruleId || 'Untitled finding',
        200,
      )
      const props = res.properties || {}
      const level = res.level || rule.defaultConfiguration?.level || ''
      const severity = normalizeSeverity(props.severity || props['security-severity'] || level)
      const loc = (res.locations || [])[0]?.physicalLocation || {}
      const uri = cleanText(loc.artifactLocation?.uri || '', 200)
      const startLine = loc.region?.startLine ? `:${loc.region.startLine}` : ''
      const assetName = uri ? uri + startLine : ''
      const bodyParts = [
        rule.fullDescription?.text && String(rule.fullDescription.text) !== title ? String(rule.fullDescription.text) : '',
        res.message?.text && String(res.message.text) !== title ? String(res.message.text) : '',
        toolName ? `Imported from SARIF (${toolName})` : 'Imported from SARIF',
      ].filter(Boolean)
      const description = bodyParts.join('\n\n').slice(0, 8000)
      const cve = (CVE_IN_TEXT.exec(JSON.stringify(res)) || [])[0]?.toUpperCase() || ''
      out.push({ title, severity, description, assetName, cve })
      if (out.length >= MAX_IMPORT_FINDINGS) break
    }
    if (out.length >= MAX_IMPORT_FINDINGS) break
  }
  return out
}

function splitCsvRow(line) {
  const cells = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++ } else quoted = false
      } else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { cells.push(cur.trim()); cur = '' }
    else cur += ch
  }
  cells.push(cur.trim())
  return cells
}

const COLUMN_ALIASES = {
  title: ['title', 'name', '-name', 'vulnerability', 'issue', 'summary'],
  severity: ['severity', 'risk', 'priority', 'cvss severity'],
  description: ['description', 'details', 'detail', 'impact', 'evidence', 'notes'],
  cve: ['cve', 'cve id', 'vulnerability id', 'reference'],
  asset: ['asset', 'asset name', 'host', 'url', 'target', 'endpoint', 'affected asset'],
}

export function parseFindingsCsv(text) {
  const raw = String(text || '')
  const lines = raw.split(/\r?\n/).filter(l => l.trim() !== '')
  if (lines.length < 2) throw new Error('CSV needs a header row plus at least one finding row')
  const header = splitCsvRow(lines[0]).map(h => h.toLowerCase().replace(/^﻿/, '').trim())
  const col = {}
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    const idx = header.findIndex(h => aliases.includes(h))
    if (idx >= 0) col[field] = idx
  }
  if (col.title === undefined && col.description === undefined) {
    throw new Error('Could not find title/name or description columns - expected headers like title,severity,description')
  }
  const out = []
  for (const line of lines.slice(1)) {
    const cells = splitCsvRow(line)
    const get = (f) => (col[f] !== undefined ? cells[col[f]] || '' : '')
    const title = cleanText(get('title') || get('description'), 200)
    if (!title) continue
    const cveMatch = CVE_IN_TEXT.exec(get('cve') + ' ' + get('description') + ' ' + title)
    out.push({
      title,
      severity: normalizeSeverity(get('severity')),
      description: cleanText(get('description') || title, 8000),
      assetName: cleanText(get('asset'), 200),
      cve: cveMatch ? cveMatch[0].toUpperCase() : '',
    })
    if (out.length >= MAX_IMPORT_FINDINGS) break
  }
  if (!out.length) throw new Error('No findings found in this CSV')
  return out
}

export function parseImportFile(name, text) {
  const lower = String(name || '').toLowerCase()
  const trimmed = String(text || '').trimStart()
  if (lower.endsWith('.sarif') || lower.endsWith('.json') || trimmed.startsWith('{')) return parseSarif(text)
  return parseFindingsCsv(text)
}
