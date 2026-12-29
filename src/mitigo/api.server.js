// Mitigo API — auth, permissions and workflow rules, all enforced here.
// Tables are closed to the browser (RLS, no grants); only this server reads and writes them.
import crypto from 'node:crypto'
import { supabaseAdmin } from '@/integrations/supabase/client.server'

class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
const fail = (status, message) => { throw new HttpError(status, message) }

// ---------- encryption for credential notes at rest ----------
const encKey = () => {
  const k = process.env['MITIGO_ENCRYPTION_KEY']
  if (!k) throw new Error('MITIGO_ENCRYPTION_KEY is not set')
  return crypto.createHash('sha256').update(k).digest()
}
const encrypt = (txt) => {
  if (!txt) return ''
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv)
  const enc = Buffer.concat([c.update(txt, 'utf8'), c.final()])
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.')
}
const decrypt = (blob) => {
  if (!blob) return ''
  try {
    const [iv, tag, enc] = blob.split('.').map(s => Buffer.from(s, 'base64'))
    const d = crypto.createDecipheriv('aes-256-gcm', encKey(), iv)
    d.setAuthTag(tag)
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8')
  } catch { return '' }
}

// ---------- db helpers ----------
const T = (t) => supabaseAdmin.from(t)
const q = async (query) => { const { data, error } = await query; if (error) throw error; return data }
const one = (query) => q(query.limit(1).maybeSingle())
// Reads every matching row (responses are capped at 1000 rows each).
const all = async (make) => {
  const out = []
  for (;;) {
    const rows = await q(make().range(out.length, out.length + 999))
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

// ---------- helpers ----------
const uid = (p) => p + '_' + crypto.randomBytes(8).toString('hex')
const now = () => new Date().toISOString()
const EMAIL_OK = (e) => /^\S+@\S+\.\S+$/.test(e || '')
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')

const ROLE_PERMS = {
  'Owner': ['view', 'create_report', 'edit_report', 'assign', 'comment', 'change_status', 'approve_closure', 'manage_assets', 'manage_members', 'edit_rules', 'export'],
  'Project Manager': ['view', 'create_report', 'edit_report', 'assign', 'comment', 'change_status', 'approve_closure', 'manage_assets', 'manage_members', 'edit_rules', 'export'],
  'Pentester': ['view', 'create_report', 'edit_report', 'assign', 'comment', 'change_status', 'export'],
  'Developer': ['view', 'comment', 'change_status'],
  'Viewer': ['view']
}
const SIDE = ['Reopened', 'Risk Accepted', 'Duplicate', 'False Positive']
const SEVS = ['Critical', 'High', 'Medium', 'Low', 'Info']
const CLOSED_SET = ['Closed', 'Risk Accepted', 'Duplicate', 'False Positive']
const defaultRules = () => ({
  sla: { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 0 },
  scheme: 'CVSS 4.0',
  required: ['Title required', 'Impact required', 'Steps required', 'PoC required', 'Remediation required'],
  whoCanReport: 'Pentesters', autoAssign: 'Asset owner',
  retestMandatory: true, commitRequired: true, evidenceRequired: true,
  escalateOverdue: true, notifyStatus: true,
  approveBy: 'Project Manager', revalWho: 'Any member', revalCooldownDays: 2
})

const audit = (projectId, who, action, item) =>
  q(T('audit').insert({ id: uid('a'), project_id: projectId, who, action, item: item || '' }))
const notifyMany = async (list) => {
  const rows = list.filter(n => n.userId).map(n => ({ id: uid('n'), user_id: n.userId, text: n.text, report_id: n.reportId || null, kind: n.kind || 'info' }))
  if (rows.length) await q(T('notifications').insert(rows))
}
const notify = (userId, text, reportId, kind) => notifyMany([{ userId, text, reportId, kind }])
const userName = async (id) => (id && (await one(T('profiles').select('name,email').eq('id', id))))?.name || 'Unknown'
const projectMembers = (pid) => q(T('members').select('*').eq('project_id', pid).eq('status', 'active'))
const managersOf = async (pid) => (await projectMembers(pid)).filter(m => ['Project Manager', 'Owner'].includes(m.role)).map(m => m.user_id)
const memberOf = (pid, userId) => one(T('members').select('*').eq('project_id', pid).eq('user_id', userId).eq('status', 'active'))
const permsOf = async (pid, userId) => {
  const m = await memberOf(pid, userId)
  if (!m) return []
  if (m.role === 'custom') {
    const cr = await one(T('custom_roles').select('perms').eq('project_id', pid).eq('name', m.custom_role))
    return cr ? cr.perms : []
  }
  return ROLE_PERMS[m.role] || []
}
const can = async (perm, pid, userId) => (await permsOf(pid, userId)).includes(perm)
const need = async (perm, pid, userId, message) => { if (!(await can(perm, pid, userId))) fail(403, message) }
const rulesFor = async (pid) => ({ ...defaultRules(), ...((await one(T('rules').select('data').eq('project_id', pid)))?.data || {}) })
const roleExists = async (pid, role) => !!ROLE_PERMS[role] || !!(await one(T('custom_roles').select('id').eq('project_id', pid).eq('name', role)))

// ---------- users ----------
function publicUser(u) {
  return {
    id: u.id, email: u.email, name: u.name, jobRole: u.job_role, org: u.org, tz: u.tz, skills: u.skills,
    theme: u.theme, prefs: u.prefs, onboarded: u.onboarded, hasAvatar: !!u.avatar_url, avatarUrl: u.avatar_url,
    createdAt: u.created_at
  }
}
// Creates the profile once, on first sign-in, from the identity provider's details.
async function ensureProfile(authUser) {
  const existing = await one(T('profiles').select('*').eq('id', authUser.id))
  if (existing) return existing
  const meta = authUser.user_metadata || {}
  await q(T('profiles').upsert({
    id: authUser.id,
    email: String(authUser.email || '').toLowerCase(),
    name: String(meta.full_name || meta.name || '').slice(0, 80),
    avatar_url: String(meta.avatar_url || meta.picture || '')
  }, { onConflict: 'id', ignoreDuplicates: true }))
  return one(T('profiles').select('*').eq('id', authUser.id))
}

// ---------- tiny router ----------
const routes = []
const on = (method, pattern, handler) =>
  routes.push({ method, handler, regex: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') })

on('POST', '/api/auth/signout-everywhere', async ({ token }) => {
  const { error } = await supabaseAdmin.auth.admin.signOut(token, 'global')
  if (error) fail(500, 'Could not sign out everywhere — try again')
  return { ok: true }
})
on('GET', '/api/me', async ({ profile }) => ({ user: publicUser(profile) }))
on('PATCH', '/api/me', async ({ user, body: b }) => {
  const fields = {}
  if (b.name !== undefined) fields.name = String(b.name).trim().slice(0, 80)
  if (b.jobRole !== undefined) fields.job_role = String(b.jobRole).slice(0, 40)
  if (b.org !== undefined) fields.org = String(b.org).slice(0, 80)
  if (b.tz !== undefined) fields.tz = String(b.tz).slice(0, 60)
  if (b.skills !== undefined) fields.skills = String(b.skills).slice(0, 200)
  if (b.theme !== undefined) fields.theme = String(b.theme).slice(0, 10)
  if (b.prefs !== undefined) fields.prefs = b.prefs
  if (b.onboarded) fields.onboarded = true
  if (b.avatar) {
    const m = /^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/.exec(b.avatar)
    if (!m) fail(400, 'Avatar must be a PNG, JPG, GIF or WebP image')
    if (Buffer.from(m[2], 'base64').length > 300000) fail(400, 'Avatar must be under 300 KB')
    fields.avatar_url = b.avatar
  }
  const row = await q(T('profiles').update(fields).eq('id', user.id).select().single())
  if (b.theme === undefined) await audit(null, user.id, 'Updated profile', 'Profile')
  return { ok: true, user: publicUser(row) }
})

// ---------- projects / members / roles ----------
on('POST', '/api/projects', async ({ user, body }) => {
  const name = String(body.name || '').trim()
  if (!name) fail(400, 'Project name is required')
  const id = uid('p')
  await q(T('projects').insert({ id, name: name.slice(0, 80), description: String(body.description || '').slice(0, 400), owner_id: user.id }))
  await q(T('members').insert({ id: uid('m'), project_id: id, user_id: user.id, role: 'Project Manager' }))
  await q(T('rules').insert({ project_id: id, data: defaultRules() }))
  await audit(id, user.id, 'Created project', name)
  return { ok: true, id }
})

on('POST', '/api/projects/:pid/invite', async ({ user, params: { pid }, body }) => {
  await need('manage_members', pid, user.id, 'Your role cannot manage members')
  const email = String(body.email || '').toLowerCase().trim()
  const role = String(body.role || 'Developer')
  if (!EMAIL_OK(email)) fail(400, 'Enter a valid email')
  if (!(await roleExists(pid, role))) fail(400, 'Unknown role')
  const token = crypto.randomBytes(12).toString('base64url')
  await q(T('invites').insert({ id: uid('iv'), project_id: pid, email, role, token, expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), invited_by: user.id }))
  await audit(pid, user.id, `Invited ${email} as ${role}`, 'Members')
  return { ok: true, token, link: `/invite/${token}` }
})

on('POST', '/api/invites/accept', async ({ user, profile, body }) => {
  const inv = await one(T('invites').select('*').eq('token', String(body.token || '')).eq('status', 'pending'))
  if (!inv) fail(400, 'This invite is invalid or already used')
  if (new Date(inv.expires_at) < new Date()) fail(400, 'This invite has expired')
  if (!(await memberOf(inv.project_id, user.id)))
    await q(T('members').upsert({ id: uid('m'), project_id: inv.project_id, user_id: user.id, role: inv.role, status: 'active' }, { onConflict: 'project_id,user_id' }))
  await q(T('invites').update({ status: 'accepted' }).eq('id', inv.id))
  const proj = await one(T('projects').select('name').eq('id', inv.project_id))
  await notifyMany((await managersOf(inv.project_id)).map(userId => ({ userId, text: `${profile.name} accepted your invite to ${proj?.name}`, kind: 'invite' })))
  await audit(inv.project_id, user.id, 'Accepted invite', 'Members')
  return { ok: true, projectId: inv.project_id }
})
on('POST', '/api/invites/:id/decline', async ({ user, params }) => {
  const inv = await one(T('invites').select('*').eq('id', params.id))
  if (!inv) fail(404, 'Invite not found')
  if (inv.email !== user.email && !(await can('manage_members', inv.project_id, user.id))) fail(403, 'This invite is not yours')
  await q(T('invites').update({ status: 'declined' }).eq('id', inv.id))
  return { ok: true }
})

const memberForManager = async (id, userId) => {
  const m = await one(T('members').select('*').eq('id', id))
  if (!m) fail(404, 'Member not found')
  await need('manage_members', m.project_id, userId, 'Your role cannot manage members')
  return m
}
on('PATCH', '/api/members/:id', async ({ user, params, body }) => {
  const m = await memberForManager(params.id, user.id)
  const role = String(body.role || m.role)
  await q(T('members').update({ role, custom_role: String(body.customRole || '') }).eq('id', m.id))
  await audit(m.project_id, user.id, 'Changed role to ' + role, await userName(m.user_id))
  return { ok: true }
})
on('DELETE', '/api/members/:id', async ({ user, params }) => {
  const m = await memberForManager(params.id, user.id)
  await q(T('members').delete().eq('id', m.id))
  await audit(m.project_id, user.id, 'Removed member', await userName(m.user_id))
  return { ok: true }
})
on('POST', '/api/projects/:pid/roles', async ({ user, params: { pid }, body }) => {
  await need('manage_members', pid, user.id, 'Your role cannot manage roles')
  const name = String(body.name || '').trim().slice(0, 40)
  const perms = Array.isArray(body.perms) ? body.perms.filter(p => ROLE_PERMS['Owner'].includes(p)) : []
  if (!name) fail(400, 'Role name required')
  if (!perms.includes('view')) fail(400, 'Custom roles must include View')
  await q(T('custom_roles').insert({ id: uid('cr'), project_id: pid, name, perms }))
  await audit(pid, user.id, 'Created custom role ' + name, 'Roles')
  return { ok: true }
})

on('GET', '/api/projects/:pid/audit', async ({ user, params: { pid } }) => {
  await need('view', pid, user.id, 'Not a member of this project')
  const rows = await all(() => T('audit').select('*').eq('project_id', pid).order('created_at', { ascending: false }).order('id'))
  return { audit: rows.map(a => ({ at: a.created_at, who: a.who, action: a.action, item: a.item })) }
})

// ---------- assets ----------
on('POST', '/api/projects/:pid/assets', async ({ user, params: { pid }, body: b }) => {
  await need('manage_assets', pid, user.id, 'Your role cannot manage assets')
  const name = String(b.name || '').trim().slice(0, 80)
  if (!name) fail(400, 'Asset name is required')
  const id = uid('a')
  await q(T('assets').insert({
    id, project_id: pid, parent_id: b.parentId || null, name, type: String(b.type || 'Other'),
    url: String(b.url || '').slice(0, 200), env: String(b.env || 'Production'), owner_id: b.ownerId || '',
    criticality: String(b.criticality || 'Medium'), stack: String(b.stack || ''), scope: String(b.scope || ''), creds: encrypt(String(b.creds || ''))
  }))
  await audit(pid, user.id, 'Created asset ' + name, 'Assets')
  return { ok: true, id }
})
const assetForManager = async (id, userId) => {
  const a = await one(T('assets').select('*').eq('id', id))
  if (!a) fail(404, 'Asset not found')
  await need('manage_assets', a.project_id, userId, 'Your role cannot manage assets')
  return a
}
on('PATCH', '/api/assets/:id', async ({ user, params, body: b }) => {
  const a = await assetForManager(params.id, user.id)
  await q(T('assets').update({
    name: String(b.name || a.name).trim().slice(0, 80), type: String(b.type || a.type), url: String(b.url ?? a.url).slice(0, 200),
    env: String(b.env || a.env), owner_id: b.ownerId !== undefined ? String(b.ownerId) : a.owner_id,
    criticality: String(b.criticality || a.criticality), stack: String(b.stack ?? a.stack), scope: String(b.scope ?? a.scope),
    creds: b.creds !== undefined ? encrypt(String(b.creds)) : a.creds
  }).eq('id', a.id))
  await audit(a.project_id, user.id, 'Updated asset', String(b.name || a.name))
  return { ok: true }
})
on('DELETE', '/api/assets/:id', async ({ user, params }) => {
  const a = await assetForManager(params.id, user.id)
  await q(T('assets').delete().eq('project_id', a.project_id).eq('parent_id', a.id))
  await q(T('assets').delete().eq('id', a.id))
  await audit(a.project_id, user.id, 'Deleted asset', a.name)
  return { ok: true }
})

// ---------- reports ----------
const history = (r, status, who) => q(T('report_history').insert({ id: uid('h'), project_id: r.project_id, report_id: r.id, status, who }))

on('POST', '/api/projects/:pid/reports', async ({ user, params: { pid }, body: b }) => {
  const perms = await permsOf(pid, user.id)
  if (!perms.includes('view')) fail(403, 'Not a member of this project')
  const rules = await rulesFor(pid)
  const draft = !!b.draft
  if (!perms.includes('create_report') && !draft) fail(403, 'Your role cannot create reports')
  const keys = { 'Title required': 'title', 'Impact required': 'impact', 'Steps required': 'steps', 'PoC required': 'poc', 'Remediation required': 'remediation' }
  const missing = rules.required.filter(x => keys[x] && !String(b[keys[x]] || '').trim()).map(x => x.replace(' required', ''))
  if (!draft && missing.length) fail(400, 'Required fields missing: ' + missing.join(', '))
  let assignee = b.assigneeId || ''
  if (!assignee && rules.autoAssign === 'Asset owner' && b.assetId) {
    const a = await one(T('assets').select('owner_id').eq('id', b.assetId).eq('project_id', pid))
    assignee = a?.owner_id || ''
  }
  if (assignee && !(await memberOf(pid, assignee))) assignee = ''
  const project = await one(T('projects').select('prefix').eq('id', pid))
  const id = uid('r')
  const status = draft ? 'Draft' : 'Reported'
  let refId
  for (let attempt = 0; ; attempt++) {
    const last = await one(T('reports').select('seq').eq('project_id', pid).order('seq', { ascending: false }))
    const seq = (last?.seq || 0) + 1
    refId = project.prefix + '-' + String(seq).padStart(4, '0')
    const s = (v) => String(v || '')
    const { error } = await T('reports').insert({
      id, project_id: pid, ref_id: refId, seq, title: s(b.title).trim().slice(0, 140), asset_id: s(b.assetId), endpoint: s(b.endpoint),
      type: s(b.type), cwe: s(b.cwe), owasp: s(b.owasp), cve: s(b.cve), cvss: s(b.cvss), cvss_version: s(b.cvssVersion) || '3.1',
      cvss_vector: s(b.cvssVector), severity: SEVS.includes(b.severity) ? b.severity : 'Medium', status,
      description: s(b.description), impact: s(b.impact), steps: s(b.steps), poc: s(b.poc), remediation: s(b.remediation),
      refs: s(b.refs), tags: s(b.tags), reporter_id: user.id, assignee_id: assignee,
      discovery_date: b.discoveryDate || null, due_date: b.dueDate || null
    })
    if (!error) break
    if (error.code !== '23505' || attempt > 2) throw error
  }
  await history({ id, project_id: pid }, status, user.id)
  await audit(pid, user.id, draft ? 'Saved draft' : 'Created report', refId)
  if (!draft) {
    const title = String(b.title || '').slice(0, 60)
    const list = (await projectMembers(pid)).filter(m => m.user_id !== user.id)
      .map(m => ({ userId: m.user_id, text: `New ${b.severity || 'Medium'} finding ${refId}: ${title}`, reportId: id, kind: 'status' }))
    if (assignee && assignee !== user.id) list.push({ userId: assignee, text: `${refId} reported: ${title}`, reportId: id, kind: 'assignment' })
    await notifyMany(list)
  }
  return { ok: true, id, refId }
})

// Ref ids are per project (MTG-0001 can exist in several), so pick the one this user can see.
async function loadReport(ref, userId, permNeeded = 'view') {
  let rows = await q(T('reports').select('*').eq('ref_id', ref))
  if (!rows.length) rows = await q(T('reports').select('*').eq('id', ref))
  if (!rows.length) fail(404, 'Report not found')
  for (const r of rows) {
    const perms = await permsOf(r.project_id, userId)
    if (!perms.includes('view')) continue
    if (!perms.includes(permNeeded)) fail(403, `Your role cannot do this (needs ${permNeeded})`)
    return r
  }
  fail(404, 'Report not found in your projects')
}

on('PATCH', '/api/reports/:ref', async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, 'edit_report')
  const columns = { title: 'title', assetId: 'asset_id', endpoint: 'endpoint', type: 'type', cwe: 'cwe', owasp: 'owasp', cve: 'cve', cvss: 'cvss', cvssVersion: 'cvss_version', cvssVector: 'cvss_vector', description: 'description', impact: 'impact', steps: 'steps', poc: 'poc', remediation: 'remediation', refs: 'refs', tags: 'tags', discoveryDate: 'discovery_date', dueDate: 'due_date' }
  const fields = {}
  for (const [key, col] of Object.entries(columns)) if (b[key] !== undefined) fields[col] = String(b[key]).slice(0, key === 'title' ? 140 : 4000)
  if (SEVS.includes(b.severity)) fields.severity = b.severity
  if (Object.keys(fields).length) await q(T('reports').update(fields).eq('id', r.id))
  await audit(r.project_id, user.id, 'Updated report', r.ref_id)
  return { ok: true }
})

on('POST', '/api/reports/:ref/comments', async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'comment')
  const text = String(body.text || '').trim()
  if (!text) fail(400, 'Message is empty')
  await q(T('comments').insert({ id: uid('c'), project_id: r.project_id, report_id: r.id, who: user.id, text: text.slice(0, 2000) }))
  await audit(r.project_id, user.id, 'Commented on', r.ref_id)
  const ids = (await projectMembers(r.project_id)).map(m => m.user_id).filter(id => id !== user.id)
  const names = ids.length ? await q(T('profiles').select('id,name').in('id', ids)) : []
  const mentioned = new Set([...text.matchAll(/@(\w+)/g)].map(m => m[1].toLowerCase()))
  await notifyMany(names.flatMap(u => {
    if (mentioned.has(u.name.toLowerCase().split(' ')[0])) return [{ userId: u.id, text: `${profile.name} mentioned you on ${r.ref_id}`, reportId: r.id, kind: 'mention' }]
    if ([r.assignee_id, r.reporter_id].includes(u.id)) return [{ userId: u.id, text: `${profile.name} commented on ${r.ref_id}`, reportId: r.id, kind: 'comment' }]
    return []
  }))
  return { ok: true }
})

async function setStatus(r, status, who) {
  await q(T('reports').update({ status, closed_at: CLOSED_SET.includes(status) ? now() : null }).eq('id', r.id))
  await history(r, status, who)
  await audit(r.project_id, who, 'Changed status to ' + status, r.ref_id)
  if ((await rulesFor(r.project_id)).notifyStatus) {
    const list = []
    if (r.assignee_id && r.assignee_id !== who) list.push({ userId: r.assignee_id, text: `${await userName(who)} moved ${r.ref_id} to ${status}`, reportId: r.id, kind: 'status' })
    if (r.reporter_id && r.reporter_id !== who && r.reporter_id !== r.assignee_id) list.push({ userId: r.reporter_id, text: `${r.ref_id} is now ${status}`, reportId: r.id, kind: 'status' })
    await notifyMany(list)
  }
}

on('POST', '/api/reports/:ref/fix', async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'change_status')
  const rules = await rulesFor(r.project_id)
  const commit = String(body.commit || '')
  if (rules.commitRequired && !commit.trim()) fail(400, 'Project rules require a commit or PR link')
  await q(T('reports').update({ fix: { commit, notes: String(body.notes || ''), at: now(), by: user.id } }).eq('id', r.id))
  await setStatus(r, 'Fixed', user.id)
  if (r.reporter_id !== user.id) await notify(r.reporter_id, `${profile.name} marked ${r.ref_id} fixed`, r.id, 'status')
  return { ok: true }
})

on('POST', '/api/reports/:ref/closure', async ({ user, profile, params }) => {
  const r = await loadReport(params.ref, user.id, 'change_status')
  const rules = await rulesFor(r.project_id)
  if (rules.retestMandatory && r.status !== 'Fixed' && r.reval?.status !== 'passed') fail(400, 'Project rules require retest before closure')
  await setStatus(r, 'Closure Requested', user.id)
  await notifyMany((await managersOf(r.project_id)).filter(id => id !== user.id)
    .map(userId => ({ userId, text: `${profile.name} requested closure of ${r.ref_id}`, reportId: r.id, kind: 'closure' })))
  return { ok: true }
})

on('POST', '/api/reports/:ref/revalidation', async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'comment')
  const rules = await rulesFor(r.project_id)
  const reason = String(body.reason || '')
  const note = String(body.note || '').trim()
  if (!['Fix is deployed', 'Cannot reproduce', 'Severity looks wrong', 'Closed issue needs another check'].includes(reason)) fail(400, 'Pick a valid reason')
  if (!note) fail(400, 'Add a note for the pentester')
  if (rules.revalWho === 'Developers only' && !['Developer', 'Project Manager', 'Owner'].includes((await memberOf(r.project_id, user.id))?.role))
    fail(403, 'Project rules: only developers can request revalidation here')
  if (r.reval?.at && rules.revalCooldownDays > 0 && Date.now() - new Date(r.reval.at).getTime() < rules.revalCooldownDays * 864e5)
    fail(400, `Project rules allow one revalidation request every ${rules.revalCooldownDays} days`)
  await q(T('reports').update({ reval: { reason, note, build: String(body.build || ''), evidence: String(body.evidence || ''), at: now(), by: user.id, status: 'waiting' } }).eq('id', r.id))
  await setStatus(r, 'Revalidation Requested', user.id)
  if (r.reporter_id !== user.id) await notify(r.reporter_id, `${profile.name} requested revalidation of ${r.ref_id} (${reason})`, r.id, 'reval')
  return { ok: true }
})

on('POST', '/api/reports/:ref/reval-result', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'change_status')
  const passed = !!body.passed
  const rules = await rulesFor(r.project_id)
  if (passed && rules.evidenceRequired && !String(body.evidence || '').trim() && !r.reval?.evidence) fail(400, 'Project rules require retest evidence')
  const reval = { ...(r.reval || {}), status: passed ? 'passed' : 'failed', resultNote: String(body.evidence || ''), resultBy: user.id }
  await q(T('reports').update({ reval }).eq('id', r.id))
  await setStatus(r, passed ? 'Fixed' : 'Reopened', user.id)
  if (reval.by && reval.by !== user.id) await notify(reval.by, `Revalidation ${reval.status} for ${r.ref_id}`, r.id, passed ? 'status' : 'sla')
  await audit(r.project_id, user.id, `Revalidation ${reval.status}`, r.ref_id)
  return { ok: true }
})

on('POST', '/api/reports/:ref/approve', async ({ user, params }) => {
  const r = await loadReport(params.ref, user.id, 'approve_closure')
  if (r.status !== 'Closure Requested') fail(400, 'This finding is not awaiting closure')
  await setStatus(r, 'Closed', user.id)
  if (r.assignee_id !== user.id) await notify(r.assignee_id, `Closure approved for ${r.ref_id}`, r.id, 'closure')
  return { ok: true }
})
on('POST', '/api/reports/:ref/reject', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'approve_closure')
  const reason = String(body.reason || '').trim()
  if (!reason) fail(400, 'Give a reason for rejection')
  await setStatus(r, 'In Progress', user.id)
  await audit(r.project_id, user.id, 'Rejected closure: ' + reason.slice(0, 80), r.ref_id)
  if (r.assignee_id !== user.id) await notify(r.assignee_id, `Closure rejected for ${r.ref_id}: ${reason.slice(0, 80)}`, r.id, 'closure')
  return { ok: true }
})
on('POST', '/api/reports/:ref/side', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'approve_closure')
  const action = String(body.action || '')
  if (!SIDE.includes(action)) fail(400, 'Unknown action')
  await setStatus(r, action, user.id)
  if (String(body.reason || '').trim()) await audit(r.project_id, user.id, `${action}: ${String(body.reason).slice(0, 80)}`, r.ref_id)
  return { ok: true }
})
on('POST', '/api/reports/:ref/assign', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'assign')
  const userId = String(body.userId || '')
  if (userId && !(await memberOf(r.project_id, userId))) fail(400, 'That user is not a member of this project')
  await q(T('reports').update({ assignee_id: userId }).eq('id', r.id))
  await history(r, 'Assigned', user.id)
  await audit(r.project_id, user.id, 'Assigned to ' + (userId ? await userName(userId) : 'nobody'), r.ref_id)
  if (userId !== user.id) await notify(userId, `You were assigned ${r.ref_id}`, r.id, 'assignment')
  return { ok: true }
})
on('POST', '/api/reports/:ref/severity', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'edit_report')
  const sev = String(body.severity || '')
  if (!SEVS.includes(sev)) fail(400, 'Unknown severity')
  await q(T('reports').update({ severity: sev }).eq('id', r.id))
  await audit(r.project_id, user.id, 'Changed severity to ' + sev, r.ref_id)
  if (r.reporter_id !== user.id) await notify(r.reporter_id, `Severity of ${r.ref_id} changed to ${sev}`, r.id, 'status')
  return { ok: true }
})

// ---------- files ----------
on('POST', '/api/reports/:ref/files', async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, 'comment')
  const bytes = Buffer.from(String(b.b64 || '').replace(/^data:[^,]*,/, ''), 'base64')
  if (!bytes.length) fail(400, 'Empty file')
  if (bytes.length > 2 * 1024 * 1024) fail(400, 'Files must be under 2 MB')
  if ((await q(T('files').select('id').eq('report_id', r.id))).length >= 10) fail(400, 'Max 10 files per report')
  await q(T('files').insert({
    id: uid('f'), project_id: r.project_id, report_id: r.id, name: String(b.name || 'file').slice(0, 120),
    mime: String(b.mime || 'application/octet-stream').slice(0, 100), b64: bytes.toString('base64'), size: bytes.length, uploaded_by: user.id
  }))
  await audit(r.project_id, user.id, 'Uploaded file ' + String(b.name || '').slice(0, 40), r.ref_id)
  return { ok: true }
})
on('GET', '/api/files/:id', async ({ user, params }) => {
  const f = await one(T('files').select('*').eq('id', params.id))
  if (!f) fail(404, 'File not found')
  await need('view', f.project_id, user.id, 'No access')
  return new Response(Buffer.from(f.b64, 'base64'), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(f.name)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store'
    }
  })
})
on('DELETE', '/api/files/:id', async ({ user, params }) => {
  const f = await one(T('files').select('id,project_id,uploaded_by').eq('id', params.id))
  if (!f) fail(404, 'File not found')
  const perms = await permsOf(f.project_id, user.id)
  if (!perms.includes('view') || (!perms.includes('manage_assets') && f.uploaded_by !== user.id)) fail(403, 'Only the uploader or a manager can delete files')
  await q(T('files').delete().eq('id', f.id))
  return { ok: true }
})

// ---------- rules / keys / webhooks ----------
on('PATCH', '/api/projects/:pid/rules', async ({ user, params: { pid }, body: b }) => {
  await need('edit_rules', pid, user.id, 'Your role cannot edit rules')
  const cur = await rulesFor(pid)
  const next = { ...cur, sla: { ...cur.sla, ...(b.sla || {}) } }
  for (const k of ['scheme', 'whoCanReport', 'autoAssign', 'approveBy', 'revalWho']) if (b[k]) next[k] = String(b[k])
  for (const k of ['retestMandatory', 'commitRequired', 'evidenceRequired', 'escalateOverdue', 'notifyStatus']) if (b[k] !== undefined) next[k] = !!b[k]
  if (Array.isArray(b.required)) next.required = b.required
  if (b.revalCooldownDays !== undefined) next.revalCooldownDays = Math.max(0, Number(b.revalCooldownDays) || 0)
  await q(T('rules').upsert({ project_id: pid, data: next }, { onConflict: 'project_id' }))
  await audit(pid, user.id, 'Changed project rules', 'Rules')
  return { ok: true }
})
on('POST', '/api/projects/:pid/keys', async ({ user, params: { pid }, body }) => {
  await need('manage_members', pid, user.id, 'Only managers can create API keys')
  const name = String(body.name || '').trim().slice(0, 60)
  if (!name) fail(400, 'Key name required')
  const token = 'mtg_' + crypto.randomBytes(20).toString('hex')
  const id = uid('k')
  await q(T('api_keys').insert({ id, project_id: pid, name, token_hash: sha256(token), prefix: token.slice(0, 10), created_by: user.id }))
  await audit(pid, user.id, 'Created API key', name)
  return { ok: true, id, token }
})
on('DELETE', '/api/keys/:id', async ({ user, params }) => {
  const k = await one(T('api_keys').select('id,project_id').eq('id', params.id))
  if (!k || !(await can('manage_members', k.project_id, user.id))) fail(403, 'Not allowed')
  await q(T('api_keys').delete().eq('id', k.id))
  return { ok: true }
})
on('POST', '/api/webhooks', async ({ user, body }) => {
  const url = String(body.url || '')
  if (!/^https:\/\/.+/.test(url)) fail(400, 'Enter a valid https URL')
  const pid = String(body.projectId || '')
  await need('manage_members', pid, user.id, 'Only managers can add webhooks')
  const id = uid('w')
  await q(T('webhooks').insert({ id, project_id: pid, url, events: 'status change, closure', created_by: user.id }))
  return { ok: true, id }
})
on('DELETE', '/api/webhooks/:id', async ({ user, params }) => {
  await q(T('webhooks').delete().eq('id', params.id).eq('created_by', user.id))
  return { ok: true }
})
on('POST', '/api/notifications/read-all', async ({ user }) => {
  await q(T('notifications').update({ read: true }).eq('user_id', user.id))
  return { ok: true }
})
on('POST', '/api/notifications/:id/read', async ({ user, params }) => {
  await q(T('notifications').update({ read: true }).eq('id', params.id).eq('user_id', user.id))
  return { ok: true }
})

// ---------- state ----------
// Once per report per day, tell managers and the assignee about SLA breaches.
async function escalate(reports, rules, members) {
  const today = now().slice(0, 10)
  const overdue = reports.filter(r => {
    const rl = rules[r.project_id]
    if (!rl.escalateOverdue || CLOSED_SET.includes(r.status) || r.status === 'Draft') return false
    return new Date(r.created_at).getTime() + (rl.sla[r.severity] ?? 30) * 864e5 < Date.now()
  })
  if (!overdue.length) return
  const fresh = await q(T('sla_log').upsert(overdue.map(r => ({ report_id: r.id, day: today })), { onConflict: 'report_id,day', ignoreDuplicates: true }).select())
  const ids = new Set(fresh.map(x => x.report_id))
  await notifyMany(overdue.filter(r => ids.has(r.id)).flatMap(r => {
    const sla = rules[r.project_id].sla[r.severity] ?? 30
    const managers = members.filter(m => m.project_id === r.project_id && ['Project Manager', 'Owner'].includes(m.role))
    return [
      ...managers.map(m => ({ userId: m.user_id, text: `SLA overdue: ${r.ref_id} is past its ${sla}-day ${r.severity} SLA`, reportId: r.id, kind: 'sla' })),
      { userId: r.assignee_id, text: `SLA warning: ${r.ref_id} is overdue`, reportId: r.id, kind: 'sla' }
    ]
  }))
}

on('GET', '/api/state', async ({ user, profile }) => {
  const mine = await q(T('members').select('*').eq('user_id', user.id).eq('status', 'active'))
  const pids = [...new Set(mine.map(m => m.project_id))]
  const scoped = (table, columns, order = 'created_at', asc = true) => pids.length
    ? all(() => T(table).select(columns).in('project_id', pids).order(order, { ascending: asc }).order(table === 'rules' ? 'project_id' : 'id'))
    : Promise.resolve([])

  const [projects, members, assets, reports, hist, comments, files, customRoles, ruleRows, webhooks] = await Promise.all([
    pids.length ? q(T('projects').select('*').in('id', pids).order('created_at')) : [],
    scoped('members', '*', 'invited_at'),
    scoped('assets', '*'),
    scoped('reports', '*', 'created_at', false),
    scoped('report_history', '*', 'at'),
    scoped('comments', '*'),
    scoped('files', 'id,report_id,name,mime,size,uploaded_by,created_at'),
    scoped('custom_roles', '*', 'name'),
    scoped('rules', '*', 'project_id'),
    scoped('webhooks', '*')
  ])
  const rules = Object.fromEntries(pids.map(pid => [pid, { ...defaultRules(), ...(ruleRows.find(r => r.project_id === pid)?.data || {}) }]))
  await escalate(reports, rules, members)

  const userIds = [...new Set(members.map(m => m.user_id).concat(user.id))]
  const managePids = mine.filter(m => {
    const perms = m.role === 'custom' ? customRoles.find(c => c.project_id === m.project_id && c.name === m.custom_role)?.perms || [] : ROLE_PERMS[m.role] || []
    return perms.includes('manage_members')
  }).map(m => m.project_id)

  const [profiles, invites, myInvites, auditRows, notifications, apiKeys] = await Promise.all([
    q(T('profiles').select('*').in('id', userIds)),
    managePids.length ? q(T('invites').select('*').in('project_id', managePids).eq('status', 'pending')) : [],
    q(T('invites').select('*').eq('email', user.email || '').eq('status', 'pending')),
    pids.length ? q(T('audit').select('*').in('project_id', pids).order('created_at', { ascending: false }).limit(300)) : [],
    q(T('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100)),
    managePids.length ? q(T('api_keys').select('id,project_id,name,prefix,created_at').in('project_id', managePids)) : []
  ])

  const users = Object.fromEntries(profiles.map(p => {
    const u = publicUser(p)
    return [u.id, { id: u.id, name: u.name || u.email, email: u.email, jobRole: u.jobRole, org: u.org, tz: u.tz, skills: u.skills, hasAvatar: u.hasAvatar, avatarUrl: u.avatarUrl }]
  }))
  const invite = (i) => ({ id: i.id, projectId: i.project_id, email: i.email, role: i.role, token: i.token, expiresAt: i.expires_at, status: i.status, invitedBy: i.invited_by })

  return {
    projects: projects.map(p => ({ id: p.id, name: p.name, description: p.description, prefix: p.prefix, ownerId: p.owner_id })),
    members: members.map(m => ({ id: m.id, projectId: m.project_id, userId: m.user_id, role: m.role, customRole: m.custom_role, status: m.status })),
    users,
    assets: assets.map(a => ({ id: a.id, projectId: a.project_id, parentId: a.parent_id, name: a.name, type: a.type, url: a.url, env: a.env, ownerId: a.owner_id, criticality: a.criticality, stack: a.stack, scope: a.scope, creds: decrypt(a.creds) })),
    reports: reports.map(r => ({
      id: r.id, refId: r.ref_id, seq: r.seq, projectId: r.project_id, title: r.title, assetId: r.asset_id,
      endpoint: r.endpoint, type: r.type, cwe: r.cwe, owasp: r.owasp, cve: r.cve, cvss: r.cvss,
      cvssVersion: r.cvss_version, cvssVector: r.cvss_vector, severity: r.severity, status: r.status,
      description: r.description, impact: r.impact, steps: r.steps, poc: r.poc, remediation: r.remediation,
      refs: r.refs, tags: r.tags, reporterId: r.reporter_id, assigneeId: r.assignee_id,
      discoveryDate: r.discovery_date, dueDate: r.due_date, fix: r.fix, reval: r.reval,
      closedAt: r.closed_at, createdAt: r.created_at,
      history: hist.filter(h => h.report_id === r.id).map(h => ({ status: h.status, who: h.who, at: h.at })),
      comments: comments.filter(c => c.report_id === r.id).map(c => ({ id: c.id, who: c.who, text: c.text, at: c.created_at })),
      files: files.filter(f => f.report_id === r.id).map(f => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, uploadedBy: f.uploaded_by, at: f.created_at }))
    })),
    rules,
    roles: Object.fromEntries(pids.map(pid => [pid, customRoles.filter(c => c.project_id === pid).map(c => ({ id: c.id, name: c.name, perms: c.perms }))])),
    invites: invites.map(invite).concat(myInvites.map(i => ({ ...invite(i), forMe: true }))),
    audit: auditRows.map(a => ({ id: a.id, at: a.created_at, who: a.who, action: a.action, item: a.item, projectId: a.project_id })),
    notifications: notifications.map(n => ({ id: n.id, userId: n.user_id, text: n.text, reportId: n.report_id, kind: n.kind, read: n.read, at: n.created_at })),
    apiKeys,
    webhooks: webhooks.map(w => ({ id: w.id, url: w.url, events: w.events, projectId: w.project_id }))
  }
})

// ---------- entry ----------
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function handleApi(request) {
  try {
    const path = new URL(request.url).pathname.replace(/\/$/, '')
    let params
    const route = routes.find(r => r.method === request.method && (params = r.regex.exec(path)))
    if (!route) return json({ error: 'Not found' }, 404)

    const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '')
    if (!token) return json({ error: 'Sign in required' }, 401)
    // getUser asks the auth server, so revoked sessions are refused.
    const { data, error } = await supabaseAdmin.auth.getUser(token)
    if (error || !data.user) return json({ error: 'Sign in required' }, 401)

    let body = {}
    if (['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      const text = await request.text()
      if (text.length > 4_000_000) return json({ error: 'Request is too large' }, 413)
      try { body = JSON.parse(text || '{}') || {} } catch { return json({ error: 'Invalid request' }, 400) }
    }
    const profile = await ensureProfile(data.user)
    const params_ = Object.fromEntries(Object.entries(params.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]))
    const out = await route.handler({ user: data.user, profile, token, params: params_, body })
    return out instanceof Response ? out : json(out)
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error('API error', request.method, e?.code || '', e?.message)
    return json({ error: 'Server error — please try again' }, 500)
  }
}
