// Mitigo go-live verification (todo.md section 7, automated part).
//
// Usage:
//   node scripts/go-live-check.mjs https://yourdomain
//   npm run go-live -- https://yourdomain --key mtg_xxx --project <project-id> --create-draft
//   node scripts/go-live-check.mjs https://yourdomain --token <supabase-access-token>
//
// Options (or env equivalents MITIGO_BASE_URL / MITIGO_API_KEY / MITIGO_SESSION_TOKEN):
//   --key <mtg_...>        project API key: verifies keys are rejected on account
//                          endpoints and (with --project --create-draft) can file a draft
//   --project <id>         project id for the API-key draft check
//   --create-draft         actually POST a throwaway draft report with the key
//   --token <jwt>          signed-in session token: /api/me + /api/state checks
//   --webhook-id <id>      also POSTs the webhook Test action for this webhook
//   --connection-id <id>   also POSTs Run for this backup destination (opt-in!)
//   --timeout <ms>         per-request timeout (default 10000)
//
// Exit code 0 when every non-skipped check passes, 1 otherwise.
// Nothing here replaces the manual boxes in docs/GOLIVE.md (real sign-in,
// inbox/spam check, invitee acceptance, mobile viewport) - those need a
// human, a browser and real accounts. This script covers everything that
// can be asserted over HTTP.

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const has = (name) => args.includes(name)

const baseRaw = opt('--base') || args.find(a => /^https?:\/\//.test(a)) || process.env.MITIGO_BASE_URL || ''
if (!baseRaw) {
  console.error('Usage: node scripts/go-live-check.mjs https://yourdomain [--key mtg_...] [--token <jwt>] [--project <id>] [--create-draft]')
  process.exit(2)
}
const BASE = baseRaw.replace(/\/$/, '')
const API_KEY = opt('--key') || process.env.MITIGO_API_KEY || ''
const TOKEN = opt('--token') || process.env.MITIGO_SESSION_TOKEN || ''
const PROJECT = opt('--project') || ''
const WEBHOOK_ID = opt('--webhook-id') || ''
const CONNECTION_ID = opt('--connection-id') || ''
const TIMEOUT = Number(opt('--timeout') || 10000)

const results = []
const record = (status, name, detail = '') => results.push({ status, name, detail })

async function req(path, { method = 'GET', headers = {}, body } = {}) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT)
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: { Accept: 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
      redirect: 'follow',
    })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* html or plain text */ }
    return { status: res.status, headers: res.headers, text, json }
  } finally {
    clearTimeout(timer)
  }
}

const authHeaders = (token) => token ? { Authorization: `Bearer ${token}` } : {}

async function main() {
  console.log(`Mitigo go-live check against ${BASE}\n`)

  // 1. Reachable over HTTPS (padlock) - a successful TLS handshake is the check.
  const isHttps = BASE.startsWith('https://')
  let home = null
  try {
    // Browsers send text/html; a JSON-only Accept makes the SSR router answer 406.
    home = await req('/', { headers: { Accept: 'text/html' } })
    record(home.status === 200 ? 'pass' : 'fail', 'Site reachable' + (isHttps ? ' over HTTPS (TLS valid)' : ''), `GET / -> ${home.status}`)
    if (!isHttps) record('warn', 'Base URL is not HTTPS', 'padlock check needs an https:// base URL')
  } catch (e) {
    record('fail', 'Site reachable', `${e.name === 'AbortError' ? 'timed out' : e.message}`)
    return finish()
  }

  // 2. Mixed content: absolute http:// asset references in the homepage HTML.
  const mixed = [...home.text.matchAll(/(?:src|href)\s*=\s*["'](http:\/\/[^"']+)["']/gi)]
    .map(m => m[1])
    .filter(u => !/w3\.org|schema\.org/.test(u))
  record(mixed.length ? 'fail' : 'pass', 'No mixed content on homepage', mixed.length ? mixed.slice(0, 3).join(', ') : 'no http:// asset URLs')

  // 3. Public pages.
  for (const page of ['/login', '/docs', '/status', '/terms', '/privacy']) {
    try {
      const r = await req(page, { headers: { Accept: 'text/html' } })
      record(r.status === 200 ? 'pass' : 'fail', `Page ${page}`, `HTTP ${r.status}`)
    } catch (e) { record('fail', `Page ${page}`, e.message) }
  }

  // 4. Essential static files.
  for (const file of ['/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/.well-known/security.txt']) {
    try {
      const r = await req(file)
      record(r.status === 200 ? 'pass' : 'fail', `Static file ${file}`, `HTTP ${r.status}`)
    } catch (e) { record('fail', `Static file ${file}`, e.message) }
  }

  // 5. Security headers on the homepage response.
  const h = home.headers
  record(h.get('x-content-type-options') ? 'pass' : 'fail', 'Header x-content-type-options', h.get('x-content-type-options') || 'missing')
  const frameOk = h.get('x-frame-options') || (h.get('content-security-policy') || '').includes('frame-ancestors')
  record(frameOk ? 'pass' : 'fail', 'Header x-frame-options / frame-ancestors', h.get('x-frame-options') || 'missing')
  record(h.get('referrer-policy') ? 'pass' : 'warn', 'Header referrer-policy', h.get('referrer-policy') || 'missing')

  // 6. Public API surface.
  try {
    const r = await req('/api/public/health')
    const ok = r.status === 200 && r.json && (r.json.status === 'operational' || r.json.status === 'degraded')
    record(ok ? 'pass' : 'fail', 'GET /api/public/health', r.json ? `status=${r.json.status}` : `HTTP ${r.status}`)
  } catch (e) { record('fail', 'GET /api/public/health', e.message) }
  try {
    const r = await req('/api/openapi.json')
    record(r.status === 200 && r.json?.openapi ? 'pass' : 'fail', 'GET /api/openapi.json', r.json?.openapi ? `OpenAPI ${r.json.openapi}, ${Object.keys(r.json.paths || {}).length} paths` : `HTTP ${r.status}`)
  } catch (e) { record('fail', 'GET /api/openapi.json', e.message) }
  try {
    const r = await req('/api/public/share/__go_live_probe__')
    record(r.status === 404 ? 'pass' : 'warn', 'Share endpoint rejects unknown tokens', `HTTP ${r.status} (404 expected)`)
  } catch (e) { record('fail', 'Share endpoint', e.message) }

  // 7. Unauthenticated state must be rejected.
  try {
    const r = await req('/api/state')
    record(r.status === 401 ? 'pass' : 'fail', 'GET /api/state without auth is rejected', `HTTP ${r.status} (401 expected)`)
  } catch (e) { record('fail', 'GET /api/state without auth', e.message) }

  // 8. API key behaviour (section 7: key rejected on /api/state, works on project endpoints).
  if (API_KEY) {
    try {
      const r = await req('/api/state', { headers: authHeaders(API_KEY) })
      record(r.status === 403 ? 'pass' : 'fail', 'API key rejected on /api/state', `HTTP ${r.status} (403 expected)`)
    } catch (e) { record('fail', 'API key on /api/state', e.message) }
    if (PROJECT && has('--create-draft')) {
      try {
        const r = await req(`/api/projects/${PROJECT}/reports`, {
          method: 'POST',
          headers: authHeaders(API_KEY),
          body: { title: 'Go-live check draft (safe to delete)', severity: 'Low', impact: 'Created by scripts/go-live-check.mjs', steps: 'n/a', poc: 'n/a', remediation: 'n/a', draft: true },
        })
        record(r.status === 200 || r.status === 201 ? 'pass' : 'fail', 'API key can file a draft in its project', `HTTP ${r.status}${r.json?.refId ? ' ref ' + r.json.refId : ''}`)
      } catch (e) { record('fail', 'API key draft creation', e.message) }
    } else {
      record('skip', 'API key draft creation', PROJECT ? 'pass --create-draft to actually post one' : 'needs --project <id> --create-draft')
    }
  } else {
    record('skip', 'API key checks', 'pass --key mtg_... to run')
  }

  // 9. Session-token checks.
  if (TOKEN) {
    try {
      const me = await req('/api/me', { headers: authHeaders(TOKEN) })
      record(me.status === 200 ? 'pass' : 'fail', 'GET /api/me with session token', `HTTP ${me.status}`)
      const st = await req('/api/state', { headers: authHeaders(TOKEN) })
      record(st.status === 200 ? 'pass' : 'fail', 'GET /api/state with session token', `HTTP ${st.status}${st.json?.projects ? `, ${st.json.projects.length} project(s)` : ''}`)
    } catch (e) { record('fail', 'Session-token checks', e.message) }
    if (WEBHOOK_ID) {
      try {
        const r = await req(`/api/webhooks/${WEBHOOK_ID}/test`, { method: 'POST', headers: authHeaders(TOKEN), body: {} })
        record(r.json?.ok ? 'pass' : 'fail', 'Webhook test delivery', r.json?.message || `HTTP ${r.status}`)
      } catch (e) { record('fail', 'Webhook test delivery', e.message) }
    } else {
      record('skip', 'Webhook test delivery', 'pass --webhook-id <id> to run against a real webhook (point it at a request bin first)')
    }
    if (CONNECTION_ID) {
      try {
        const r = await req(`/api/me/connections/${CONNECTION_ID}/run`, { method: 'POST', headers: authHeaders(TOKEN), body: { projectIds: [] } })
        record(r.status === 200 ? 'pass' : 'warn', 'Backup destination run', `HTTP ${r.status} - confirm the payload landed in your storage`)
      } catch (e) { record('fail', 'Backup destination run', e.message) }
    } else {
      record('skip', 'Backup destination run', 'pass --connection-id <id> to run one backup')
    }
  } else {
    record('skip', 'Session-token checks', 'pass --token <supabase access token> to run')
  }

  return finish()
}

function finish() {
  console.log('')
  for (const r of results) {
    const icon = { pass: 'PASS', fail: 'FAIL', warn: 'WARN', skip: 'SKIP' }[r.status]
    console.log(`[${icon}] ${r.name}${r.detail ? ' - ' + r.detail : ''}`)
  }
  const failed = results.filter(r => r.status === 'fail').length
  const passed = results.filter(r => r.status === 'pass').length
  const skipped = results.filter(r => r.status === 'skip').length
  const warned = results.filter(r => r.status === 'warn').length
  console.log(`\n${passed} passed, ${failed} failed, ${warned} warnings, ${skipped} skipped`)
  if (failed) {
    console.log('Manual boxes still to do by hand: see docs/GOLIVE.md')
    process.exit(1)
  }
  console.log('Automated checks passed. Manual boxes (sign-in flows, inbox/spam, invite acceptance, mobile viewport): see docs/GOLIVE.md')
}

main().catch(e => { console.error('go-live-check crashed:', e.message); process.exit(1) })
