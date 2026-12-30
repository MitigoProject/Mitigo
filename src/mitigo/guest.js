







import { packDetails, parseDetails, sanitizeDetails } from './details.js'
import { ROLE_PERMS, PERMS } from './roles.js'
import { DEFAULT_ACCESS, VISIBILITY_LABELS, accessOf, canViewNonMember, normalizeAccess, publicReportSummary, sameAccess } from './access.js'
import { toggleReaction } from './reactions.js'
import { normalizeWebhookFormat } from './webhook-format.js'





let connectorsMod = null
let cvssMod = null
const loadConnectors = async () => (connectorsMod ??= await import('./connectors.js'))
const loadCvss = async () => (cvssMod ??= await import('./cvss.js'))

export const GUEST_SESSION_KEY = 'mitigo-guest-session'
const dataKeyFor = (id) => `mitigo-guest-data:${id}`
const SEVS = ['Critical', 'High', 'Medium', 'Low', 'Info']
const SIDE = ['Reopened', 'Risk Accepted', 'Duplicate', 'False Positive']
const CLOSED_SET = ['Closed', 'Risk Accepted', 'Duplicate', 'False Positive']
const WEBHOOK_EVENTS = ['status change', 'closure', 'report created', 'comment', 'sla breach']
const EMAIL_OK = (e) => /^\S+@\S+\.\S+$/.test(e)

const store = () => { try { return globalThis.localStorage } catch { return null } }
const nowISO = () => new Date().toISOString()
const uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`
const randFrom = (n, alpha) => {
  const buf = new Uint32Array(n)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(buf)
  else for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 4294967295)
  return [...buf].map(v => alpha[v % alpha.length]).join('')
}

export const newGuestId = () => 'GUEST-' + randFrom(6, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')


export const normalizeGuestId = (v) => {
  const s = String(v || '').trim().toUpperCase().replace(/\s+/g, '')
  const core = s.replace(/^GUEST-?/, '')
  return core ? `GUEST-${core}` : ''
}

export const defaultGuestRules = () => ({
  sla: { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 0 },
  scheme: 'CVSS 4.0',
  required: ['Title required', 'Impact required', 'Steps required', 'PoC required', 'Remediation required'],
  whoCanReport: 'Pentesters', autoAssign: 'Asset owner',
  retestMandatory: true, commitRequired: true, evidenceRequired: true,
  escalateOverdue: true, notifyStatus: true,
  approveBy: 'Project Manager', revalWho: 'Any member', revalCooldownDays: 2,
  slaWarn: true, slaWarnDays: 2,
  maxFileSizeMb: 2, maxFilesPerReport: 10,
  allowApiKeys: true, allowWebhooks: true,
  retentionDays: 0,
  businessDaysSla: false, requireAssigneeBeforeFix: false, preventSelfApprove: false,
  allowDrafts: true, notifyOnComment: true, severityFromCvss: false, staleFixedWarnDays: 0,
  customFields: [], templates: [],
  admin: { archived: false, code: '', timezone: '', defaultAssigneeId: '' },
  access: { ...DEFAULT_ACCESS }
})

const tzGuess = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }

export const makeGuestUser = (id, name) => ({
  id, email: '', name: String(name || '').trim().slice(0, 80) || 'Guest',
  jobRole: 'Guest', org: '', tz: tzGuess(), skills: '', theme: 'Dark', prefs: {},
  avatarUrl: '', onboarded: false, createdAt: nowISO(), isGuest: true
})

export const emptyGuestWorkspace = (user) => ({
  v: 1, user,
  projects: [], members: [], assets: [], reports: [],
  rules: {}, roles: {}, invites: [], audit: [], notifications: [],
  apiKeys: [], webhooks: [], connections: [], watchers: []
})

const saveBlob = (id, blob) => {
  const ls = store()
  if (!ls) throw new Error('This browser blocks local storage - guest mode needs it')
  try { ls.setItem(dataKeyFor(id), JSON.stringify(blob)) }
  catch { throw new Error('Guest storage is full in this browser - delete large attachments or erase guest data, then try again') }
}
const loadBlob = (id) => {
  const ls = store()
  if (!ls || !id) return null
  try {
    const raw = ls.getItem(dataKeyFor(id))
    const blob = raw ? JSON.parse(raw) : null
    return blob && blob.user && blob.user.id === id ? blob : null
  } catch { return null }
}
const setSession = (guestId) => { try { store()?.setItem(GUEST_SESSION_KEY, JSON.stringify({ guestId, at: nowISO() })) } catch {} }

export function createGuestSession(name) {
  const guestId = newGuestId()
  saveBlob(guestId, emptyGuestWorkspace(makeGuestUser(guestId, name)))
  setSession(guestId)
  return { guestId, resumed: false, created: true }
}

export function resumeGuestSession(input, name) {
  const guestId = normalizeGuestId(input)
  if (guestId.length < 10) throw new Error('Enter the full guest ID (like GUEST-AB12CD)')
  const existing = loadBlob(guestId)
  if (existing) { setSession(guestId); return { guestId, resumed: true, created: false } }
  
  
  saveBlob(guestId, emptyGuestWorkspace(makeGuestUser(guestId, name)))
  setSession(guestId)
  return { guestId, resumed: false, created: true }
}

export function getGuestSession() {
  const ls = store()
  if (!ls) return null
  try {
    const raw = ls.getItem(GUEST_SESSION_KEY)
    if (!raw) return null
    const { guestId } = JSON.parse(raw)
    const blob = loadBlob(guestId)
    return blob ? { guestId, user: blob.user } : null
  } catch { return null }
}

export const clearGuestSession = () => { try { store()?.removeItem(GUEST_SESSION_KEY) } catch {} }

export function eraseGuestData() {
  const ls = store()
  const sess = getGuestSession()
  if (sess && ls) { try { ls.removeItem(dataKeyFor(sess.guestId)) } catch {} }
  clearGuestSession()
}

const publicUser = (u) => ({
  id: u.id, email: u.email || '', name: u.name, jobRole: u.jobRole, org: u.org, tz: u.tz, skills: u.skills,
  theme: u.theme, prefs: { ...(u.prefs || {}), backupConnections: [] },
  onboarded: !!u.onboarded, hasAvatar: !!u.avatarUrl, avatarUrl: u.avatarUrl || '',
  createdAt: u.createdAt, isGuest: true
})


export function guestStateForUi(blob) {
  const me = blob.user.id
  const pids = blob.members.filter(m => m.userId === me && m.status === 'active').map(m => m.projectId)
  const inScope = (rows) => rows.filter(r => pids.includes(r.projectId))
  return {
    projects: blob.projects.filter(p => pids.includes(p.id)).map(p => ({ id: p.id, name: p.name, description: p.description, prefix: p.prefix, ownerId: p.ownerId })),
    members: inScope(blob.members).map(m => ({ id: m.id, projectId: m.projectId, userId: m.userId, role: m.role, customRole: m.customRole, status: m.status })),
    users: { [me]: { id: me, name: blob.user.name || blob.user.email || me, email: blob.user.email || '', jobRole: blob.user.jobRole, org: blob.user.org, tz: blob.user.tz, skills: blob.user.skills, hasAvatar: !!blob.user.avatarUrl, avatarUrl: blob.user.avatarUrl || '' } },
    assets: inScope(blob.assets).map(a => ({ id: a.id, projectId: a.projectId, parentId: a.parentId, name: a.name, type: a.type, url: a.url, env: a.env, ownerId: a.ownerId, criticality: a.criticality, stack: a.stack, scope: a.scope, creds: a.creds || '' })),
    reports: inScope(blob.reports).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(r => {
      const pd = parseDetails(r.description)
      return {
        id: r.id, refId: r.refId, seq: r.seq, projectId: r.projectId, title: r.title, assetId: r.assetId,
        endpoint: r.endpoint, type: r.type, cwe: r.cwe, owasp: r.owasp, cve: r.cve, cvss: r.cvss,
        cvssVersion: r.cvssVersion, cvssVector: r.cvssVector, severity: r.severity, status: r.status,
        description: pd.clean, details: pd.details, impact: r.impact, steps: r.steps, poc: r.poc, remediation: r.remediation,
        refs: r.refs, tags: r.tags, reporterId: r.reporterId, assigneeId: r.assigneeId,
        discoveryDate: r.discoveryDate, dueDate: r.dueDate, fix: r.fix, reval: r.reval,
        closedAt: r.closedAt, createdAt: r.createdAt, history: r.history || [], comments: r.comments || [],
        files: (r.files || []).map(f => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, uploadedBy: f.uploadedBy, at: f.at }))
      }
    }),
    rules: Object.fromEntries(pids.map(pid => [pid, { ...defaultGuestRules(), ...(blob.rules[pid] || {}) }])),
    roles: Object.fromEntries(pids.map(pid => [pid, blob.roles[pid] || []])),
    invites: inScope(blob.invites).filter(i => i.status === 'pending').map(i => ({ id: i.id, projectId: i.projectId, email: i.email, role: i.role, token: i.token, expiresAt: i.expiresAt, status: i.status, invitedBy: i.invitedBy })),
    audit: blob.audit.slice().reverse().slice(0, 300).map(a => ({ id: a.id, at: a.at, who: a.who, action: a.action, item: a.item, projectId: a.projectId })),
    notifications: blob.notifications.filter(n => n.userId === me).slice().reverse().slice(0, 100).map(n => ({ id: n.id, userId: n.userId, text: n.text, reportId: n.reportId, kind: n.kind, read: n.read, at: n.at })),
    apiKeys: inScope(blob.apiKeys).map(k => ({ id: k.id, project_id: k.projectId, name: k.name, prefix: k.prefix, created_at: k.createdAt, last_used_at: k.lastUsedAt || null })),
    webhooks: inScope(blob.webhooks).map(w => ({ id: w.id, url: w.url, events: w.events, projectId: w.projectId, format: w.format || 'generic', hasSigningSecret: !!w.signingSecret })),
    watchedIds: (blob.watchers || []).filter(w => w.userId === me).map(w => w.reportId)
  }
}

export const guestFileBlob = (fileId) => {
  const sess = getGuestSession()
  const blob = sess ? loadBlob(sess.guestId) : null
  const report = blob?.reports.find(r => (r.files || []).some(f => f.id === fileId))
  const f = report?.files.find(x => x.id === fileId)
  if (!f) throw new Error(`Could not download ${fileId}`)
  const bin = atob(f.b64 || '')
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: f.mime || 'application/octet-stream' })
}

let kevCache = { at: 0, vulns: [] }
let guestHealthSamples = []
let guestHealthLast = 0
const guestProbe = async (url) => {
  const t0 = Date.now()
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 5000)
    const r = await fetch(url, { signal: ctl.signal })
    clearTimeout(timer)
    return { ok: r.status < 500, ms: Date.now() - t0, status: r.status }
  } catch {
    return { ok: false, ms: Date.now() - t0, status: 0 }
  }
}
async function guestHealth(probe) {
  if (probe && Date.now() - guestHealthLast > 5000) {
    const t0 = Date.now()
    let dbOk = false
    try {
      localStorage.setItem('mitigo-health-probe', '1')
      localStorage.removeItem('mitigo-health-probe')
      dbOk = true
    } catch { }
    const [osv, nvd] = await Promise.all([
      guestProbe('https://api.osv.dev/v1/vulns/CVE-2024-3094'),
      guestProbe('https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=1'),
    ])
    guestHealthSamples.push({ at: new Date().toISOString(), services: { database: { ok: dbOk, ms: Date.now() - t0, status: dbOk ? 200 : 0 }, osv, nvd } })
    if (guestHealthSamples.length > 120) guestHealthSamples.splice(0, guestHealthSamples.length - 120)
    guestHealthLast = Date.now()
  }
  const services = {}
  for (const name of ['database', 'osv', 'nvd']) {
    const series = guestHealthSamples.map(s => s.services[name]).filter(Boolean)
    const last = series[series.length - 1] || { ok: false, ms: 0, status: 0 }
    services[name] = {
      ok: last.ok, ms: last.ms,
      uptimePct: series.length ? Math.round((series.filter(s => s.ok).length / series.length) * 1000) / 10 : null,
      samples: series.slice(-30).map(s => ({ ok: s.ok, ms: s.ms, status: s.status || 0 })),
    }
  }
  return {
    status: Object.values(services).every(s => s.ok) ? 'operational' : 'degraded',
    at: guestHealthSamples.length ? guestHealthSamples[guestHealthSamples.length - 1].at : null,
    services, guest: true,
  }
}
async function guestConnector(method, path, params) {
  const { normCveId, isCveId, mapOsvVuln, mapNvdCve, findKev, parseEpss } = await loadConnectors()
  if (method === 'GET' && path.startsWith('/api/connectors/cve/')) {
    const id = normCveId(params.id)
    if (!isCveId(id)) throw new Error('Enter a CVE id like CVE-2024-3094')
    let vuln
    try {
      const r = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`)
      if (!r.ok) throw new Error(r.status === 404 ? 'No OSV record found for ' + id : `OSV answered HTTP ${r.status}`)
      vuln = mapOsvVuln(await r.json())
    } catch (e) { throw new Error(e.message.startsWith('No OSV') ? e.message : 'CVE lookup failed: ' + e.message) }
    if (!vuln) throw new Error('No OSV record found for ' + id)
    let kev = null
    try {
      if (!kevCache.vulns.length || Date.now() - kevCache.at > 6 * 3600e3) {
        const r = await fetch('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json')
        if (r.ok) { const cat = await r.json(); kevCache = { at: Date.now(), vulns: cat.vulnerabilities || [] } }
      }
      kev = findKev({ vulnerabilities: kevCache.vulns }, id)
    } catch {   }
    let epss = null
    try {
      const r = await fetch(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(id)}`)
      if (r.ok) epss = parseEpss(await r.json())
    } catch { }
    return { vuln, kev, epss }
  }
  if (method === 'GET' && path === '/api/connectors/latest') {
    const n = Math.min(30, Math.max(1, Number(params.get('n')) || 20))
    const start = new Date(Date.now() - 7 * 864e5).toISOString()
    const end = new Date().toISOString()
    const q = `?lastModStartDate=${encodeURIComponent(start)}&lastModEndDate=${encodeURIComponent(end)}&resultsPerPage=${n}`
    let data
    try {
      const r = await fetch('https://services.nvd.nist.gov/rest/json/cves/2.0' + q)
      if (!r.ok) throw new Error(`NVD answered HTTP ${r.status}`)
      data = await r.json()
    } catch (e) { throw new Error('NVD feed is unavailable right now (rate-limited - try again in a minute): ' + e.message) }
    const items = (data.vulnerabilities || []).map(v => mapNvdCve(v.cve)).filter(Boolean)
      .sort((a, b) => new Date(b.modified || b.published) - new Date(a.modified || a.published)).slice(0, n)
    return { items, total: data.totalResults ?? items.length, source: 'NVD', note: 'CVEs modified in the last 7 days (NVD, no API key).' }
  }
  return null
}

export async function guestRequest(method, url, body = {}) {
  const parsed = new URL(url, 'http://guest.local')
  const path = parsed.pathname.replace(/\/$/, '') || '/'
  if (path.startsWith('/api/connectors/')) {
    const out = await guestConnector(method, path, path.startsWith('/api/connectors/cve/') ? { id: decodeURIComponent(path.split('/').pop()) } : parsed.searchParams)
    if (out) return out
    throw new Error('Not found')
  }
  if (method === 'GET' && path === '/api/health') return guestHealth(parsed.searchParams.get('probe') === '1')
  if (method === 'POST' && path === '/api/auth/signout-everywhere') { clearGuestSession(); return { ok: true } }

  const sess = getGuestSession()
  const blob = sess ? loadBlob(sess.guestId) : null
  if (!blob) throw new Error('No guest session in this browser')
  const me = blob.user.id
  const fail = (msg) => { throw new Error(msg) }
  const audit = (pid, action, item) => {
    blob.audit.push({ id: uid('a'), at: nowISO(), who: me, action, item: String(item ?? ''), projectId: pid })
    if (blob.audit.length > 5000) blob.audit = blob.audit.slice(-5000)
  }
  const notify = (userId, text, reportId = null, kind = 'status') => {
    if (!userId) return
    blob.notifications.push({ id: uid('n'), userId, text, reportId, kind, read: false, at: nowISO() })
  }
  const memberOf = (pid, userId = me) => blob.members.find(m => m.projectId === pid && m.userId === userId && m.status === 'active')
  const assertAssetOwner = (pid, ownerId) => { const o = String(ownerId || ''); if (o && !memberOf(pid, o)) fail('Asset owner must be a member of this project'); return o }
  const permsOf = (pid, userId = me) => {
    const m = memberOf(pid, userId)
    if (!m) return []
    if (m.role === 'custom') return (blob.roles[pid] || []).find(r => r.name === m.customRole)?.perms || []
    return ROLE_PERMS[m.role] || []
  }
  const need = (perm, pid, msg) => { if (!permsOf(pid).includes(perm)) fail(msg) }
  const needAny = (list, pid, msg) => { if (!list.some(p => permsOf(pid).includes(p))) fail(msg) }
  const rulesOf = (pid) => ({ ...defaultGuestRules(), ...(blob.rules[pid] || {}) })
  const projectOf = (pid) => { const p = blob.projects.find(x => x.id === pid); if (!p) fail('Project not found'); return p }
  const managersOf = (pid) => blob.members.filter(m => m.projectId === pid && m.status === 'active' && permsOf(pid, m.userId).includes('manage_members')).map(m => m.userId)
  const roleExists = (pid, role) => !!ROLE_PERMS[role] || (blob.roles[pid] || []).some(r => r.name === role)
  const userName = (id) => blob.user.id === id ? blob.user.name : id
  const reportOf = (ref) => {
    const r = blob.reports.find(x => x.id === ref) || blob.reports.find(x => x.refId === ref)
    if (!r) fail('Report not found in your guest workspace')
    if (!permsOf(r.projectId).includes('view')) fail('Report not found in your guest workspace')
    return r
  }
  const needReport = (ref, perm) => {
    const r = reportOf(ref)
    if (!permsOf(r.projectId).includes(perm)) fail(`Your role cannot do this (needs ${perm})`)
    return r
  }
  const setStatus = (r, status) => {
    r.status = status
    r.closedAt = CLOSED_SET.includes(status) ? nowISO() : null
    r.history.push({ status, who: me, at: nowISO() })
    audit(r.projectId, 'Changed status to ' + status, r.refId)
    const rules = rulesOf(r.projectId)
    if (rules.notifyStatus) {
      if (r.assigneeId && r.assigneeId !== me) notify(r.assigneeId, `${userName(me)} moved ${r.refId} to ${status}`, r.id)
      if (r.reporterId && r.reporterId !== me && r.reporterId !== r.assigneeId) notify(r.reporterId, `${r.refId} is now ${status}`, r.id)
    }
  }
  const seg = (re) => { const m = path.match(re); return m ? m.slice(1).map(decodeURIComponent) : null }
  const b = body || {}

  
  if (method === 'GET' && path === '/api/me') { saveBlob(me, blob); return { user: publicUser(blob.user) } }
  if (method === 'PATCH' && path === '/api/me') {
    const u = blob.user
    if (b.name !== undefined) u.name = String(b.name).trim().slice(0, 80)
    if (b.jobRole !== undefined) u.jobRole = String(b.jobRole).slice(0, 40)
    if (b.org !== undefined) u.org = String(b.org).slice(0, 80)
    if (b.tz !== undefined) u.tz = String(b.tz).slice(0, 60)
    if (b.skills !== undefined) u.skills = String(b.skills).slice(0, 200)
    if (b.theme !== undefined) u.theme = String(b.theme).slice(0, 10)
    if (b.prefs !== undefined) { const p = { ...b.prefs }; delete p.backupConnections; delete p.connections; u.prefs = { ...p } }
    if (b.onboarded) u.onboarded = true
    if (b.avatar !== undefined) {
      const m = /^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/.exec(String(b.avatar))
      if (!m) fail('Avatar must be a PNG, JPG, GIF or WebP image')
      if (m[2].length * 0.75 > 300000) fail('Avatar must be under 300 KB')
      u.avatarUrl = String(b.avatar)
    }
    saveBlob(me, blob)
    return { ok: true, user: publicUser(u) }
  }
  if (method === 'GET' && path === '/api/state') return guestStateForUi(blob)

  
  if (method === 'POST' && path === '/api/projects') {
    const name = String(b.name || '').trim()
    if (!name) fail('Project name is required')
    const id = uid('p')
    blob.projects.push({ id, name: name.slice(0, 80), description: String(b.description || '').slice(0, 400), prefix: 'MTG', ownerId: me, createdAt: nowISO() })
    blob.members.push({ id: uid('m'), projectId: id, userId: me, role: 'Project Manager', customRole: '', status: 'active', invitedAt: nowISO() })
    blob.rules[id] = defaultGuestRules()
    blob.roles[id] = []
    audit(id, 'Created project', name)
    saveBlob(me, blob)
    return { ok: true, id }
  }
  {
    const p1 = seg(/^\/api\/projects\/([^/]+)$/)
    if (method === 'PATCH' && p1) {
      needAny(['manage_settings', 'manage_members'], p1[0], 'Your role cannot change project settings')
      const proj = projectOf(p1[0])
      if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 80); if (!n) fail('Project name cannot be empty'); proj.name = n }
      if (b.description !== undefined) proj.description = String(b.description).slice(0, 400)
      if (b.prefix !== undefined) {
        const prefix = String(b.prefix).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
        if (prefix.length < 2) fail('Reference prefix needs at least 2 letters or numbers')
        proj.prefix = prefix
      }
      audit(proj.id, 'Updated project settings', proj.name)
      saveBlob(me, blob)
      return { ok: true, project: { id: proj.id, name: proj.name, description: proj.description, prefix: proj.prefix, ownerId: proj.ownerId } }
    }
    const pTransfer = seg(/^\/api\/projects\/([^/]+)\/transfer$/)
    if (method === 'POST' && pTransfer) {
      const mine = memberOf(pTransfer[0])
      if (!mine || mine.role !== 'Owner') fail('Only the project Owner can transfer ownership')
      const targetId = String(b.userId || '')
      if (!targetId || targetId === me) fail('Pick a different member to transfer ownership to')
      const target = memberOf(pTransfer[0], targetId)
      if (!target) fail('That user is not an active member of this project')
      projectOf(pTransfer[0]).ownerId = targetId
      target.role = 'Owner'; target.customRole = ''
      mine.role = 'Project Manager'; mine.customRole = ''
      audit(pTransfer[0], 'Transferred ownership to ' + userName(targetId), 'Project')
      saveBlob(me, blob)
      return { ok: true }
    }
    const pInvite = seg(/^\/api\/projects\/([^/]+)\/invite$/)
    if (method === 'POST' && pInvite) {
      need('manage_members', pInvite[0], 'Your role cannot manage members')
      const email = String(b.email || '').toLowerCase().trim()
      if (!EMAIL_OK(email)) fail('Enter a valid email')
      const role = String(b.role || 'Developer')
      if (!roleExists(pInvite[0], role)) fail('Unknown role')
      if (role === 'Owner' && memberOf(pInvite[0], me)?.role !== 'Owner') fail('Only the project Owner can invite someone as Owner - invite as another role, then transfer ownership')
      const token = randFrom(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')
      blob.invites.push({ id: uid('iv'), projectId: pInvite[0], email, role, token, expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(), status: 'pending', invitedBy: me })
      audit(pInvite[0], `Invited ${email} as ${role}`, 'Members')
      saveBlob(me, blob)
      return { ok: true, token, link: `/invite/${token}` }
    }
    const pRoles = seg(/^\/api\/projects\/([^/]+)\/roles$/)
    if (method === 'POST' && pRoles) {
      need('manage_members', pRoles[0], 'Your role cannot manage members')
      const name = String(b.name || '').trim().slice(0, 40)
      const perms = (Array.isArray(b.perms) ? b.perms : []).filter(p => PERMS.includes(p))
      if (!name) fail('Role name is required')
      if (!perms.includes('view')) fail('Custom roles must include View')
      blob.roles[pRoles[0]] = blob.roles[pRoles[0]] || []
      if (blob.roles[pRoles[0]].some(r => r.name === name)) fail('A role with that name already exists')
      const role = { id: uid('cr'), name, perms }
      blob.roles[pRoles[0]].push(role)
      audit(pRoles[0], 'Created custom role', name)
      saveBlob(me, blob)
      return { ok: true, role }
    }
    const pRole1 = seg(/^\/api\/projects\/([^/]+)\/roles\/([^/]+)$/)
    if (method === 'PATCH' && pRole1) {
      need('manage_members', pRole1[0], 'Your role cannot manage members')
      const role = (blob.roles[pRole1[0]] || []).find(r => r.id === pRole1[1])
      if (!role) fail('Custom role not found')
      const oldName = role.name
      if (b.name !== undefined) role.name = String(b.name).trim().slice(0, 40) || role.name
      if (Array.isArray(b.perms)) {
        const perms = b.perms.filter(p => PERMS.includes(p))
        if (!perms.includes('view')) fail('Custom roles must include View')
        role.perms = perms
      }
      if (role.name !== oldName) blob.members.forEach(m => { if (m.projectId === pRole1[0] && m.role === 'custom' && m.customRole === oldName) m.customRole = role.name })
      audit(pRole1[0], 'Edited custom role', role.name)
      saveBlob(me, blob)
      return { ok: true, role }
    }
    if (method === 'DELETE' && pRole1) {
      need('manage_members', pRole1[0], 'Your role cannot manage members')
      const role = (blob.roles[pRole1[0]] || []).find(r => r.id === pRole1[1])
      if (!role) fail('Custom role not found')
      if (blob.members.some(m => m.projectId === pRole1[0] && m.role === 'custom' && m.customRole === role.name)) fail('Role is used by member(s) - reassign them first')
      blob.roles[pRole1[0]] = blob.roles[pRole1[0]].filter(r => r.id !== role.id)
      audit(pRole1[0], 'Deleted custom role', role.name)
      saveBlob(me, blob)
      return { ok: true }
    }
    const pAssets = seg(/^\/api\/projects\/([^/]+)\/assets$/)
    if (method === 'POST' && pAssets) {
      need('manage_assets', pAssets[0], 'Your role cannot manage assets')
      const name = String(b.name || '').trim()
      if (!name) fail('Asset name is required')
      const a = { id: uid('a'), projectId: pAssets[0], parentId: b.parentId || null, name: name.slice(0, 80), type: String(b.type || 'Other'), url: String(b.url || '').slice(0, 200), env: String(b.env || 'Production'), ownerId: assertAssetOwner(pAssets[0], b.ownerId), criticality: String(b.criticality || 'Medium'), stack: String(b.stack || ''), scope: String(b.scope || ''), creds: String(b.creds || '') }
      blob.assets.push(a)
      audit(pAssets[0], 'Created asset ' + name, 'Assets')
      saveBlob(me, blob)
      return { ok: true, id: a.id }
    }
    const pReports = seg(/^\/api\/projects\/([^/]+)\/reports$/)
    if (method === 'POST' && pReports) {
      const pid = pReports[0]
      const perms = permsOf(pid)
      if (!perms.includes('view')) fail('Not a member of this project')
      const rules = rulesOf(pid)
      if (rules.admin?.archived) fail('This project is archived - a manager can unarchive it in Project settings')
      const draft = !!b.draft
      if (draft && rules.allowDrafts === false) fail('Drafts are turned off in this project settings - submit the report directly')
      if (!perms.includes('create_report') && !draft) fail('Your role cannot create reports')
      const details = sanitizeDetails(b.details)
      const keys = { 'Title required': 'title', 'Impact required': 'impact', 'Steps required': 'steps', 'PoC required': 'poc', 'Remediation required': 'remediation', 'CVE required': 'cve', 'References required': 'refs', 'Endpoint required': 'endpoint', 'CVSS required': 'cvss' }
      const missing = (rules.required || []).filter(x => keys[x] && !String(b[keys[x]] || '').trim()).map(x => x.replace(' required', ''))
      if ((rules.required || []).includes('Affected versions required') && !details.affectedVersions.trim()) missing.push('Affected versions')
      if (!draft) for (const cf of rules.customFields || []) if (cf.required && !String(details.custom[cf.key] || '').trim()) missing.push(cf.label || cf.key)
      if (!draft && missing.length) fail('Required fields missing: ' + missing.join(', '))
      let severity = SEVS.includes(b.severity) ? b.severity : 'Medium'
      if (!draft && rules.severityFromCvss) {
        const sc = Number(b.cvss)
        if (Number.isFinite(sc) && sc >= 0 && sc <= 10) severity = (await loadCvss()).severityOf(sc)
      }
      if (!draft && rules.whoCanReport === 'Pentesters') {
        const m = memberOf(pid)
        const pentLike = ['Pentester', 'Security Lead', 'Project Manager', 'Owner'].includes(m?.role) || (m?.role === 'custom' && perms.includes('edit_report'))
        if (!pentLike) fail('Project rules: only pentesters can submit reports here (drafts are still allowed)')
      }
      let assignee = b.assigneeId || ''
      if (!assignee && rules.autoAssign === 'Asset owner' && b.assetId) {
        assignee = blob.assets.find(a => a.id === b.assetId && a.projectId === pid)?.ownerId || ''
      }
      if (!assignee && rules.autoAssign === 'Project Manager') assignee = managersOf(pid)[0] || ''
      if (!assignee && rules.admin?.defaultAssigneeId && memberOf(pid, rules.admin.defaultAssigneeId)) assignee = rules.admin.defaultAssigneeId
      if (assignee && !memberOf(pid, assignee)) assignee = ''
      const proj = projectOf(pid)
      const seq = blob.reports.filter(r => r.projectId === pid).reduce((mx, r) => Math.max(mx, r.seq || 0), 0) + 1
      const refId = proj.prefix + '-' + String(seq).padStart(4, '0')
      const s = (v) => String(v || '')
      const status = draft ? 'Draft' : 'Reported'
      const report = {
        id: uid('r'), refId, seq, projectId: pid, title: s(b.title).trim().slice(0, 140), assetId: s(b.assetId), endpoint: s(b.endpoint),
        type: s(b.type), cwe: s(b.cwe), owasp: s(b.owasp), cve: s(b.cve), cvss: s(b.cvss), cvssVersion: s(b.cvssVersion) || '3.1',
        cvssVector: s(b.cvssVector), severity, status,
        description: packDetails(s(b.description), details), impact: s(b.impact), steps: s(b.steps), poc: s(b.poc), remediation: s(b.remediation),
        refs: s(b.refs), tags: s(b.tags), reporterId: me, assigneeId: assignee,
        discoveryDate: b.discoveryDate || null, dueDate: b.dueDate || null,
        fix: null, reval: null, closedAt: null, createdAt: nowISO(),
        history: [{ status, who: me, at: nowISO() }], comments: [], files: []
      }
      blob.reports.push(report)
      audit(pid, draft ? 'Saved draft' : 'Created report', refId)
      if (!draft) {
        const title = String(b.title || '').slice(0, 60)
        if (assignee && assignee !== me) notify(assignee, `${refId} reported: ${title}`, report.id, 'assignment')
      }
      saveBlob(me, blob)
      return { ok: true, id: report.id, refId }
    }
    const pRules = seg(/^\/api\/projects\/([^/]+)\/rules$/)
    if (method === 'PATCH' && pRules) {
      need('edit_rules', pRules[0], 'Your role cannot edit rules')
      const cur = rulesOf(pRules[0])
      const num = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt }
      const next = { ...cur, sla: { ...cur.sla } }
      if (b.sla) for (const s of SEVS) if (b.sla[s] !== undefined) next.sla[s] = num(b.sla[s], 0, 3650, cur.sla[s] ?? 30)
      for (const k of ['scheme', 'whoCanReport', 'autoAssign', 'approveBy', 'revalWho']) if (b[k]) next[k] = String(b[k]).slice(0, 40)
      for (const k of ['retestMandatory', 'commitRequired', 'evidenceRequired', 'escalateOverdue', 'notifyStatus', 'slaWarn', 'allowApiKeys', 'allowWebhooks', 'businessDaysSla', 'requireAssigneeBeforeFix', 'preventSelfApprove', 'allowDrafts', 'notifyOnComment', 'severityFromCvss']) if (b[k] !== undefined) next[k] = !!b[k]
      if (Array.isArray(b.required)) next.required = b.required.filter(x => typeof x === 'string').slice(0, 20)
      if (b.revalCooldownDays !== undefined) next.revalCooldownDays = num(b.revalCooldownDays, 0, 365, 0)
      if (b.slaWarnDays !== undefined) next.slaWarnDays = num(b.slaWarnDays, 0, 90, 2)
      if (b.maxFileSizeMb !== undefined) next.maxFileSizeMb = num(b.maxFileSizeMb, 0, 25, 2)
      if (b.maxFilesPerReport !== undefined) next.maxFilesPerReport = Math.round(num(b.maxFilesPerReport, 0, 50, 10))
      if (b.retentionDays !== undefined) next.retentionDays = Math.round(num(b.retentionDays, 0, 3650, 0))
      if (b.staleFixedWarnDays !== undefined) next.staleFixedWarnDays = Math.round(num(b.staleFixedWarnDays, 0, 365, 0))
      if (Array.isArray(b.customFields)) next.customFields = b.customFields.slice(0, 30).map(f => ({
        key: String(f.key || '').slice(0, 30), label: String(f.label || f.key || '').slice(0, 60),
        type: ['text', 'textarea', 'number', 'select'].includes(f.type) ? f.type : 'text',
        options: String(f.options || '').slice(0, 500), required: !!f.required
      })).filter(f => f.key)
      if (Array.isArray(b.templates)) next.templates = b.templates.slice(0, 50).map(t => ({ name: String(t.name || '').slice(0, 60), fields: (t.fields && typeof t.fields === 'object') ? t.fields : {} })).filter(t => t.name)
      if (b.admin && typeof b.admin === 'object') next.admin = { ...cur.admin, archived: !!b.admin.archived, code: String(b.admin.code || '').slice(0, 40), timezone: String(b.admin.timezone || '').slice(0, 60), defaultAssigneeId: String(b.admin.defaultAssigneeId || '') }
      let accessChanged = false
      if (b.access !== undefined) {
        const wanted = normalizeAccess(b.access, cur.access)
        if (!sameAccess(wanted, cur.access)) {
          need('manage_settings', pRules[0], 'Only members who can change project settings may change who can see this project')
          next.access = wanted
          accessChanged = true
        }
      }
      blob.rules[pRules[0]] = next
      audit(pRules[0], 'Changed project rules', projectOf(pRules[0]).name)
      if (accessChanged) audit(pRules[0], `Changed project access to ${VISIBILITY_LABELS[next.access.visibility]}`, 'Access')
      saveBlob(me, blob)
      return { ok: true }
    }
    
    
    
    if (method === 'GET' && path === '/api/public/projects') {
      const projects = []
      for (const p of blob.projects) {
        const access = accessOf(rulesOf(p.id))
        if (!canViewNonMember(access, { signedIn: false })) continue
        const reps = blob.reports.filter(r => r.projectId === p.id)
        const counts = { total: reps.length, open: 0, closed: 0, bySeverity: {} }
        for (const r of reps) {
          if (CLOSED_SET.includes(r.status)) counts.closed++; else counts.open++
          counts.bySeverity[r.severity] = (counts.bySeverity[r.severity] || 0) + 1
        }
        projects.push({
          id: p.id, name: p.name, description: p.description, prefix: p.prefix,
          visibility: access.visibility, confidentiality: access.confidentiality, guestAccess: access.guestAccess,
          createdAt: p.createdAt, counts,
        })
      }
      return { projects }
    }
    const pPublic = seg(/^\/api\/public\/projects\/([^/]+)$/)
    if (method === 'GET' && pPublic) {
      const p = blob.projects.find(x => x.id === pPublic[0])
      if (!p) fail('Project not found')
      const access = accessOf(rulesOf(p.id))
      if (!canViewNonMember(access, { signedIn: false })) fail('Project not found')
      return {
        project: {
          id: p.id, name: p.name, description: p.description, prefix: p.prefix,
          visibility: access.visibility, confidentiality: access.confidentiality, guestAccess: access.guestAccess,
          ownerName: userName(p.ownerId), createdAt: p.createdAt,
        },
        reports: blob.reports.filter(r => r.projectId === p.id).map(r => publicReportSummary(r)),
        members: blob.members.filter(m => m.projectId === p.id && m.status === 'active').map(m => ({ name: userName(m.userId), role: m.role === 'custom' ? m.customRole : m.role })),
        assets: blob.assets.filter(a => a.projectId === p.id).map(a => ({ name: a.name, type: a.type, env: a.env, criticality: a.criticality })),
      }
    }
    const pKeys = seg(/^\/api\/projects\/([^/]+)\/keys$/)
    if (method === 'POST' && pKeys) {
      needAny(['manage_integrations', 'manage_members'], pKeys[0], 'Only managers can create API keys')
      if (rulesOf(pKeys[0]).allowApiKeys === false) fail('API keys are disabled in this project settings')
      const name = String(b.name || '').trim().slice(0, 60)
      if (!name) fail('Key name required')
      const token = 'mtg_' + randFrom(40, 'abcdef0123456789')
      const key = { id: uid('k'), projectId: pKeys[0], name, prefix: token.slice(0, 10), hash: 'local-only', createdBy: me, createdAt: nowISO() }
      blob.apiKeys.push(key)
      audit(pKeys[0], 'Created API key', name)
      saveBlob(me, blob)
      return { ok: true, id: key.id, token }
    }
    const pAudit = seg(/^\/api\/projects\/([^/]+)\/audit$/)
    if (method === 'GET' && pAudit) {
      needAny(['view_audit', 'export'], pAudit[0], 'Your role cannot view the audit log for this project')
      return { audit: blob.audit.filter(a => a.projectId === pAudit[0]).slice().reverse().map(a => ({ id: a.id, at: a.at, who: a.who, action: a.action, item: a.item, projectId: a.projectId })) }
    }
  }

  
  if (method === 'POST' && path === '/api/invites/accept') {
    const inv = blob.invites.find(i => i.token === String(b.token || '') && i.status === 'pending')
    if (!inv) fail('This invite is invalid or already used')
    if (new Date(inv.expiresAt) < new Date()) fail('This invite has expired')
    const myEmail = String(blob.user.email || '').toLowerCase()
    if (myEmail && String(inv.email).toLowerCase() !== myEmail) fail('This invite was sent to a different email address - sign in with the invited email to accept it')
    if (!memberOf(inv.projectId, me)) blob.members.push({ id: uid('m'), projectId: inv.projectId, userId: me, role: inv.role, customRole: '', status: 'active', invitedAt: nowISO() })
    inv.status = 'accepted'
    audit(inv.projectId, 'Accepted invite', 'Members')
    saveBlob(me, blob)
    return { ok: true, projectId: inv.projectId }
  }
  {
    const invDecline = seg(/^\/api\/invites\/([^/]+)\/decline$/)
    if (method === 'POST' && invDecline) {
      const inv = blob.invites.find(i => i.id === invDecline[0])
      if (!inv) fail('Invite not found')
      inv.status = 'declined'
      saveBlob(me, blob)
      return { ok: true }
    }
    const invDel = seg(/^\/api\/invites\/([^/]+)$/)
    if (method === 'DELETE' && invDel) {
      const inv = blob.invites.find(i => i.id === invDel[0])
      if (!inv) fail('Invite not found')
      need('manage_members', inv.projectId, 'Your role cannot manage members')
      inv.status = 'revoked'
      audit(inv.projectId, 'Revoked invite for ' + inv.email, 'Members')
      saveBlob(me, blob)
      return { ok: true }
    }
    const mem1 = seg(/^\/api\/members\/([^/]+)$/)
    const memberRow = () => blob.members.find(m => m.id === mem1?.[0])
    if (mem1 && (method === 'PATCH' || method === 'DELETE')) {
      const m = memberRow()
      if (!m) fail('Member not found')
      need('manage_members', m.projectId, 'Your role cannot manage members')
      const caller = memberOf(m.projectId, me)
      if (m.role === 'Owner' && caller?.role !== 'Owner') fail('Only the project Owner can change an Owner member - use Transfer ownership instead')
      const otherOwner = () => blob.members.some(x => x.projectId === m.projectId && x.role === 'Owner' && x.status === 'active' && x.id !== m.id)
      if (method === 'DELETE') {
        if (m.role === 'Owner' && m.status === 'active' && !otherOwner()) fail('This is the last active Owner - transfer ownership first')
        blob.members = blob.members.filter(x => x.id !== m.id)
        audit(m.projectId, 'Removed member', userName(m.userId))
        saveBlob(me, blob)
        return { ok: true }
      }
      if (b.status !== undefined) {
        if (!['active', 'suspended'].includes(b.status)) fail('Status must be active or suspended')
        if (b.status === 'suspended' && m.userId === me) fail('You cannot suspend yourself - ask another manager')
        if (b.status === 'suspended' && m.role === 'Owner' && !otherOwner()) fail('This is the last active Owner - transfer ownership first')
        m.status = b.status
        audit(m.projectId, b.status === 'suspended' ? 'Suspended member' : 'Reactivated member', userName(m.userId))
      }
      if (b.role !== undefined) {
        const role = String(b.role)
        if (role !== 'custom' && !roleExists(m.projectId, role)) fail('Unknown role')
        if (role === 'Owner' && caller?.role !== 'Owner') fail('Only the project Owner can grant the Owner role - use Transfer ownership instead')
        m.role = role
        if (b.customRole !== undefined) m.customRole = String(b.customRole || '')
        if (role !== 'custom') m.customRole = ''
        audit(m.projectId, 'Changed member role to ' + role, userName(m.userId))
      }
      saveBlob(me, blob)
      return { ok: true }
    }
    const asset1 = seg(/^\/api\/assets\/([^/]+)$/)
    if (asset1 && (method === 'PATCH' || method === 'DELETE')) {
      const a = blob.assets.find(x => x.id === asset1[0])
      if (!a) fail('Asset not found')
      need('manage_assets', a.projectId, 'Your role cannot manage assets')
      if (method === 'DELETE') {
        const gone = new Set([a.id])
        let grew = true
        while (grew) { grew = false; for (const x of blob.assets) if (x.parentId && gone.has(x.parentId) && !gone.has(x.id)) { gone.add(x.id); grew = true } }
        blob.assets = blob.assets.filter(x => !gone.has(x.id))
        audit(a.projectId, 'Deleted asset', a.name)
      } else {
        a.name = String(b.name || a.name).trim().slice(0, 80)
        a.type = String(b.type || a.type); a.url = String(b.url ?? a.url).slice(0, 200)
        a.env = String(b.env || a.env); a.ownerId = b.ownerId !== undefined ? assertAssetOwner(a.projectId, b.ownerId) : a.ownerId
        a.criticality = String(b.criticality || a.criticality); a.stack = String(b.stack ?? a.stack); a.scope = String(b.scope ?? a.scope)
        if (b.creds !== undefined) a.creds = String(b.creds)
        audit(a.projectId, 'Updated asset', a.name)
      }
      saveBlob(me, blob)
      return { ok: true }
    }
  }

  
  {
    const rep = seg(/^\/api\/reports\/([^/]+)$/)
    if (method === 'PATCH' && rep) {
      const r = needReport(rep[0], 'edit_report')
      const columns = { title: 140, assetId: 4000, endpoint: 4000, type: 4000, cwe: 4000, owasp: 4000, cve: 4000, cvss: 4000, cvssVersion: 4000, cvssVector: 4000, description: 4000, impact: 4000, steps: 4000, poc: 4000, remediation: 4000, refs: 4000, tags: 4000, discoveryDate: 4000, dueDate: 4000 }
      for (const [key, max] of Object.entries(columns)) if (b[key] !== undefined) r[key] = b[key] == null ? '' : String(b[key]).slice(0, max)
      if (b.details !== undefined) r.description = packDetails(parseDetails(r.description).clean, b.details)
      if (SEVS.includes(b.severity)) r.severity = b.severity
      audit(r.projectId, 'Updated report', r.refId)
      saveBlob(me, blob)
      return { ok: true }
    }
    if (method === 'DELETE' && rep) {
      const r = needReport(rep[0], 'delete_report')
      blob.reports = blob.reports.filter(x => x.id !== r.id)
      audit(r.projectId, 'Deleted report', r.refId)
      saveBlob(me, blob)
      return { ok: true }
    }
    const reactM = seg(/^\/api\/reports\/([^/]+)\/comments\/([^/]+)\/react$/)
    if (method === 'POST' && reactM) {
      const r = needReport(reactM[0], 'comment')
      const c = (r.comments || []).find(x => x.id === reactM[1])
      if (!c) fail('Comment not found')
      c.reactions = toggleReaction(c.reactions, me, String(b.emoji || ''))
      saveBlob(me, blob)
      return { ok: true, reactions: c.reactions }
    }
    const repSub = seg(/^\/api\/reports\/([^/]+)\/(comments|files|fix|closure|revalidation|reval-result|approve|reject|side|assign|severity|watch)$/)
    if (repSub) {
      const [ref, action] = repSub
      if (method === 'POST' && action === 'comments') {
        const r = needReport(ref, 'comment')
        const text = String(b.text || '').trim()
        if (!text) fail('Message is empty')
        r.comments.push({ id: uid('c'), who: me, text: text.slice(0, 2000), at: nowISO(), reactions: [] })
        audit(r.projectId, 'Commented on', r.refId)
        if (rulesOf(r.projectId).notifyOnComment !== false) {
          if (r.assigneeId && r.assigneeId !== me) notify(r.assigneeId, `${blob.user.name} commented on ${r.refId}`, r.id, 'comment')
          else if (r.reporterId && r.reporterId !== me) notify(r.reporterId, `${blob.user.name} commented on ${r.refId}`, r.id, 'comment')
        }
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'files') {
        const r = needReport(ref, 'comment')
        const rules = rulesOf(r.projectId)
        const maxMb = Number(rules.maxFileSizeMb) > 0 ? Number(rules.maxFileSizeMb) : 2
        const maxFiles = Number(rules.maxFilesPerReport) > 0 ? Number(rules.maxFilesPerReport) : 10
        const clean = String(b.b64 || '').replace(/^data:[^,]*,/, '')
        const size = Math.floor(clean.length * 3 / 4)
        if (!size) fail('Empty file')
        if (size > maxMb * 1024 * 1024) fail(`Files must be under ${maxMb} MB (project setting)`)
        if ((r.files || []).length >= maxFiles) fail(`Max ${maxFiles} files per report (project setting)`)
        r.files.push({ id: uid('f'), name: String(b.name || 'file').slice(0, 120), mime: String(b.mime || 'application/octet-stream').slice(0, 100), b64: clean, size, uploadedBy: me, at: nowISO() })
        audit(r.projectId, 'Uploaded file ' + String(b.name || '').slice(0, 40), r.refId)
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'fix') {
        const r = needReport(ref, 'change_status')
        const rules = rulesOf(r.projectId)
        const commit = String(b.commit || '')
        if (rules.commitRequired && !commit.trim()) fail('Project rules require a commit or PR link')
        if (rules.requireAssigneeBeforeFix && !r.assigneeId) fail('Project rules: this finding has no assignee - assign someone before marking it fixed')
        r.fix = { commit, notes: String(b.notes || ''), at: nowISO(), by: me }
        setStatus(r, 'Fixed')
        if (r.reporterId !== me) notify(r.reporterId, `${blob.user.name} marked ${r.refId} fixed`, r.id)
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'closure') {
        const r = needReport(ref, 'change_status')
        const rules = rulesOf(r.projectId)
        if (rules.retestMandatory && r.status !== 'Fixed' && r.reval?.status !== 'passed') fail('Project rules require retest before closure')
        setStatus(r, 'Closure Requested')
        managersOf(r.projectId).filter(id => id !== me).forEach(id => notify(id, `${blob.user.name} requested closure of ${r.refId}`, r.id, 'closure'))
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'revalidation') {
        const r = needReport(ref, 'comment')
        const rules = rulesOf(r.projectId)
        const reason = String(b.reason || '')
        const note = String(b.note || '').trim()
        if (!['Fix is deployed', 'Cannot reproduce', 'Severity looks wrong', 'Closed issue needs another check'].includes(reason)) fail('Pick a valid reason')
        if (!note) fail('Add a note for the pentester')
        if (rules.revalWho === 'Developers only' && !['Developer', 'Project Manager', 'Owner'].includes(memberOf(r.projectId)?.role)) fail('Project rules: only developers can request revalidation here')
        if (r.reval?.at && rules.revalCooldownDays > 0 && Date.now() - new Date(r.reval.at).getTime() < rules.revalCooldownDays * 864e5) fail(`Project rules allow one revalidation request every ${rules.revalCooldownDays} days`)
        r.reval = { reason, note, build: String(b.build || ''), evidence: String(b.evidence || ''), at: nowISO(), by: me, status: 'waiting' }
        setStatus(r, 'Revalidation Requested')
        if (r.reporterId !== me) notify(r.reporterId, `${blob.user.name} requested revalidation of ${r.refId} (${reason})`, r.id, 'reval')
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'reval-result') {
        const r = needReport(ref, 'change_status')
        const passed = !!b.passed
        const rules = rulesOf(r.projectId)
        if (passed && rules.evidenceRequired && !String(b.evidence || '').trim() && !r.reval?.evidence) fail('Project rules require retest evidence')
        r.reval = { ...(r.reval || {}), status: passed ? 'passed' : 'failed', resultNote: String(b.evidence || ''), resultBy: me }
        setStatus(r, passed ? 'Fixed' : 'Reopened')
        if (r.reval.by && r.reval.by !== me) notify(r.reval.by, `Revalidation ${r.reval.status} for ${r.refId}`, r.id, passed ? 'status' : 'sla')
        audit(r.projectId, `Revalidation ${r.reval.status}`, r.refId)
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'approve') {
        const r = needReport(ref, 'approve_closure')
        if (r.status !== 'Closure Requested') fail('This finding is not awaiting closure')
        if (rulesOf(r.projectId).preventSelfApprove && [r.assigneeId, r.reporterId].includes(me)) fail('Project rules: the assignee or reporter cannot approve closure of their own finding - another approver must do it')
        setStatus(r, 'Closed')
        if (r.assigneeId !== me) notify(r.assigneeId, `Closure approved for ${r.refId}`, r.id, 'closure')
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'reject') {
        const r = needReport(ref, 'approve_closure')
        const reason = String(b.reason || '').trim()
        if (!reason) fail('Give a reason for rejection')
        setStatus(r, 'In Progress')
        audit(r.projectId, 'Rejected closure: ' + reason.slice(0, 80), r.refId)
        if (r.assigneeId !== me) notify(r.assigneeId, `Closure rejected for ${r.refId}: ${reason.slice(0, 80)}`, r.id, 'closure')
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'side') {
        const r = needReport(ref, 'approve_closure')
        const action2 = String(b.action || '')
        if (!SIDE.includes(action2)) fail('Unknown action')
        setStatus(r, action2)
        if (String(b.reason || '').trim()) audit(r.projectId, `${action2}: ${String(b.reason).slice(0, 80)}`, r.refId)
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'assign') {
        const r = needReport(ref, 'assign')
        const userId = String(b.userId || '')
        if (userId && !memberOf(r.projectId, userId)) fail('That user is not a member of this project')
        r.assigneeId = userId
        r.history.push({ status: 'Assigned', who: me, at: nowISO() })
        audit(r.projectId, 'Assigned to ' + (userId ? userName(userId) : 'nobody'), r.refId)
        if (userId && userId !== me) notify(userId, `You were assigned ${r.refId}`, r.id, 'assignment')
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'severity') {
        const r = needReport(ref, 'edit_report')
        const sev = String(b.severity || '')
        if (!SEVS.includes(sev)) fail('Unknown severity')
        r.severity = sev
        audit(r.projectId, 'Changed severity to ' + sev, r.refId)
        saveBlob(me, blob)
        return { ok: true }
      }
      if (method === 'POST' && action === 'watch') {
        const r = needReport(ref, 'view')
        blob.watchers = blob.watchers || []
        const on = b.watch !== false
        blob.watchers = blob.watchers.filter(w => !(w.reportId === r.id && w.userId === me))
        if (on) blob.watchers.push({ reportId: r.id, userId: me })
        saveBlob(me, blob)
        return { ok: true, watching: on }
      }
    }
    const file1 = seg(/^\/api\/files\/([^/]+)$/)
    if (method === 'DELETE' && file1) {
      const report = blob.reports.find(r => (r.files || []).some(f => f.id === file1[0]))
      if (!report) fail('File not found')
      const f = report.files.find(x => x.id === file1[0])
      const perms = permsOf(report.projectId)
      if (!perms.includes('view') || (!perms.includes('manage_assets') && f.uploadedBy !== me)) fail('Only the uploader or a manager can delete files')
      report.files = report.files.filter(x => x.id !== f.id)
      saveBlob(me, blob)
      return { ok: true }
    }
  }

  
  if (method === 'GET' && path === '/api/audit') {
    const limit = Math.min(10000, Math.max(1, Number(parsed.searchParams.get('limit')) || 2000))
    const offset = Math.max(0, Number(parsed.searchParams.get('offset')) || 0)
    const pid = parsed.searchParams.get('projectId') || ''
    const rows = blob.audit.filter(a => !pid || a.projectId === pid).slice().reverse().slice(offset, offset + limit)
    return { audit: rows.map(a => ({ id: a.id, at: a.at, who: a.who, action: a.action, item: a.item, projectId: a.projectId })) }
  }
  if (method === 'POST' && path === '/api/notifications/read-all') {
    blob.notifications.forEach(n => { if (n.userId === me) n.read = true })
    saveBlob(me, blob)
    return { ok: true }
  }
  {
    const nRead = seg(/^\/api\/notifications\/([^/]+)\/read$/)
    if (method === 'POST' && nRead) {
      const n = blob.notifications.find(x => x.id === nRead[0] && x.userId === me)
      if (n) n.read = true
      saveBlob(me, blob)
      return { ok: true }
    }
    const keyDel = seg(/^\/api\/keys\/([^/]+)$/)
    if (method === 'DELETE' && keyDel) {
      const k = blob.apiKeys.find(x => x.id === keyDel[0])
      if (!k || !['manage_integrations', 'manage_members'].some(p => permsOf(k.projectId).includes(p))) fail('Not allowed')
      blob.apiKeys = blob.apiKeys.filter(x => x.id !== k.id)
      saveBlob(me, blob)
      return { ok: true }
    }
    if (method === 'POST' && path === '/api/webhooks') {
      const url = String(b.url || '')
      if (!/^https:\/\/.+/.test(url)) fail('Enter a valid https URL')
      const pid = String(b.projectId || '')
      needAny(['manage_integrations', 'manage_members'], pid, 'Only managers can add webhooks')
      if (rulesOf(pid).allowWebhooks === false) fail('Webhooks are disabled in this project settings')
      const events = (Array.isArray(b.events) ? b.events.filter(e => WEBHOOK_EVENTS.includes(e)) : [])
      const hook = { id: uid('w'), url, events: (events.length ? events : ['status change', 'closure']).join(', '), projectId: pid, createdBy: me, format: normalizeWebhookFormat(b.format), signingSecret: String(b.signingSecret || '').slice(0, 200) }
      blob.webhooks.push(hook)
      audit(pid, 'Added webhook', url.slice(0, 60))
      saveBlob(me, blob)
      return { ok: true, id: hook.id }
    }
    const hook1 = seg(/^\/api\/webhooks\/([^/]+)$/)
    if (method === 'DELETE' && hook1) {
      const h = blob.webhooks.find(x => x.id === hook1[0])
      if (!h) fail('Webhook not found')
      if (h.createdBy !== me && !['manage_integrations', 'manage_members'].some(p => permsOf(h.projectId).includes(p))) fail('Not allowed')
      blob.webhooks = blob.webhooks.filter(x => x.id !== h.id)
      saveBlob(me, blob)
      return { ok: true }
    }
    const hookTest = seg(/^\/api\/webhooks\/([^/]+)\/test$/)
    if (method === 'POST' && hookTest) {
      const h = blob.webhooks.find(x => x.id === hookTest[0])
      if (!h) fail('Webhook not found')
      return { ok: false, latencyMs: 0, message: 'Webhook test needs a real account - guest webhooks are saved in this browser only and are not delivered.' }
    }
  }
  if (path === '/api/me/connections' || path.startsWith('/api/me/connections/')) {
    if (method === 'GET') return { connections: [] }
    fail('Backup destinations need a real Mitigo account - guest data stays in this browser only')
  }

  throw new Error('Not found')
}
