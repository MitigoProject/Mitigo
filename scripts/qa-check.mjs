// HTTP QA sweep + nav-target integrity. Run: node scripts/qa-check.mjs [baseUrl] (see checks.md)
import fs from 'node:fs'
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '')
const fails = []
const warns = []
const note = (bad, msg) => { (bad ? fails : warns).push(msg); console.log((bad ? 'FAIL ' : 'WARN ') + msg) }

const pages = ['/', '/login', '/docs', '/status', '/terms', '/privacy', '/dashboard', '/reports', '/projects', '/assets', '/members', '/analytics', '/notifications', '/search', '/settings', '/profile', '/api-center', '/audit', '/onboarding', '/denied', '/editor', '/overview', '/kanban', '/queue', '/timeline', '/graph', '/export', '/rules', '/project-settings', '/empty', '/invite/badtoken', '/share/badtoken', '/auth/callback', '/definitely-not-a-route']
let homeHtml = ''
for (const p of pages) {
  const r = await fetch(BASE + p, { redirect: 'manual', headers: { Accept: 'text/html' } })
  const body = await r.text()
  if (p === '/') homeHtml = body
  const errText = /Internal Server Error|Application error|Unhandled/i.test(body)
  if (r.status >= 500 || errText) note(true, `PAGE ${p} -> ${r.status}${errText ? ' (error text in body)' : ''}`)
  else if (r.status >= 400) note(false, `PAGE ${p} -> ${r.status} (expected for unknown/bad-token routes)`)
  else console.log(`ok   PAGE ${p} -> ${r.status}`)
}

// headers on /
{
  const r = await fetch(BASE + '/', { headers: { Accept: 'text/html' } })
  for (const h of ['x-content-type-options', 'x-frame-options', 'referrer-policy']) {
    if (!r.headers.get(h)) note(true, `HEADER missing ${h} on /`)
    else console.log(`ok   HEADER ${h}: ${r.headers.get(h)}`)
  }
}

// static essentials
for (const p of ['/robots.txt', '/sitemap.xml', '/humans.txt', '/manifest.webmanifest', '/favicon.ico', '/logo.png', '/.well-known/security.txt']) {
  const r = await fetch(BASE + p)
  if (r.status !== 200) note(true, `STATIC ${p} -> ${r.status}`)
  else console.log(`ok   STATIC ${p} -> 200`)
}

// APIs
const api = async (path, expect, label) => {
  const r = await fetch(BASE + path, { headers: { Accept: 'application/json' } })
  const txt = await r.text()
  let j = null; try { j = JSON.parse(txt) } catch {}
  if (r.status !== expect) note(true, `API ${label || path} -> ${r.status} (expected ${expect}) body=${txt.slice(0, 120)}`)
  else console.log(`ok   API ${label || path} -> ${r.status}`)
  return { r, j, txt }
}
const health = await api('/api/public/health', 200)
if (health.j && !health.j.services) note(true, 'API health payload missing services')
const hist = await api('/api/public/health-history', 200)
const oa = await api('/api/openapi.json', 200)
if (oa.j) {
  const n = Object.keys(oa.j.paths || {}).length
  console.log(`ok   API openapi paths=${n} version=${oa.j.openapi}`)
  if (n < 40) note(true, `openapi paths only ${n}`)
}
await api('/api/state', 401, 'state unauth')
await api('/api/me', 401, 'me unauth')
await api('/api/public/share/badtoken', 404, 'public share bad token')
await api('/api/public/stats', 200, 'public stats')

// assets referenced by homepage
{
  const refs = [...new Set([...homeHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]))]
  console.log(`--- checking ${refs.length} asset refs from / ---`)
  let bad = 0
  for (const a of refs) {
    const r = await fetch(BASE + a)
    if (r.status !== 200) { bad++; note(true, `ASSET ${a} -> ${r.status}`) }
  }
  if (!bad) console.log(`ok   all ${refs.length} assets 200`)
}

// nav target integrity: every go=/nav() target in the UI must map to a real route file
{
  const routesDir = new URL('../src/routes/', import.meta.url)
  const appRoutes = new Set(fs.readdirSync(routesDir).filter(f => f.startsWith('_app.')).map(f => f.replace(/^_app\./, '').split('.')[0]))
  const specials = new Set(['landing', 'docs', 'terms', 'privacy', 'status', 'login', 'invite', 'share', 'auth', 'report'])
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(new URL(e.name + '/', d)) : [new URL(e.name, d)])
  const targets = new Set()
  for (const f of walk(new URL('../src/mitigo/', import.meta.url))) {
    if (!/\.(jsx|js)$/.test(f.pathname)) continue
    const text = fs.readFileSync(f, 'utf8')
    for (const m of text.matchAll(/go="([a-z][a-z0-9-]*)"/g)) targets.add(m[1])
    for (const m of text.matchAll(/nav\('([a-z][a-z0-9-]*)'/g)) targets.add(m[1])
  }
  const missing = [...targets].filter(t => !appRoutes.has(t) && !specials.has(t))
  if (missing.length) note(true, 'NAV missing route files for targets: ' + missing.join(', '))
  else console.log(`ok   NAV ${targets.size} go/nav targets all map to real routes`)
}

console.log(`\n=== HTTP QA: ${fails.length} failures, ${warns.length} warnings ===`)
for (const f of fails) console.log('FAIL:', f)
for (const w of warns) console.log('warn:', w)
process.exit(fails.length ? 1 : 0)
