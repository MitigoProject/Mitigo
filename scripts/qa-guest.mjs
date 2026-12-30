// Guest-mode QA: drives the exact guest.js code paths the browser UI uses.
// Run: node scripts/qa-guest.mjs (see checks.md)
// QA harness: drives the exact guest-mode code paths the browser UI uses.
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}
const G = await import(new URL('../src/mitigo/guest.js', import.meta.url).href)

const results = []
const run = async (name, fn, opts = {}) => {
  try {
    const out = await fn()
    results.push({ name, ok: true, info: out === undefined ? '' : String(out).slice(0, 120) })
    console.log(`PASS  ${name}${out !== undefined ? '  -> ' + String(out).slice(0, 120) : ''}`)
    return out
  } catch (e) {
    const env = /fetch|network|ENOTFOUND|ECONN|example\.com|getaddrinfo/i.test(e.message || '')
    const hard = !(env && opts.allowEnvFail)
    results.push({ name, ok: !hard, hard, error: e.message })
    console.log(`${hard ? 'FAIL' : 'WARN'}  ${name}  -> ${e.message}`)
    return undefined
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

let GID, PID, AID, RID, CID, KEYID, HID, TOKEN
await run('create guest account', async () => {
  const s = G.createGuestSession('QA Tester')
  GID = s.guestId
  assert(/^GUEST-[A-Z0-9]{6,}$/.test(GID), 'bad guest id: ' + GID)
  return GID
})
await run('get guest session', async () => {
  const s = G.getGuestSession()
  assert(s && s.guestId === GID, 'session mismatch')
  return s.guestId
})
await run('GET /api/me', async () => {
  const me = await G.guestRequest('GET', '/api/me')
  assert(me.user && me.user.isGuest === true, 'not flagged guest')
  assert(me.user.name === 'QA Tester', 'name mismatch: ' + me.user.name)
  return me.user.email || me.user.name
})
await run('PATCH /api/me onboarded', async () => {
  await G.guestRequest('PATCH', '/api/me', { onboarded: true })
  const me = await G.guestRequest('GET', '/api/me')
  assert(me.user.onboarded === true, 'onboarded not set')
  return 'onboarded=true'
})
await run('GET /api/state (initial)', async () => {
  const st = await G.guestRequest('GET', '/api/state')
  for (const k of ['projects', 'members', 'reports', 'assets', 'notifications', 'audit']) assert(Array.isArray(st[k]), k + ' not array')
  return `projects=${st.projects.length} members=${st.members.length} reports=${st.reports.length}`
})
await run('POST /api/projects', async () => {
  const r = await G.guestRequest('POST', '/api/projects', { name: 'QA Project', description: 'created by QA harness' })
  PID = r.id
  assert(PID, 'no project id')
  return r.id
})
await run('state contains project + membership', async () => {
  const st = await G.guestRequest('GET', '/api/state')
  const p = st.projects.find(x => x.id === PID)
  assert(p, 'project missing from state')
  const m = st.members.find(x => x.projectId === PID && x.userId === GID)
  assert(m, 'membership missing')
  return `role=${m.role} prefix=${p.prefix}`
})
await run('POST asset', async () => {
  const r = await G.guestRequest('POST', `/api/projects/${PID}/assets`, { name: 'api.example.com', type: 'Domain', url: 'https://api.example.com', env: 'Production' })
  AID = r.id
  assert(AID, 'no asset id')
  return r.id
})
await run('POST report (full fields)', async () => {
  const r = await G.guestRequest('POST', `/api/projects/${PID}/reports`, {
    title: 'SQL injection in login form', severity: 'High', type: 'Injection', assetId: AID,
    endpoint: '/login', cve: '', refs: 'https://owasp.org/', cvss: '8.6',
    impact: 'Authentication bypass possible.', steps: '1. Send payload. 2. Observe error.',
    poc: "' OR 1=1 --", remediation: 'Use parameterized queries.', description: 'QA finding.',
  })
  RID = r.id
  assert(RID && r.refId, 'no report id/refId')
  return `${r.refId} ${r.id}`
})
await run('report visible in state', async () => {
  const st = await G.guestRequest('GET', '/api/state')
  const rep = st.reports.find(r => r.id === RID)
  assert(rep && (rep.title || '').includes('SQL injection'), 'report mismatch')
  return rep.refId + ' status=' + rep.status
})
await run('POST comment', async () => {
  const r = await G.guestRequest('POST', `/api/reports/${RID}/comments`, { text: 'Triaging this now.' })
  assert(r.ok === true, 'comment post not ok: ' + JSON.stringify(r))
  const st = await G.guestRequest('GET', '/api/state')
  const rep = st.reports.find(x => x.id === RID)
  const c = (rep.comments || []).find(x => (x.text || x.body || '').includes('Triaging'))
  assert(c, 'comment not found in state')
  CID = c.id
  return CID
})
await run('POST comment reaction', async () => {
  const r = await G.guestRequest('POST', `/api/reports/${RID}/comments/${CID}/react`, { emoji: '\uD83D\uDC4D' })
  return JSON.stringify(r).slice(0, 80)
})
await run('assign report to self', async () => {
  const r = await G.guestRequest('POST', `/api/reports/${RID}/assign`, { assigneeId: GID })
  return JSON.stringify(r).slice(0, 80)
})
await run('PATCH report status', async () => {
  const r = await G.guestRequest('PATCH', `/api/reports/${RID}`, { status: 'In Progress' })
  return JSON.stringify(r).slice(0, 80)
})
await run('POST share link', async () => {
  const r = await G.guestRequest('POST', `/api/reports/${RID}/share`, {})
  TOKEN = r.token || r.link?.token || ''
  return 'token=' + (TOKEN ? TOKEN.slice(0, 8) + '...' : JSON.stringify(r).slice(0, 100))
})
await run('GET public share (by token)', async () => {
  assert(TOKEN, 'no token from share step')
  const r = await G.guestRequest('GET', `/api/public/share/${TOKEN}`)
  return JSON.stringify(r).slice(0, 100)
})
await run('create API key', async () => {
  const r = await G.guestRequest('POST', `/api/projects/${PID}/keys`, { name: 'qa-key' })
  KEYID = r.id || r.key?.id
  assert(KEYID, 'no key id in: ' + JSON.stringify(r).slice(0, 150))
  return 'keyId=' + KEYID + ' secretPrefix=' + String(r.secret || r.key?.secret || '').slice(0, 6)
})
await run('list API keys (via state)', async () => {
  const st = await G.guestRequest('GET', '/api/state')
  const arr = (st.apiKeys || st.keys || []).filter(k => (k.project_id || k.projectId) === PID)
  assert(arr.length >= 1, 'key missing from state')
  assert(!arr[0].hash || arr[0].hash === 'local-only', 'hash leaked')
  return arr.length + ' key(s), stored prefix=' + arr[0].prefix
})
await run('create webhook', async () => {
  const r = await G.guestRequest('POST', '/api/webhooks', { projectId: PID, name: 'qa-hook', url: 'https://example.com/hook', events: ['report.created'] })
  HID = r.id || r.webhook?.id
  assert(HID, 'no webhook id in: ' + JSON.stringify(r).slice(0, 150))
  return HID
})
await run('test webhook (network-dependent)', async () => {
  const r = await G.guestRequest('POST', `/api/webhooks/${HID}/test`, {})
  return JSON.stringify(r).slice(0, 100)
}, { allowEnvFail: true })
await run('GET project audit', async () => {
  const r = await G.guestRequest('GET', `/api/projects/${PID}/audit`)
  const arr = r.audit || r.items || r
  assert(Array.isArray(arr), 'audit not array')
  return arr.length + ' entries'
})
await run('clone project', async () => {
  const r = await G.guestRequest('POST', `/api/projects/${PID}/clone`, { name: 'QA Clone' })
  assert(r.id, 'no clone id')
  const st = await G.guestRequest('GET', '/api/state')
  assert(st.projects.some(p => p.id === r.id), 'clone missing from state')
  return r.id
})
await run('assets CSV import', async () => {
  const r = await G.guestRequest('POST', `/api/projects/${PID}/assets-import`, { text: 'name,url,type\nimported.example.com,https://imported.example.com,Domain\n' })
  return JSON.stringify(r).slice(0, 100)
}, { soft: true })
await run('GET /api/openapi.json (guest)', async () => {
  const r = await G.guestRequest('GET', '/api/openapi.json')
  const paths = Object.keys(r.paths || r || {}).length
  assert(paths > 0, 'no paths')
  return paths + ' paths'
})
await run('GET login history', async () => {
  const r = await G.guestRequest('GET', '/api/me/login-history')
  return JSON.stringify(r).slice(0, 80)
})
await run('POST notifications read-all', async () => {
  const r = await G.guestRequest('POST', '/api/notifications/read-all', {})
  return JSON.stringify(r).slice(0, 80)
})
await run('GET compliance pack', async () => {
  const r = await G.guestRequest('GET', `/api/projects/${PID}/compliance/soc2`)
  return JSON.stringify(r).slice(0, 80)
}, { soft: true })
await run('resume guest session', async () => {
  const s = G.resumeGuestSession(GID.toLowerCase(), 'QA Tester')
  assert(s.guestId === GID && s.resumed === true, 'resume mismatch ' + JSON.stringify(s))
  return 'resumed'
})
await run('state after resume keeps data', async () => {
  const st = await G.guestRequest('GET', '/api/state')
  assert(st.reports.length >= 1, 'report lost after resume, reports=' + st.reports.length)
  return `reports=${st.reports.length} projects=${st.projects.length}`
})
await run('erase guest data', async () => {
  G.eraseGuestData()
  assert(G.getGuestSession() === null, 'session still present after erase')
  return 'erased'
})

const hard = results.filter(r => r.hard)
console.log(`\n=== GUEST QA: ${results.length - hard.length}/${results.length} passed, ${hard.length} hard failures ===`)
for (const f of hard) console.log('HARD FAIL:', f.name, '->', f.error)
process.exit(hard.length ? 1 : 0)
