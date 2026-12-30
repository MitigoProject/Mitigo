

import crypto from 'node:crypto'
import { supabaseAdmin } from '@/integrations/supabase/client.server'
import { PERMS, ROLE_PERMS, MANAGER_ROLES } from './roles.js'
import { parseDetails, packDetails, sanitizeDetails } from './details.js'
import { isCveId, normCveId, mapOsvVuln, mapNvdCve, findKev, parseEpss } from './connectors.js'
import { buildWebhookPayload, normalizeWebhookFormat } from './webhook-format.js'
import { severityOf } from './cvss.js'
import { addBusinessDays } from './tracker-data.js'
import { DEFAULT_ACCESS, VISIBILITY_LABELS, accessOf, canViewNonMember, normalizeAccess, publicReportSummary, sameAccess } from './access.js'
import { outboundUrlProblem, ipIsBlocked, isIpLiteral } from './netguard.js'
import { encryptText, decryptText, passphraseStrength, hmacSha256Hex } from './crypto.server.js'
import { toggleReaction, normalizeReactions, isAllowedReaction } from './reactions.js'

class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
const fail = (status, message) => { throw new HttpError(status, message) }


const encPass = () => {
  const k = process.env['MITIGO_ENCRYPTION_KEY']
  if (!k) throw new Error('MITIGO_ENCRYPTION_KEY is not set')
  return k
}
const encrypt = (txt) => encryptText(txt, encPass())
const decrypt = (blob) => {
  if (!blob) return ''
  try { return decryptText(blob, encPass()) } catch { return '' }
}
if (process.env['MITIGO_ENCRYPTION_KEY']) {
  const s = passphraseStrength(process.env['MITIGO_ENCRYPTION_KEY'])
  if (!s.ok) console.error(`[Mitigo] WARNING: MITIGO_ENCRYPTION_KEY is too short (${s.length} characters; 32+ required for strong encryption). Generate a long random key with: openssl rand -hex 32`)
  else if (!s.strong) console.error(`[Mitigo] NOTE: MITIGO_ENCRYPTION_KEY is acceptable (${s.length} chars) but a 64-character random hex key (openssl rand -hex 32) is stronger.`)
}


const T = (t) => supabaseAdmin.from(t)
const q = async (query) => { const { data, error } = await query; if (error) throw error; return data }
const one = (query) => q(query.limit(1).maybeSingle())

const all = async (make) => {
  const out = []
  for (;;) {
    const rows = await q(make().range(out.length, out.length + 999))
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}


const uid = (p) => p + '_' + crypto.randomBytes(8).toString('hex')
const now = () => new Date().toISOString()
const EMAIL_OK = (e) => /^\S+@\S+\.\S+$/.test(e || '')
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')




let dnsMod = null
let dnsTried = false
const loadDns = async () => {
  if (dnsTried) return dnsMod
  dnsTried = true
  try { dnsMod = (await import('node:dns/promises')).default || null } catch { dnsMod = null }
  return dnsMod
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
  approveBy: 'Project Manager', revalWho: 'Any member', revalCooldownDays: 2,
  slaWarn: true, slaWarnDays: 2,
  maxFileSizeMb: 2, maxFilesPerReport: 10,
  allowApiKeys: true, allowWebhooks: true,
  retentionDays: 0,
  
  businessDaysSla: false,           
  requireAssigneeBeforeFix: false,  
  preventSelfApprove: false,        
  allowDrafts: true,                
  notifyOnComment: true,            
  severityFromCvss: false,          
  staleFixedWarnDays: 0,            
  customFields: [],                 
  templates: [],                    
  admin: { archived: false, code: '', timezone: '', defaultAssigneeId: '' },
  
  
  access: { ...DEFAULT_ACCESS }
})

const audit = (projectId, who, action, item) =>
  q(T('audit').insert({ id: uid('a'), project_id: projectId, who, action, item: item || '' }))

const KIND_PREF = { mention: 'mentions', assignment: 'assignments', sla: 'sla', status: 'statusChanges', closure: 'statusChanges', comment: 'statusChanges', reval: 'statusChanges' }
const inQuietHours = (prefs) => {
  const qh = prefs?.quietHours
  if (!qh?.enabled || !qh.start || !qh.end) return false
  const mins = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
  const nowM = mins(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }))
  const a = mins(qh.start), b = mins(qh.end)
  if (nowM === null || a === null || b === null || a === b) return false
  return a < b ? (nowM >= a && nowM < b) : (nowM >= a || nowM < b)
}
const notifyMany = async (list) => {
  const wanted = list.filter(n => n.userId)
  if (!wanted.length) return
  const ids = [...new Set(wanted.map(n => n.userId))]
  const profiles = await q(T('profiles').select('id,prefs').in('id', ids)).catch(() => [])
  const prefsOf = Object.fromEntries((profiles || []).map(p => [p.id, p.prefs || {}]))
  const rows = wanted.filter(n => {
    const prefs = prefsOf[n.userId] || {}
    if (prefs.inapp === false) return false
    const key = KIND_PREF[n.kind || 'info']
    if (key && prefs[key] === false) return false
    if (inQuietHours(prefs) && n.kind !== 'sla') return false
    return true
  }).map(n => ({ id: uid('n'), user_id: n.userId, text: n.text, report_id: n.reportId || null, kind: n.kind || 'info' }))
  if (rows.length) await q(T('notifications').insert(rows))
}
const notify = (userId, text, reportId, kind) => notifyMany([{ userId, text, reportId, kind }])
const userName = async (id) => (id && (await one(T('profiles').select('name,email').eq('id', id))))?.name || 'Unknown'
const projectMembers = (pid) => q(T('members').select('*').eq('project_id', pid).eq('status', 'active'))
const managersOf = async (pid) => {
  const ms = await projectMembers(pid)
  const out = []
  for (const m of ms) if ((await permsOf(pid, m.user_id)).includes('manage_members')) out.push(m.user_id)
  return out
}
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
const canAny = async (permsList, pid, userId) => {
  const have = await permsOf(pid, userId)
  return permsList.some(p => have.includes(p))
}
const needAny = async (permsList, pid, userId, message) => { if (!(await canAny(permsList, pid, userId))) fail(403, message) }
const rulesFor = async (pid) => ({ ...defaultRules(), ...((await one(T('rules').select('data').eq('project_id', pid)))?.data || {}) })
const roleExists = async (pid, role) => !!ROLE_PERMS[role] || !!(await one(T('custom_roles').select('id').eq('project_id', pid).eq('name', role)))




const maskConnection = (c) => ({
  id: c.id, name: c.name, type: c.type, url: c.url || '', endpoint: c.endpoint || '',
  bucket: c.bucket || '', region: c.region || '', prefix: c.prefix || '', username: c.username || '',
  accessKeyId: c.accessKeyId || '', hasSecret: !!c.secretEnc, hasPassphrase: !!c.passphraseEnc,
  autoOnExport: !!c.autoOnExport, includeFiles: c.includeFiles !== false,
  lastRunAt: c.lastRunAt || null, lastStatus: c.lastStatus || '', lastError: c.lastError || '',
  lastTestAt: c.lastTestAt || null, createdAt: c.createdAt || null
})
const maskPrefs = (prefs) => {
  const p = { ...(prefs || {}) }
  p.backupConnections = Array.isArray(p.backupConnections) ? p.backupConnections.map(maskConnection) : []
  return p
}
function publicUser(u) {
  return {
    id: u.id, email: u.email, name: u.name, jobRole: u.job_role, org: u.org, tz: u.tz, skills: u.skills,
    theme: u.theme, prefs: maskPrefs(u.prefs), onboarded: u.onboarded, hasAvatar: !!u.avatar_url, avatarUrl: u.avatar_url,
    createdAt: u.created_at
  }
}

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


const routes = []
const on = (method, pattern, handler, opts = {}) =>
  routes.push({ method, handler, public: !!opts.public, regex: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') })

on('POST', '/api/auth/signout-everywhere', async ({ token }) => {
  const { error } = await supabaseAdmin.auth.admin.signOut(token, 'global')
  if (error) fail(500, 'Could not sign out everywhere - try again')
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
  if (b.prefs !== undefined) {
    if (JSON.stringify(b.prefs || {}).length > 100000) fail(400, 'Settings are too large to save')
    
    
    const prefs = { ...b.prefs }
    delete prefs.backupConnections
    delete prefs.connections
    const cur = (await one(T('profiles').select('prefs').eq('id', user.id)))?.prefs || {}
    fields.prefs = { ...prefs, backupConnections: cur.backupConnections || [] }
  }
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

on('PATCH', '/api/projects/:pid', async ({ user, params: { pid }, body: b }) => {
  await needAny(['manage_settings', 'manage_members'], pid, user.id, 'Your role cannot change project settings')
  const fields = {}
  if (b.name !== undefined) {
    const name = String(b.name).trim().slice(0, 80)
    if (!name) fail(400, 'Project name cannot be empty')
    fields.name = name
  }
  if (b.description !== undefined) fields.description = String(b.description).slice(0, 400)
  if (b.prefix !== undefined) {
    const prefix = String(b.prefix).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    if (prefix.length < 2) fail(400, 'Reference prefix needs at least 2 letters or numbers')
    fields.prefix = prefix
  }
  if (!Object.keys(fields).length) fail(400, 'Nothing to update')
  const row = await q(T('projects').update(fields).eq('id', pid).select().single())
  await audit(pid, user.id, 'Updated project settings', row.name)
  return { ok: true, project: { id: row.id, name: row.name, description: row.description, prefix: row.prefix, ownerId: row.owner_id } }
})



on('POST', '/api/projects/:pid/transfer', async ({ user, params: { pid }, body }) => {
  const me = await memberOf(pid, user.id)
  if (!me || me.role !== 'Owner') fail(403, 'Only the project Owner can transfer ownership')
  const targetId = String(body.userId || '')
  if (!targetId || targetId === user.id) fail(400, 'Pick a different member to transfer ownership to')
  const target = await memberOf(pid, targetId)
  if (!target) fail(400, 'That user is not an active member of this project')
  await q(T('projects').update({ owner_id: targetId }).eq('id', pid))
  await q(T('members').update({ role: 'Owner', custom_role: '' }).eq('id', target.id))
  await q(T('members').update({ role: 'Project Manager', custom_role: '' }).eq('id', me.id))
  await audit(pid, user.id, 'Transferred ownership to ' + await userName(targetId), 'Project')
  await notify(targetId, `${await userName(user.id)} made you the Owner of this project`, null, 'status')
  return { ok: true }
})

on('POST', '/api/projects/:pid/invite', async ({ user, params: { pid }, body }) => {
  await need('manage_members', pid, user.id, 'Your role cannot manage members')
  const email = String(body.email || '').toLowerCase().trim()
  const role = String(body.role || 'Developer')
  
  
  if (role === 'Owner' && (await memberOf(pid, user.id))?.role !== 'Owner')
    fail(403, 'Only the project Owner can invite someone as Owner - invite as another role, then transfer ownership')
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
  if (String(inv.email).toLowerCase() !== String(user.email || '').toLowerCase())
    fail(403, 'This invite was sent to a different email address - sign in with the invited email to accept it')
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
on('DELETE', '/api/invites/:id', async ({ user, params }) => {
  const inv = await one(T('invites').select('*').eq('id', params.id))
  if (!inv) fail(404, 'Invite not found')
  await need('manage_members', inv.project_id, user.id, 'Your role cannot manage members')
  await q(T('invites').update({ status: 'revoked' }).eq('id', inv.id))
  await audit(inv.project_id, user.id, 'Revoked invite for ' + inv.email, 'Members')
  return { ok: true }
})

const memberForManager = async (id, userId) => {
  const m = await one(T('members').select('*').eq('id', id))
  if (!m) fail(404, 'Member not found')
  await need('manage_members', m.project_id, userId, 'Your role cannot manage members')
  
  
  const caller = await memberOf(m.project_id, userId)
  if (m.role === 'Owner' && caller?.role !== 'Owner')
    fail(403, 'Only the project Owner can change an Owner member - use Transfer ownership instead')
  return m
}
const hasOtherOwner = async (pid, excludeId) => {
  const owners = await q(T('members').select('id').eq('project_id', pid).eq('role', 'Owner').eq('status', 'active').neq('id', excludeId))
  return owners.length > 0
}
on('PATCH', '/api/members/:id', async ({ user, params, body }) => {
  const m = await memberForManager(params.id, user.id)
  
  
  if (body.role === 'Owner' && (await memberOf(m.project_id, user.id))?.role !== 'Owner')
    fail(403, 'Only the project Owner can grant the Owner role - use Transfer ownership instead')
  const fields = {}
  let action = ''
  if (body.status !== undefined) {
    if (!['active', 'suspended'].includes(body.status)) fail(400, 'Status must be active or suspended')
    if (body.status === 'suspended' && m.user_id === user.id) fail(400, 'You cannot suspend yourself - ask another manager')
    if (body.status === 'suspended' && m.role === 'Owner' && !(await hasOtherOwner(m.project_id, m.id)))
      fail(400, 'This is the last active Owner - transfer ownership first')
    fields.status = body.status
    action = body.status === 'suspended' ? 'Suspended member' : 'Reactivated member'
  }
  if (body.role !== undefined) {
    const role = String(body.role)
    if (role === 'custom') {
      const name = String(body.customRole || '')
      if (!(await one(T('custom_roles').select('id').eq('project_id', m.project_id).eq('name', name)))) fail(400, 'Unknown custom role')
      fields.role = 'custom'
      fields.custom_role = name
    } else if (ROLE_PERMS[role]) {
      if (m.role === 'Owner' && role !== 'Owner' && !(await hasOtherOwner(m.project_id, m.id)))
        fail(400, 'This is the last Owner - transfer ownership first')
      fields.role = role
      fields.custom_role = ''
    } else fail(400, 'Unknown role')
    action = 'Changed role to ' + (role === 'custom' ? String(body.customRole || 'custom') : role)
  }
  if (!Object.keys(fields).length) fail(400, 'Nothing to update')
  await q(T('members').update(fields).eq('id', m.id))
  await audit(m.project_id, user.id, action, await userName(m.user_id))
  return { ok: true }
})
on('DELETE', '/api/members/:id', async ({ user, params }) => {
  const m = await memberForManager(params.id, user.id)
  if (m.role === 'Owner' && !(await hasOtherOwner(m.project_id, m.id)))
    fail(400, 'This is the last Owner - transfer ownership before removing them')
  await q(T('members').delete().eq('id', m.id))
  await audit(m.project_id, user.id, 'Removed member', await userName(m.user_id))
  return { ok: true }
})
on('POST', '/api/projects/:pid/roles', async ({ user, params: { pid }, body }) => {
  await need('manage_members', pid, user.id, 'Your role cannot manage roles')
  const name = String(body.name || '').trim().slice(0, 40)
  const perms = Array.isArray(body.perms) ? body.perms.filter(p => PERMS.includes(p)) : []
  if (!name) fail(400, 'Role name required')
  if (!perms.includes('view')) fail(400, 'Custom roles must include View')
  await q(T('custom_roles').insert({ id: uid('cr'), project_id: pid, name, perms }))
  await audit(pid, user.id, 'Created custom role ' + name, 'Roles')
  return { ok: true }
})
on('PATCH', '/api/projects/:pid/roles/:id', async ({ user, params: { pid, id }, body }) => {
  await need('manage_members', pid, user.id, 'Your role cannot manage roles')
  const role = await one(T('custom_roles').select('*').eq('id', id).eq('project_id', pid))
  if (!role) fail(404, 'Custom role not found')
  const fields = {}
  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 40)
    if (!name) fail(400, 'Role name required')
    fields.name = name
  }
  if (body.perms !== undefined) {
    const perms = Array.isArray(body.perms) ? body.perms.filter(p => PERMS.includes(p)) : []
    if (!perms.includes('view')) fail(400, 'Custom roles must include View')
    fields.perms = perms
  }
  if (!Object.keys(fields).length) fail(400, 'Nothing to update')
  await q(T('custom_roles').update(fields).eq('id', id))
  if (fields.name && fields.name !== role.name)
    await q(T('members').update({ custom_role: fields.name }).eq('project_id', pid).eq('custom_role', role.name))
  await audit(pid, user.id, 'Updated custom role ' + (fields.name || role.name), 'Roles')
  return { ok: true }
})
on('DELETE', '/api/projects/:pid/roles/:id', async ({ user, params: { pid, id } }) => {
  await need('manage_members', pid, user.id, 'Your role cannot manage roles')
  const role = await one(T('custom_roles').select('*').eq('id', id).eq('project_id', pid))
  if (!role) fail(404, 'Custom role not found')
  const inUse = await q(T('members').select('id').eq('project_id', pid).eq('role', 'custom').eq('custom_role', role.name))
  if (inUse.length) fail(400, `Role is used by ${inUse.length} member(s) - reassign them first`)
  await q(T('custom_roles').delete().eq('id', id))
  await audit(pid, user.id, 'Deleted custom role ' + role.name, 'Roles')
  return { ok: true }
})

on('GET', '/api/projects/:pid/audit', async ({ user, params: { pid } }) => {
  await needAny(['view_audit', 'export'], pid, user.id, 'Your role cannot view the audit log for this project')
  const rows = await all(() => T('audit').select('*').eq('project_id', pid).order('created_at', { ascending: false }).order('id'))
  return { audit: rows.map(a => ({ at: a.created_at, who: a.who, action: a.action, item: a.item, projectId: a.project_id })) }
})



on('GET', '/api/audit', async ({ user, url }) => {
  const mine = await q(T('members').select('project_id').eq('user_id', user.id).eq('status', 'active'))
  let pids = [...new Set(mine.map(m => m.project_id))]
  
  
  const allowed = []
  for (const pid of pids) if ((await permsOf(pid, user.id)).some(p => p === 'view_audit' || p === 'export')) allowed.push(pid)
  const only = url?.searchParams.get('projectId')
  if (only) {
    if (!pids.includes(only)) fail(403, 'Not a member of this project')
    if (!allowed.includes(only)) fail(403, 'Your role cannot view the audit log for this project')
    pids = [only]
  } else pids = allowed
  if (!pids.length) return { audit: [], total: 0 }
  const limit = Math.min(10000, Math.max(1, Number(url?.searchParams.get('limit')) || 2000))
  const offset = Math.max(0, Number(url?.searchParams.get('offset')) || 0)
  const rows = await q(T('audit').select('*').in('project_id', pids).order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1))
  return { audit: rows.map(a => ({ at: a.created_at, who: a.who, action: a.action, item: a.item, projectId: a.project_id })), total: rows.length }
})


const assertAssetOwner = async (pid, ownerId) => {
  const oid = String(ownerId || '')
  if (!oid) return ''
  if (!(await memberOf(pid, oid))) fail(400, 'Asset owner must be a member of this project')
  return oid
}
on('POST', '/api/projects/:pid/assets', async ({ user, params: { pid }, body: b }) => {
  await need('manage_assets', pid, user.id, 'Your role cannot manage assets')
  const name = String(b.name || '').trim().slice(0, 80)
  if (!name) fail(400, 'Asset name is required')
  const ownerId = await assertAssetOwner(pid, b.ownerId)
  const id = uid('a')
  await q(T('assets').insert({
    id, project_id: pid, parent_id: b.parentId || null, name, type: String(b.type || 'Other'),
    url: String(b.url || '').slice(0, 200), env: String(b.env || 'Production'), owner_id: ownerId,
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
  const ownerId = b.ownerId !== undefined ? await assertAssetOwner(a.project_id, b.ownerId) : a.owner_id
  await q(T('assets').update({
    name: String(b.name || a.name).trim().slice(0, 80), type: String(b.type || a.type), url: String(b.url ?? a.url).slice(0, 200),
    env: String(b.env || a.env), owner_id: ownerId,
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


const history = (r, status, who) => q(T('report_history').insert({ id: uid('h'), project_id: r.project_id, report_id: r.id, status, who }))

on('POST', '/api/projects/:pid/reports', async ({ user, params: { pid }, body: b }) => {
  const perms = await permsOf(pid, user.id)
  if (!perms.includes('view')) fail(403, 'Not a member of this project')
  const rules = await rulesFor(pid)
  const draft = !!b.draft
  if (draft && rules.allowDrafts === false) fail(403, 'Drafts are turned off in this project\'s settings - submit the report directly')
  if (!perms.includes('create_report') && !draft) fail(403, 'Your role cannot create reports')
  const details = sanitizeDetails(b.details)
  const keys = { 'Title required': 'title', 'Impact required': 'impact', 'Steps required': 'steps', 'PoC required': 'poc', 'Remediation required': 'remediation', 'CVE required': 'cve', 'References required': 'refs', 'Endpoint required': 'endpoint', 'CVSS required': 'cvss' }
  const missing = rules.required.filter(x => keys[x] && !String(b[keys[x]] || '').trim()).map(x => x.replace(' required', ''))
  if ((rules.required || []).includes('Affected versions required') && !details.affectedVersions.trim()) missing.push('Affected versions')
  if (!draft) for (const cf of rules.customFields || []) {
    if (cf.required && !String(details.custom[cf.key] || '').trim()) missing.push(cf.label || cf.key)
  }
  if (!draft && missing.length) fail(400, 'Required fields missing: ' + missing.join(', '))
  let severity = SEVS.includes(b.severity) ? b.severity : 'Medium'
  if (!draft && rules.severityFromCvss) {
    const sc = Number(b.cvss)
    if (Number.isFinite(sc) && sc >= 0 && sc <= 10) severity = severityOf(sc)
  }
  if (!draft && rules.whoCanReport === 'Pentesters') {
    const m = await memberOf(pid, user.id)
    const pentLike = ['Pentester', 'Security Lead', 'Project Manager', 'Owner'].includes(m?.role) || (m?.role === 'custom' && perms.includes('edit_report'))
    if (!pentLike) fail(403, 'Project rules: only pentesters can submit reports here (drafts are still allowed)')
  }
  let assignee = b.assigneeId || ''
  if (!assignee && rules.autoAssign === 'Asset owner' && b.assetId) {
    const a = await one(T('assets').select('owner_id').eq('id', b.assetId).eq('project_id', pid))
    assignee = a?.owner_id || ''
  }
  if (!assignee && rules.autoAssign === 'Project Manager') {
    const mgrs = await managersOf(pid)
    assignee = mgrs[0] || ''
  }
  if (!assignee && rules.admin?.defaultAssigneeId && (await memberOf(pid, rules.admin.defaultAssigneeId)))
    assignee = rules.admin.defaultAssigneeId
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
      cvss_vector: s(b.cvssVector), severity, status,
      description: packDetails(s(b.description), details), impact: s(b.impact), steps: s(b.steps), poc: s(b.poc), remediation: s(b.remediation),
      refs: s(b.refs), tags: s(b.tags), reporter_id: user.id, assignee_id: assignee,
      discovery_date: b.discoveryDate || null, due_date: b.dueDate || null
    })
    if (!error) break
    if (error.code !== '23505' || attempt > 2) throw error
  }
  await history({ id, project_id: pid }, status, user.id)
  await audit(pid, user.id, draft ? 'Saved draft' : 'Created report', refId)
  if (!draft) void fireWebhooks(pid, 'report created', { refId, title: String(b.title || ''), severity, status })
  if (!draft) {
    const title = String(b.title || '').slice(0, 60)
    const list = (await projectMembers(pid)).filter(m => m.user_id !== user.id)
      .map(m => ({ userId: m.user_id, text: `New ${severity} finding ${refId}: ${title}`, reportId: id, kind: 'status' }))
    if (assignee && assignee !== user.id) list.push({ userId: assignee, text: `${refId} reported: ${title}`, reportId: id, kind: 'assignment' })
    await notifyMany(list)
  }
  return { ok: true, id, refId }
})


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
  
  
  if (b.details !== undefined) {
    const base = fields.description !== undefined ? fields.description : parseDetails(r.description).clean
    fields.description = packDetails(base, b.details)
  }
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
  void fireWebhooks(r.project_id, 'comment', { refId: r.ref_id, by: user.id })
  const ids = (await projectMembers(r.project_id)).map(m => m.user_id).filter(id => id !== user.id)
  const names = ids.length ? await q(T('profiles').select('id,name').in('id', ids)) : []
  const mentioned = new Set([...text.matchAll(/@(\w+)/g)].map(m => m[1].toLowerCase()))
  const commentNotesOn = (await rulesFor(r.project_id)).notifyOnComment !== false
  await notifyMany(names.flatMap(u => {
    if (mentioned.has(u.name.toLowerCase().split(' ')[0])) return [{ userId: u.id, text: `${profile.name} mentioned you on ${r.ref_id}`, reportId: r.id, kind: 'mention' }]
    if (commentNotesOn && [r.assignee_id, r.reporter_id].includes(u.id)) return [{ userId: u.id, text: `${profile.name} commented on ${r.ref_id}`, reportId: r.id, kind: 'comment' }]
    return []
  }))
  await notifyWatchers(r, user.id, `${profile.name} commented on ${r.ref_id} (you watch it)`, 'comment')
  return { ok: true }
})

on('POST', '/api/reports/:ref/comments/:cid/react', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'comment')
  const emoji = String(body.emoji || '')
  if (!isAllowedReaction(emoji)) fail(400, 'Unsupported reaction')
  const c = await one(T('comments').select('*').eq('id', params.cid).eq('report_id', r.id))
  if (!c) fail(404, 'Comment not found')
  const reactions = toggleReaction(c.reactions, user.id, emoji)
  await q(T('comments').update({ reactions }).eq('id', c.id))
  return { ok: true, reactions }
})

async function notifyWatchers(r, actorId, text, kind) {
  try {
    const rows = await q(T('report_watchers').select('user_id').eq('report_id', r.id))
    const list = (rows || []).map(x => x.user_id).filter(id => id && id !== actorId && id !== r.assignee_id && id !== r.reporter_id)
    if (list.length) await notifyMany(list.map(userId => ({ userId, text, reportId: r.id, kind })))
  } catch { }
}

async function setStatus(r, status, who) {
  await q(T('reports').update({ status, closed_at: CLOSED_SET.includes(status) ? now() : null }).eq('id', r.id))
  await history(r, status, who)
  await audit(r.project_id, who, 'Changed status to ' + status, r.ref_id)
  void fireWebhooks(r.project_id, status === 'Closed' ? 'closure' : 'status change', { refId: r.ref_id, title: r.title, severity: r.severity, status, by: who })
  if ((await rulesFor(r.project_id)).notifyStatus) {
    const list = []
    if (r.assignee_id && r.assignee_id !== who) list.push({ userId: r.assignee_id, text: `${await userName(who)} moved ${r.ref_id} to ${status}`, reportId: r.id, kind: 'status' })
    if (r.reporter_id && r.reporter_id !== who && r.reporter_id !== r.assignee_id) list.push({ userId: r.reporter_id, text: `${r.ref_id} is now ${status}`, reportId: r.id, kind: 'status' })
    await notifyMany(list)
  }
  await notifyWatchers(r, who, `${await userName(who)} moved ${r.ref_id} to ${status} (you watch it)`, 'status')
}

on('POST', '/api/reports/:ref/fix', async ({ user, profile, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'change_status')
  const rules = await rulesFor(r.project_id)
  const commit = String(body.commit || '')
  if (rules.commitRequired && !commit.trim()) fail(400, 'Project rules require a commit or PR link')
  if (rules.requireAssigneeBeforeFix && !r.assignee_id) fail(400, 'Project rules: this finding has no assignee - assign someone before marking it fixed')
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
  if ((await rulesFor(r.project_id)).preventSelfApprove && [r.assignee_id, r.reporter_id].includes(user.id))
    fail(403, 'Project rules: the assignee or reporter cannot approve closure of their own finding - another approver must do it')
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
on('POST', '/api/reports/:ref/watch', async ({ user, params, body }) => {
  const r = await loadReport(params.ref, user.id, 'view')
  const watch = body.watch !== false
  if (watch) await q(T('report_watchers').upsert({ report_id: r.id, user_id: user.id }, { onConflict: 'report_id,user_id', ignoreDuplicates: true }))
  else await q(T('report_watchers').delete().eq('report_id', r.id).eq('user_id', user.id))
  return { ok: true, watching: watch }
})

on('DELETE', '/api/reports/:ref', async ({ user, params }) => {
  const r = await loadReport(params.ref, user.id, 'delete_report')
  await q(T('files').delete().eq('report_id', r.id))
  await q(T('comments').delete().eq('report_id', r.id))
  await q(T('report_history').delete().eq('report_id', r.id))
  await q(T('reports').delete().eq('id', r.id))
  await audit(r.project_id, user.id, 'Deleted report', r.ref_id)
  return { ok: true }
})


on('POST', '/api/reports/:ref/files', async ({ user, params, body: b }) => {
  const r = await loadReport(params.ref, user.id, 'comment')
  const rules = await rulesFor(r.project_id)
  const maxMb = Number(rules.maxFileSizeMb) > 0 ? Number(rules.maxFileSizeMb) : 2
  const maxFiles = Number(rules.maxFilesPerReport) > 0 ? Number(rules.maxFilesPerReport) : 10
  const bytes = Buffer.from(String(b.b64 || '').replace(/^data:[^,]*,/, ''), 'base64')
  if (!bytes.length) fail(400, 'Empty file')
  if (bytes.length > maxMb * 1024 * 1024) fail(400, `Files must be under ${maxMb} MB (project setting)`)
  if ((await q(T('files').select('id').eq('report_id', r.id))).length >= maxFiles) fail(400, `Max ${maxFiles} files per report (project setting)`)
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


on('PATCH', '/api/projects/:pid/rules', async ({ user, params: { pid }, body: b }) => {
  await need('edit_rules', pid, user.id, 'Your role cannot edit rules')
  const cur = await rulesFor(pid)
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
  if (Array.isArray(b.customFields)) {
    const seen = new Set()
    next.customFields = b.customFields.slice(0, 12)
      .map((f, i2) => ({
        key: /^[a-z0-9_-]{1,30}$/.test(String(f?.key || '')) ? String(f.key) : `field_${i2 + 1}`,
        label: String(f?.label || 'Field').slice(0, 50),
        type: ['text', 'textarea', 'number', 'select'].includes(f?.type) ? f.type : 'text',
        options: String(f?.options || '').slice(0, 300),
        required: !!f?.required
      }))
      .filter(f => f.label.trim() && !seen.has(f.key) && seen.add(f.key))
  }
  if (Array.isArray(b.templates)) {
    const TF = ['type', 'cwe', 'owasp', 'description', 'impact', 'steps', 'poc', 'remediation']
    next.templates = b.templates.slice(0, 10)
      .map(t => ({
        name: String(t?.name || 'Template').slice(0, 40),
        fields: Object.fromEntries(TF.filter(k => typeof t?.fields?.[k] === 'string').map(k => [k, String(t.fields[k]).slice(0, 4000)]))
      }))
      .filter(t => t.name.trim())
  }
  if (b.admin && typeof b.admin === 'object') {
    let tz = String(b.admin.timezone || '').slice(0, 60)
    if (tz) { try { Intl.DateTimeFormat(undefined, { timeZone: tz }) } catch { fail(400, 'Unknown timezone: ' + tz) } }
    next.admin = {
      archived: !!b.admin.archived,
      code: String(b.admin.code || '').slice(0, 40),
      timezone: tz,
      defaultAssigneeId: String(b.admin.defaultAssigneeId || '').slice(0, 64)
    }
  }
  
  
  
  let accessChanged = false
  if (b.access !== undefined) {
    const wanted = normalizeAccess(b.access, cur.access)
    if (!sameAccess(wanted, cur.access)) {
      await need('manage_settings', pid, user.id, 'Only members who can change project settings may change who can see this project')
      next.access = wanted
      accessChanged = true
    }
  }
  await q(T('rules').upsert({ project_id: pid, data: next }, { onConflict: 'project_id' }))
  await audit(pid, user.id, 'Changed project rules', 'Rules')
  if (accessChanged) await audit(pid, user.id, `Changed project access to ${VISIBILITY_LABELS[next.access.visibility]}`, 'Access')
  return { ok: true }
})
const WEBHOOK_EVENTS = ['status change', 'closure', 'report created', 'comment', 'sla breach']
const httpJson = async (url, payload, headers = {}, method = 'POST') => {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 10000)
  try {
    return await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: payload === undefined ? undefined : JSON.stringify(payload), signal: ctl.signal })
  } finally { clearTimeout(timer) }
}

const webhookSigHeaders = (h, payload) => {
  if (!h.signing_secret_enc) return {}
  try { return { 'X-Mitigo-Signature': 'sha256=' + hmacSha256Hex(decrypt(h.signing_secret_enc), JSON.stringify(payload)) } } catch { return {} }
}

async function deliverWebhook(h, event, data, pid) {
  const payload = buildWebhookPayload(h.format, event, data, { at: now(), projectId: pid })
  const delays = [0, 800, 3200]
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt]) await new Promise(r => setTimeout(r, delays[attempt]))
    try {
      const res = await httpJson(h.url, payload, webhookSigHeaders(h, payload))
      if (res.ok) return true
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return false
    } catch { }
  }
  return false
}

async function fireWebhooks(pid, event, data) {
  try {
    const hooks = await q(T('webhooks').select('*').eq('project_id', pid))
    for (const h of hooks) {
      const events = String(h.events || '').split(',').map(s => s.trim()).filter(Boolean)
      if (!events.includes(event) && !(event === 'closure' && events.includes('status change'))) continue
      try { await assertOutboundUrl(h.url) } catch { continue }
      void deliverWebhook(h, event, data, pid).catch(() => {})
    }
  } catch {   }
}

on('POST', '/api/projects/:pid/keys', async ({ user, params: { pid }, body }) => {
  await needAny(['manage_integrations', 'manage_members'], pid, user.id, 'Only managers can create API keys')
  if ((await rulesFor(pid)).allowApiKeys === false) fail(403, 'API keys are disabled in this project\'s settings')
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
  if (!k || !(await canAny(['manage_integrations', 'manage_members'], k.project_id, user.id))) fail(403, 'Not allowed')
  await q(T('api_keys').delete().eq('id', k.id))
  return { ok: true }
})
on('POST', '/api/webhooks', async ({ user, body }) => {
  const url = String(body.url || '')
  if (!/^https:\/\/.+/.test(url)) fail(400, 'Enter a valid https URL')
  const pid = String(body.projectId || '')
  await needAny(['manage_integrations', 'manage_members'], pid, user.id, 'Only managers can add webhooks')
  if ((await rulesFor(pid)).allowWebhooks === false) fail(403, 'Webhooks are disabled in this project\'s settings')
  await assertOutboundUrl(url)
  const events = (Array.isArray(body.events) ? body.events.filter(e => WEBHOOK_EVENTS.includes(e)) : [])
  const format = normalizeWebhookFormat(body.format)
  const id = uid('w')
  await q(T('webhooks').insert({ id, project_id: pid, url, events: (events.length ? events : ['status change', 'closure']).join(', '), format, signing_secret_enc: body.signingSecret ? encrypt(String(body.signingSecret).slice(0, 200)) : '', created_by: user.id }))
  await audit(pid, user.id, 'Added webhook', url.slice(0, 60))
  return { ok: true, id }
})
on('DELETE', '/api/webhooks/:id', async ({ user, params }) => {
  const h = await one(T('webhooks').select('*').eq('id', params.id))
  if (!h) fail(404, 'Webhook not found')
  if (h.created_by !== user.id && !(await canAny(['manage_integrations', 'manage_members'], h.project_id, user.id))) fail(403, 'Not allowed')
  await q(T('webhooks').delete().eq('id', h.id))
  return { ok: true }
})
on('POST', '/api/webhooks/:id/test', async ({ user, params }) => {
  const h = await one(T('webhooks').select('*').eq('id', params.id))
  if (!h) fail(404, 'Webhook not found')
  if (h.created_by !== user.id && !(await canAny(['manage_integrations', 'manage_members'], h.project_id, user.id))) fail(403, 'Not allowed')
  const started = Date.now()
  try {
    await assertOutboundUrl(h.url)
    const pingPayload = buildWebhookPayload(h.format, 'ping', { message: 'Mitigo webhook test from test button' }, { at: now(), projectId: h.project_id })
    const res = await httpJson(h.url, pingPayload, webhookSigHeaders(h, pingPayload))
    return { ok: res.ok, status: res.status, latencyMs: Date.now() - started, message: res.ok ? `Delivered (HTTP ${res.status}) in ${Date.now() - started} ms` : `Endpoint answered HTTP ${res.status}` }
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : 'Could not reach the endpoint: ' + (e.name === 'AbortError' ? 'timed out after 10 s' : e.message)
    return { ok: false, latencyMs: Date.now() - started, message: msg }
  }
})
on('POST', '/api/notifications/read-all', async ({ user }) => {
  await q(T('notifications').update({ read: true }).eq('user_id', user.id))
  return { ok: true }
})
on('POST', '/api/notifications/:id/read', async ({ user, params }) => {
  await q(T('notifications').update({ read: true }).eq('id', params.id).eq('user_id', user.id))
  return { ok: true }
})














async function assertOutboundUrl(rawUrl, { allowHttp = false } = {}) {
  const problem = outboundUrlProblem(rawUrl, { allowHttp })
  if (problem) fail(400, problem)
  let host
  try { host = new URL(String(rawUrl)).hostname } catch { fail(400, 'Enter a valid URL') }
  host = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isIpLiteral(host)) return 
  const dns = await loadDns()
  if (!dns?.lookup) return 
  try {
    const addrs = await dns.lookup(host, { all: true, verbatim: true })
    for (const a of addrs || []) if (ipIsBlocked(a.address)) fail(400, 'That host resolves to a private or reserved address, which is blocked')
  } catch (e) {
    if (e instanceof HttpError) throw e
    if (['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'ESERVFAIL'].includes(e?.code)) fail(400, 'That host does not resolve - check the URL')
    
  }
}
const destUrl = (c) => c.type === 's3'
  ? (c.endpoint || `https://s3.${c.region && c.region !== 'auto' ? c.region : 'us-east-1'}.amazonaws.com`)
  : c.url
const assertConnAllowed = async (c) => {
  if (!destUrl(c)) fail(400, 'Enter the destination URL')
  await assertOutboundUrl(destUrl(c), { allowHttp: c.type !== 'https' })
}
const fetchTimed = async (url, init, ms = 30000) => {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try { return await fetch(url, { ...init, signal: ctl.signal }) } finally { clearTimeout(timer) }
}
const loadConns = async (userId) => {
  const p = await one(T('profiles').select('prefs').eq('id', userId))
  return Array.isArray(p?.prefs?.backupConnections) ? p.prefs.backupConnections : []
}
const saveConns = async (userId, list) => {
  const p = await one(T('profiles').select('prefs').eq('id', userId))
  await q(T('profiles').update({ prefs: { ...(p?.prefs || {}), backupConnections: list } }).eq('id', userId))
}
const connInput = async (b, existing) => {
  const type = String(b.type || existing?.type || 'https')
  if (!['https', 's3', 'webdav'].includes(type)) fail(400, 'Unknown destination type')
  const url = String(b.url ?? existing?.url ?? '').trim()
  const endpoint = String(b.endpoint ?? existing?.endpoint ?? '').trim().replace(/\/+$/, '')
  const bucket = String(b.bucket ?? existing?.bucket ?? '').trim()
  const accessKeyId = String(b.accessKeyId ?? existing?.accessKeyId ?? '').trim().slice(0, 200)
  const username = String(b.username ?? existing?.username ?? '').trim().slice(0, 120)
  if (type === 'https' && !/^https:\/\/.+/.test(url)) fail(400, 'Enter the full https URL of your backup endpoint, e.g. https://your-vps.example/backup')
  if (type === 'webdav' && !/^https?:\/\/.+/.test(url)) fail(400, 'Enter the full WebDAV folder URL, e.g. https://your-vps.example/backups/')
  if (type === 's3') {
    if (endpoint && !/^https?:\/\/.+/.test(endpoint)) fail(400, 'S3 endpoint must start with https:// or http:// (leave blank for AWS)')
    if (!bucket) fail(400, 'Bucket name is required')
    if (!accessKeyId) fail(400, 'Access key ID is required')
    if (!existing && !b.secret) fail(400, 'Secret access key is required')
  }
  if (type === 'webdav' && !existing && !username) fail(400, 'Username is required for WebDAV')
  const conn = {
    id: existing?.id || uid('bk'),
    name: String(b.name ?? existing?.name ?? 'Backup destination').trim().slice(0, 60) || 'Backup destination',
    type, url, endpoint, bucket,
    region: String(b.region ?? existing?.region ?? 'auto').trim().slice(0, 30) || 'auto',
    prefix: String(b.prefix ?? existing?.prefix ?? '').trim().replace(/^\/+|\/+$/g, '').slice(0, 120),
    username, accessKeyId,
    secretEnc: b.secret ? encrypt(String(b.secret)) : existing?.secretEnc || '',
    passphraseEnc: b.passphrase ? encrypt(String(b.passphrase)) : (b.clearPassphrase ? '' : existing?.passphraseEnc || ''),
    autoOnExport: b.autoOnExport !== undefined ? !!b.autoOnExport : !!existing?.autoOnExport,
    includeFiles: b.includeFiles !== undefined ? !!b.includeFiles : existing?.includeFiles !== false,
    lastRunAt: existing?.lastRunAt || null, lastStatus: existing?.lastStatus || '', lastError: existing?.lastError || '',
    lastTestAt: existing?.lastTestAt || null, createdAt: existing?.createdAt || now()
  }
  await assertConnAllowed(conn)
  return conn
}
const findConn = async (userId, id) => {
  const list = await loadConns(userId)
  const conn = list.find(c => c.id === id)
  if (!conn) fail(404, 'Backup destination not found')
  return { list, conn }
}
const updateConn = async (userId, list, conn, patch) => {
  const next = { ...conn, ...patch }
  await saveConns(userId, list.map(c => c.id === conn.id ? next : c))
  return next
}





const encryptBackupPayload = (text, passphrase) => {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12)
  const key = crypto.scryptSync(passphrase, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  const c = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return JSON.stringify({
    tool: 'mitigo-encrypted-backup', version: 1, algorithm: 'AES-256-GCM', kdf: 'scrypt', kdfParams: { N: 32768, r: 8, p: 1 },
    createdAt: now(), salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: c.getAuthTag().toString('base64'), data: data.toString('base64')
  })
}

const s3Sign = (conn, method, urlObj, bodyHash, extraHeaders) => {
  const secret = decrypt(conn.secretEnc)
  const region = conn.region && conn.region !== 'auto' ? conn.region : 'us-east-1'
  const nowD = new Date()
  const amzDate = nowD.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const headers = { host: urlObj.host, 'x-amz-content-sha256': bodyHash, 'x-amz-date': amzDate, ...extraHeaders }
  const signed = Object.keys(headers).sort()
  const canonical = [method, urlObj.pathname, '', ...signed.map(k => `${k}:${String(headers[k]).trim()}`), '', signed.join(';'), bodyHash].join('\n')
  const scope = `${dateStamp}/${region}/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')
  const hmac = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest()
  const signing = hmac(hmac(hmac(hmac('AWS4' + secret, dateStamp), region), 's3'), 'aws4_request')
  const signature = crypto.createHmac('sha256', signing).update(toSign).digest('hex')
  return { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${conn.accessKeyId}/${scope}, SignedHeaders=${signed.join(';')}, Signature=${signature}` }
}
const s3Base = (conn) => (conn.endpoint || `https://s3.${conn.region && conn.region !== 'auto' ? conn.region : 'us-east-1'}.amazonaws.com`).replace(/\/+$/, '')
const s3Url = (conn, key) => new URL(s3Base(conn) + '/' + conn.bucket + (key ? '/' + key.split('/').map(encodeURIComponent).join('/') : ''))
const deliverBackup = async (conn, filename, text) => {
  await assertConnAllowed(conn)
  const secret = decrypt(conn.secretEnc)
  if (conn.type === 'https') {
    const headers = { 'Content-Type': 'application/json', 'X-Mitigo-Backup': '1' }
    if (secret) headers.Authorization = `Bearer ${secret}`
    const res = await fetchTimed(conn.url, { method: 'PUT', headers, body: text })
    if (!res.ok) throw new Error(`Backup endpoint answered HTTP ${res.status}`)
    return res
  }
  if (conn.type === 'webdav') {
    const base = conn.url.replace(/\/+$/, '')
    const auth = 'Basic ' + Buffer.from(`${conn.username}:${secret}`).toString('base64')
    if (conn.prefix) {
      const folder = base + '/' + conn.prefix.split('/').map(encodeURIComponent).join('/')
      void fetchTimed(folder, { method: 'MKCOL', headers: { Authorization: auth } }, 10000).catch(() => {})
    }
    const url = base + '/' + (conn.prefix ? conn.prefix.split('/').map(encodeURIComponent).join('/') + '/' : '') + encodeURIComponent(filename)
    const res = await fetchTimed(url, { method: 'PUT', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: text })
    if (!res.ok) throw new Error(`WebDAV server answered HTTP ${res.status} (check folder URL, username and password)`)
    return res
  }
  const key = (conn.prefix ? conn.prefix + '/' : '') + filename
  const urlObj = s3Url(conn, key)
  const headers = s3Sign(conn, 'PUT', urlObj, sha256(text), { 'content-type': 'application/json' })
  const res = await fetchTimed(urlObj.toString(), { method: 'PUT', headers, body: text })
  if (!res.ok) throw new Error(`Storage answered HTTP ${res.status} (check bucket, keys, region and endpoint)`)
  return res
}
const testConn = async (conn) => {
  await assertConnAllowed(conn)
  const secret = decrypt(conn.secretEnc)
  if (conn.type === 'https') {
    const headers = { 'Content-Type': 'application/json' }
    if (secret) headers.Authorization = `Bearer ${secret}`
    const res = await fetchTimed(conn.url, { method: 'PUT', headers, body: JSON.stringify({ tool: 'mitigo-backup-ping', at: now(), message: 'Mitigo backup connection test' }) }, 15000)
    return res.ok ? { ok: true, message: `Endpoint accepted the test (HTTP ${res.status})` } : { ok: false, message: `Endpoint answered HTTP ${res.status}` }
  }
  if (conn.type === 'webdav') {
    const base = conn.url.replace(/\/+$/, '')
    const auth = 'Basic ' + Buffer.from(`${conn.username}:${secret}`).toString('base64')
    const url = base + '/' + (conn.prefix ? conn.prefix.split('/').map(encodeURIComponent).join('/') + '/' : '') + '.mitigo-ping.txt'
    const res = await fetchTimed(url, { method: 'PUT', headers: { Authorization: auth }, body: 'mitigo ping ' + now() }, 15000)
    void fetchTimed(url, { method: 'DELETE', headers: { Authorization: auth } }, 8000).catch(() => {})
    return res.ok ? { ok: true, message: `Folder accepted the test file (HTTP ${res.status}); note: your server must accept PUT/WebDAV` } : { ok: false, message: `WebDAV server answered HTTP ${res.status}` }
  }
  const urlObj = s3Url(conn, '')
  const headers = s3Sign(conn, 'HEAD', urlObj, sha256(''), {})
  const res = await fetchTimed(urlObj.toString(), { method: 'HEAD', headers }, 15000)
  if (res.ok) return { ok: true, message: 'Bucket reachable with these credentials' }
  if (res.status === 404) return { ok: false, message: 'Bucket not found - check the bucket name, region and endpoint' }
  if (res.status === 403) return { ok: false, message: 'Access denied (403) - check the access key, secret and bucket policy' }
  return { ok: false, message: `Storage answered HTTP ${res.status}` }
}

const buildBackupPayload = async (user, profile, conn, pids) => {
  const nameCache = {}
  const uname = async (id) => {
    if (!id) return null
    if (!(id in nameCache)) nameCache[id] = (await one(T('profiles').select('name,email').eq('id', id)))?.name || id
    return nameCache[id]
  }
  let fileBytesLeft = 20 * 1024 * 1024
  const projects = []
  for (const pid of pids) {
    const [proj, assets, reports, members, customRoles, invites, auditRows, apiKeyRows, hookRows] = await Promise.all([
      one(T('projects').select('*').eq('id', pid)),
      all(() => T('assets').select('*').eq('project_id', pid).order('created_at')),
      all(() => T('reports').select('*').eq('project_id', pid).order('created_at')),
      all(() => T('members').select('*').eq('project_id', pid)),
      all(() => T('custom_roles').select('*').eq('project_id', pid)),
      all(() => T('invites').select('*').eq('project_id', pid)),
      all(() => T('audit').select('*').eq('project_id', pid).order('created_at', { ascending: false })),
      q(T('api_keys').select('id,name,prefix,created_at,created_by,last_used_at').eq('project_id', pid)).catch(() => []),
      q(T('webhooks').select('id,url,events,created_by').eq('project_id', pid)).catch(() => [])
    ])
    if (!proj) continue
    const findings = []
    for (const r of reports) {
      const [hist, comments, files] = await Promise.all([
        q(T('report_history').select('*').eq('report_id', r.id).order('at')).catch(() => []),
        q(T('comments').select('*').eq('report_id', r.id).order('created_at')).catch(() => []),
        conn.includeFiles
          ? q(T('files').select('id,name,mime,size,b64,uploaded_by,created_at').eq('report_id', r.id)).catch(() => [])
          : q(T('files').select('id,name,mime,size,uploaded_by,created_at').eq('report_id', r.id)).catch(() => [])
      ])
      const pd = parseDetails(r.description)
      findings.push({
        id: r.id, refId: r.ref_id, seq: r.seq, title: r.title, assetId: r.asset_id, endpoint: r.endpoint,
        type: r.type, cwe: r.cwe, owasp: r.owasp, cve: r.cve, cvss: r.cvss, cvssVersion: r.cvss_version,
        cvssVector: r.cvss_vector, severity: r.severity, status: r.status, description: pd.clean, details: pd.details,
        impact: r.impact, steps: r.steps, poc: r.poc, remediation: r.remediation, refs: r.refs, tags: r.tags,
        reporterId: r.reporter_id, reporter: await uname(r.reporter_id), assigneeId: r.assignee_id, assignee: await uname(r.assignee_id),
        discoveryDate: r.discovery_date, dueDate: r.due_date, fix: r.fix, reval: r.reval,
        closedAt: r.closed_at, createdAt: r.created_at,
        history: hist.map(h => ({ status: h.status, who: h.who, at: h.at })),
        comments: comments.map(c => ({ id: c.id, who: c.who, by: null, text: c.text, at: c.created_at })),
        files: files.map(f => {
          const keep = conn.includeFiles && f.b64 && f.b64.length <= fileBytesLeft
          if (keep) fileBytesLeft -= f.b64.length
          return { id: f.id, name: f.name, mime: f.mime, size: f.size, uploadedBy: f.uploaded_by, at: f.created_at, ...(keep ? { b64: f.b64 } : { omitted: true }) }
        })
      })
      for (const c of findings.at(-1).comments) c.by = await uname(c.who)
    }
    projects.push({
      id: proj.id, name: proj.name, description: proj.description, prefix: proj.prefix, ownerId: proj.owner_id,
      rules: await rulesFor(pid),
      findings,
      assets: assets.map(a => ({ id: a.id, parentId: a.parent_id, name: a.name, type: a.type, url: a.url, env: a.env, ownerId: a.owner_id, criticality: a.criticality, stack: a.stack, scope: a.scope })),
      members: await Promise.all(members.map(async m => ({ id: m.id, userId: m.user_id, name: await uname(m.user_id), role: m.role, customRole: m.custom_role, status: m.status }))),
      roles: customRoles.map(c => ({ id: c.id, name: c.name, perms: c.perms })),
      invites: invites.map(i => ({ id: i.id, email: i.email, role: i.role, status: i.status, expiresAt: i.expires_at, invitedBy: i.invited_by })),
      audit: await Promise.all(auditRows.map(async a => ({ at: a.created_at, who: a.who, by: await uname(a.who), action: a.action, item: a.item }))),
      apiKeys: (apiKeyRows || []).map(k => ({ id: k.id, name: k.name, prefix: k.prefix, createdAt: k.created_at, lastUsedAt: k.last_used_at, createdBy: k.created_by })),
      webhooks: (hookRows || []).map(w => ({ id: w.id, url: w.url, events: w.events, format: normalizeWebhookFormat(w.format), hasSigningSecret: !!w.signing_secret_enc, createdBy: w.created_by }))
    })
  }
  const myNotifications = await q(T('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100)).catch(() => [])
  return {
    tool: 'mitigo-backup', version: 1, exportedAt: now(),
    exportedBy: { id: user.id, email: profile.email, name: profile.name },
    destination: { name: conn.name, type: conn.type },
    note: 'Asset credential notes, invite tokens and API key hashes are excluded. File contents (b64) are included up to a 20 MB total cap; anything past it is listed with omitted:true.',
    projects,
    myNotifications: (myNotifications || []).map(n => ({ text: n.text, reportId: n.report_id, kind: n.kind, read: n.read, at: n.created_at }))
  }
}

on('GET', '/api/me/connections', async ({ user }) => ({ connections: (await loadConns(user.id)).map(maskConnection) }))
on('POST', '/api/me/connections', async ({ user, body }) => {
  const conn = await connInput(body, null)
  const list = await loadConns(user.id)
  list.push(conn)
  await saveConns(user.id, list)
  await audit(null, user.id, 'Added backup destination ' + conn.name, 'Backups')
  return { ok: true, connection: maskConnection(conn) }
})
on('PATCH', '/api/me/connections/:id', async ({ user, params, body }) => {
  const { list, conn } = await findConn(user.id, params.id)
  const next = await connInput(body, conn)
  await saveConns(user.id, list.map(c => c.id === conn.id ? next : c))
  return { ok: true, connection: maskConnection(next) }
})
on('DELETE', '/api/me/connections/:id', async ({ user, params }) => {
  const { list, conn } = await findConn(user.id, params.id)
  await saveConns(user.id, list.filter(c => c.id !== conn.id))
  await audit(null, user.id, 'Removed backup destination ' + conn.name, 'Backups')
  return { ok: true }
})
on('POST', '/api/me/connections/:id/test', async ({ user, params }) => {
  const { list, conn } = await findConn(user.id, params.id)
  const started = Date.now()
  let out
  try { out = await testConn(conn) } catch (e) { out = { ok: false, message: e.message || 'Connection failed' } }
  await updateConn(user.id, list, conn, { lastTestAt: now(), lastStatus: out.ok ? 'OK (test)' : 'Test failed', lastError: out.ok ? '' : out.message })
  return { ok: out.ok, message: out.message, latencyMs: Date.now() - started }
})
on('POST', '/api/me/connections/:id/run', async ({ user, profile, params, body }) => {
  const { list, conn } = await findConn(user.id, params.id)
  const mine = await q(T('members').select('project_id').eq('user_id', user.id).eq('status', 'active'))
  const minePids = [...new Set(mine.map(m => m.project_id))]
  const wanted = Array.isArray(body.projectIds) && body.projectIds.length ? body.projectIds.filter(p => minePids.includes(p)) : minePids
  const pids = []
  for (const pid of wanted) if ((await permsOf(pid, user.id)).includes('export')) pids.push(pid)
  if (!pids.length) return { ok: false, message: 'Nothing to back up: pick at least one project where your role has the Export permission' }
  try {
    const payload = await buildBackupPayload(user, profile, conn, pids)
    const text = conn.passphraseEnc ? encryptBackupPayload(JSON.stringify(payload), decrypt(conn.passphraseEnc)) : JSON.stringify(payload)
    const stamp = now().slice(0, 19).replace(/[:T]/g, '-')
    await deliverBackup(conn, `mitigo-backup-${stamp}.json`, text)
    await updateConn(user.id, list, conn, { lastRunAt: now(), lastStatus: 'OK', lastError: '' })
    for (const pid of pids) await audit(pid, user.id, 'Backup sent to ' + conn.name, 'Backup')
    return { ok: true, message: `Backup sent to ${conn.name} - ${(text.length / 1024).toFixed(0)} KB, ${pids.length} project(s)${conn.passphraseEnc ? ', payload encrypted with your passphrase' : ''}`, bytes: text.length, projects: pids }
  } catch (e) {
    const msg = e.name === 'AbortError' ? 'Destination timed out' : (e.message || 'Backup failed')
    await updateConn(user.id, list, conn, { lastRunAt: now(), lastStatus: 'Failed', lastError: msg }).catch(() => {})
    return { ok: false, message: `Backup to ${conn.name} failed: ${msg}` }
  }
})





let kevCache = { at: 0, vulns: [] }
const fetchJson = async (url) => {
  const res = await httpJson(url, undefined, {}, 'GET')
  if (!res.ok) throw new Error(`upstream answered HTTP ${res.status}`)
  return res.json()
}
const cveLookup = async (rawId) => {
  const id = normCveId(rawId)
  if (!isCveId(id)) fail(400, 'Enter a CVE id like CVE-2024-3094')
  let vuln
  try { vuln = mapOsvVuln(await fetchJson(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`)) }
  catch (e) { fail(502, 'CVE lookup failed: ' + e.message) }
  if (!vuln) fail(404, 'No OSV record found for ' + id)
  let kev = null
  try {
    if (!kevCache.vulns.length || Date.now() - kevCache.at > 6 * 3600e3) {
      const cat = await fetchJson('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json')
      kevCache = { at: Date.now(), vulns: cat.vulnerabilities || [] }
    }
    kev = findKev({ vulnerabilities: kevCache.vulns }, id)
  } catch { }
  let epss = null
  try { epss = parseEpss(await fetchJson(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(id)}`)) } catch { }
  return { vuln, kev, epss }
}
on('GET', '/api/connectors/cve/:id', async ({ params }) => cveLookup(params.id))
on('GET', '/api/connectors/latest', async ({ url }) => {
  const n = Math.min(30, Math.max(1, Number(url?.searchParams.get('n')) || 20))
  const start = new Date(Date.now() - 7 * 864e5).toISOString()
  const end = new Date().toISOString()
  const q = `?lastModStartDate=${encodeURIComponent(start)}&lastModEndDate=${encodeURIComponent(end)}&resultsPerPage=${n}`
  let data
  try { data = await fetchJson('https://services.nvd.nist.gov/rest/json/cves/2.0' + q) }
  catch (e) { fail(502, 'NVD feed is unavailable right now (unauthenticated calls are rate-limited - try again in a minute): ' + e.message) }
  const items = (data.vulnerabilities || [])
    .map(v => mapNvdCve(v.cve))
    .filter(Boolean)
    .sort((a, b) => new Date(b.modified || b.published) - new Date(a.modified || a.published))
    .slice(0, n)
  return { items, total: data.totalResults ?? items.length, source: 'NVD', note: 'CVEs modified in the last 7 days (NVD, no API key).' }
})






const healthSamples = []
let healthLastProbe = 0
const probeHttp = async (url) => {
  const t0 = Date.now()
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 6000)
    const res = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'Mitigo-Health/1.0' } })
    clearTimeout(timer)
    return { ok: res.status < 500, ms: Date.now() - t0, status: res.status }
  } catch {
    return { ok: false, ms: Date.now() - t0, status: 0 }
  }
}
async function runHealthProbe() {
  const t0 = Date.now()
  let database = { ok: false, ms: 0, status: 0 }
  try {
    await q(T('projects').select('id').limit(1))
    database = { ok: true, ms: Date.now() - t0, status: 200 }
  } catch { }
  const [osv, nvd] = await Promise.all([
    probeHttp('https://api.osv.dev/v1/vulns/CVE-2024-3094'),
    probeHttp('https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=1'),
  ])
  const sample = { at: new Date().toISOString(), services: { database, osv, nvd } }
  healthSamples.push(sample)
  if (healthSamples.length > 120) healthSamples.splice(0, healthSamples.length - 120)
  healthLastProbe = Date.now()
  return sample
}
const healthView = () => {
  const services = {}
  for (const name of ['database', 'osv', 'nvd']) {
    const series = healthSamples.map(s => s.services[name]).filter(Boolean)
    const last = series[series.length - 1] || { ok: false, ms: 0, status: 0 }
    services[name] = {
      ok: last.ok, ms: last.ms,
      uptimePct: series.length ? Math.round((series.filter(s => s.ok).length / series.length) * 1000) / 10 : null,
      samples: series.slice(-30).map(s => ({ ok: s.ok, ms: s.ms, status: s.status || 0 })),
    }
  }
  return {
    status: Object.values(services).every(s => s.ok) ? 'operational' : 'degraded',
    at: healthSamples.length ? healthSamples[healthSamples.length - 1].at : null,
    services,
  }
}
on('GET', '/api/health', async ({ url }) => {
  if (!healthSamples.length || (url?.searchParams.get('probe') === '1' && Date.now() - healthLastProbe > 5000)) await runHealthProbe()
  return healthView()
})
on('GET', '/api/public/health', async () => {
  if (!healthSamples.length || Date.now() - healthLastProbe > 60000) {
    try { await runHealthProbe() } catch { }
  }
  const v = healthView()
  return {
    status: v.status, at: v.at,
    services: Object.fromEntries(Object.entries(v.services).map(([k, s]) => [k, { ok: s.ok, ms: s.ms, uptimePct: s.uptimePct }])),
  }
}, { public: true })

on('GET', '/api/public/projects', async ({ user }) => {
  const signedIn = !!user
  const memberPids = new Set(signedIn
    ? (await q(T('members').select('project_id').eq('user_id', user.id).eq('status', 'active'))).map(m => m.project_id)
    : [])
  const projects = await q(T('projects').select('*').order('created_at', { ascending: false }))
  const visible = []
  for (const p of projects) {
    if (memberPids.has(p.id)) continue
    const access = accessOf(await rulesFor(p.id))
    if (!canViewNonMember(access, { signedIn })) continue
    visible.push({ p, access })
  }
  if (!visible.length) return { projects: [] }
  const reps = await q(T('reports').select('project_id,status,severity').in('project_id', visible.map(v => v.p.id)))
  const counts = {}
  for (const r of reps) {
    const c = counts[r.project_id] || (counts[r.project_id] = { total: 0, open: 0, closed: 0, bySeverity: {} })
    c.total++
    if (CLOSED_SET.includes(r.status)) c.closed++; else c.open++
    c.bySeverity[r.severity] = (c.bySeverity[r.severity] || 0) + 1
  }
  return {
    projects: visible.map(({ p, access }) => ({
      id: p.id, name: p.name, description: p.description, prefix: p.prefix,
      visibility: access.visibility, confidentiality: access.confidentiality, guestAccess: access.guestAccess,
      createdAt: p.created_at, counts: counts[p.id] || { total: 0, open: 0, closed: 0, bySeverity: {} },
    })),
  }
}, { public: true })

on('GET', '/api/public/projects/:id', async ({ user, params }) => {
  const p = await one(T('projects').select('*').eq('id', params.id))
  if (!p) fail(404, 'Project not found')
  const access = accessOf(await rulesFor(p.id))
  const isMember = user ? !!(await memberOf(p.id, user.id)) : false
  
  if (!isMember && !canViewNonMember(access, { signedIn: !!user })) fail(404, 'Project not found')
  const [reps, members, assets, owner] = await Promise.all([
    q(T('reports').select('ref_id,title,severity,status,type,cve,cvss,created_at,closed_at').eq('project_id', p.id).order('created_at', { ascending: false })),
    q(T('members').select('user_id,role,custom_role').eq('project_id', p.id).eq('status', 'active')),
    q(T('assets').select('name,type,env,criticality').eq('project_id', p.id).order('created_at')),
    one(T('profiles').select('name').eq('id', p.owner_id)),
  ])
  const ids = [...new Set(members.map(m => m.user_id))]
  const names = ids.length ? Object.fromEntries((await q(T('profiles').select('id,name').in('id', ids))).map(u => [u.id, u.name])) : {}
  return {
    project: {
      id: p.id, name: p.name, description: p.description, prefix: p.prefix,
      visibility: access.visibility, confidentiality: access.confidentiality, guestAccess: access.guestAccess,
      ownerName: owner?.name || 'Unknown', createdAt: p.created_at,
    },
    reports: reps.map(r => publicReportSummary({ refId: r.ref_id, title: r.title, severity: r.severity, status: r.status, type: r.type, cve: r.cve, cvss: r.cvss, createdAt: r.created_at, closedAt: r.closed_at })),
    members: members.map(m => ({ name: names[m.user_id] || 'Unknown', role: m.role === 'custom' ? m.custom_role : m.role })),
    assets: assets.map(a => ({ name: a.name, type: a.type, env: a.env, criticality: a.criticality })),
  }
}, { public: true })



on('GET', '/api/public/stats', async ({ user }) => {
  const signedIn = !!user
  const memberPids = new Set(signedIn
    ? (await q(T('members').select('project_id').eq('user_id', user.id).eq('status', 'active'))).map(m => m.project_id)
    : [])
  const projects = await q(T('projects').select('id').order('created_at', { ascending: false }))
  const visibleIds = []
  for (const p of projects) {
    if (memberPids.has(p.id)) continue
    const access = accessOf(await rulesFor(p.id))
    if (!canViewNonMember(access, { signedIn })) continue
    visibleIds.push(p.id)
  }
  const bySeverity = {}, byStatus = {}
  let total = 0, open = 0, closed = 0
  if (visibleIds.length) {
    const reps = await q(T('reports').select('status,severity').in('project_id', visibleIds))
    for (const r of reps) {
      total++
      if (CLOSED_SET.includes(r.status)) closed++; else open++
      bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1
      byStatus[r.status] = (byStatus[r.status] || 0) + 1
    }
  }
  return { projects: visibleIds.length, reports: { total, open, closed }, bySeverity, byStatus, generatedAt: new Date().toISOString() }
}, { public: true })

on('GET', '/api/public/cve/:id', async ({ params }) => cveLookup(params.id), { public: true })

async function escalate(reports, rules, members) {
  const today = now().slice(0, 10)
  const nowMs = Date.now()
  const dueOf = (r) => {
    const rl = rules[r.project_id]
    const created = new Date(r.created_at).getTime()
    const sla = rl?.sla?.[r.severity] ?? 30
    return rl?.businessDaysSla ? addBusinessDays(created, sla) : created + sla * 864e5
  }
  const active = reports.filter(r => !CLOSED_SET.includes(r.status) && r.status !== 'Draft')
  const overdue = active.filter(r => rules[r.project_id]?.escalateOverdue && dueOf(r) < nowMs)
  const dueSoon = active.filter(r => {
    const rl = rules[r.project_id]
    if (!rl?.slaWarn || !(Number(rl.slaWarnDays) > 0)) return false
    const left = dueOf(r) - nowMs
    return left >= 0 && left <= rl.slaWarnDays * 864e5
  })
  
  const staleFixed = reports.filter(r => {
    const rl = rules[r.project_id]
    if (r.status !== 'Fixed' || !(Number(rl?.staleFixedWarnDays) > 0) || !r.fix?.at) return false
    return nowMs - new Date(r.fix.at).getTime() > rl.staleFixedWarnDays * 864e5
  })
  const candidates = [
    ...overdue.map(r => ({ r, warn: false })),
    ...dueSoon.map(r => ({ r, warn: true })),
    ...staleFixed.map(r => ({ r, warn: false, stale: true }))
  ]
  if (!candidates.length) return
  const fresh = await q(T('sla_log').upsert(candidates.map(({ r }) => ({ report_id: r.id, day: today })), { onConflict: 'report_id,day', ignoreDuplicates: true }).select())
  const ids = new Set(fresh.map(x => x.report_id))
  await notifyMany(candidates.filter(({ r }) => ids.has(r.id)).flatMap(({ r, warn, stale }) => {
    const sla = rules[r.project_id].sla[r.severity] ?? 30
    const managers = members.filter(m => m.project_id === r.project_id && m.status === 'active' && MANAGER_ROLES.includes(m.role))
    if (stale) {
      const days = Math.floor((nowMs - new Date(r.fix.at).getTime()) / 864e5)
      const text = `${r.ref_id} was marked fixed ${days} day(s) ago and is still waiting for retest`
      return [
        { userId: r.reporter_id, text, reportId: r.id, kind: 'sla' },
        ...(r.assignee_id && r.assignee_id !== r.reporter_id ? [{ userId: r.assignee_id, text, reportId: r.id, kind: 'sla' }] : [])
      ]
    }
    const text = warn
      ? `SLA due soon: ${r.ref_id} (${r.severity}) is due in ${Math.max(0, Math.ceil((dueOf(r) - nowMs) / 864e5))} day(s)`
      : `SLA overdue: ${r.ref_id} is past its ${sla}-day ${r.severity} SLA`
    return [
      ...managers.map(m => ({ userId: m.user_id, text, reportId: r.id, kind: 'sla' })),
      { userId: r.assignee_id, text: warn ? `SLA warning: ${r.ref_id} is due soon` : `SLA warning: ${r.ref_id} is overdue`, reportId: r.id, kind: 'sla' }
    ]
  }))
  for (const pid of [...new Set(candidates.filter(({ r }) => ids.has(r.id)).map(({ r }) => r.project_id))]) {
    const refs = candidates.filter(({ r }) => ids.has(r.id) && r.project_id === pid).map(({ r, warn }) => ({ refId: r.ref_id, severity: r.severity, dueSoon: warn }))
    void fireWebhooks(pid, 'sla breach', { findings: refs })
  }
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
  
  
  
  const permsByPid = {}
  for (const m of mine) permsByPid[m.project_id] = m.role === 'custom'
    ? customRoles.find(c => c.project_id === m.project_id && c.name === m.custom_role)?.perms || []
    : ROLE_PERMS[m.role] || []
  const managePids = mine.filter(m => permsByPid[m.project_id].includes('manage_members') || permsByPid[m.project_id].includes('manage_integrations')).map(m => m.project_id)

  const [profiles, invites, myInvites, auditRows, notifications, apiKeys, watchedRows] = await Promise.all([
    q(T('profiles').select('*').in('id', userIds)),
    managePids.length ? q(T('invites').select('*').in('project_id', managePids).eq('status', 'pending')) : [],
    q(T('invites').select('*').eq('email', user.email || '').eq('status', 'pending')),
    pids.length ? q(T('audit').select('*').in('project_id', pids).order('created_at', { ascending: false }).limit(300)) : [],
    q(T('notifications').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100)),
    managePids.length ? q(T('api_keys').select('id,project_id,name,prefix,created_at,last_used_at').in('project_id', managePids)) : [],
    q(T('report_watchers').select('report_id').eq('user_id', user.id)).catch(() => [])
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
    
    
    assets: assets.map(a => ({ id: a.id, projectId: a.project_id, parentId: a.parent_id, name: a.name, type: a.type, url: a.url, env: a.env, ownerId: a.owner_id, criticality: a.criticality, stack: a.stack, scope: a.scope, creds: permsByPid[a.project_id]?.includes('manage_assets') ? decrypt(a.creds) : '' })),
    reports: reports.map(r => { const pd = parseDetails(r.description); return {
      id: r.id, refId: r.ref_id, seq: r.seq, projectId: r.project_id, title: r.title, assetId: r.asset_id,
      endpoint: r.endpoint, type: r.type, cwe: r.cwe, owasp: r.owasp, cve: r.cve, cvss: r.cvss,
      cvssVersion: r.cvss_version, cvssVector: r.cvss_vector, severity: r.severity, status: r.status,
      description: pd.clean, details: pd.details, impact: r.impact, steps: r.steps, poc: r.poc, remediation: r.remediation,
      refs: r.refs, tags: r.tags, reporterId: r.reporter_id, assigneeId: r.assignee_id,
      discoveryDate: r.discovery_date, dueDate: r.due_date, fix: r.fix, reval: r.reval,
      closedAt: r.closed_at, createdAt: r.created_at,
      history: hist.filter(h => h.report_id === r.id).map(h => ({ status: h.status, who: h.who, at: h.at })),
      comments: comments.filter(c => c.report_id === r.id).map(c => ({ id: c.id, who: c.who, text: c.text, at: c.created_at, reactions: normalizeReactions(c.reactions) })),
      files: files.filter(f => f.report_id === r.id).map(f => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, uploadedBy: f.uploaded_by, at: f.created_at }))
    } }),
    rules,
    roles: Object.fromEntries(pids.map(pid => [pid, customRoles.filter(c => c.project_id === pid).map(c => ({ id: c.id, name: c.name, perms: c.perms }))])),
    invites: invites.map(invite).concat(myInvites.map(i => ({ ...invite(i), forMe: true }))),
    
    
    audit: auditRows.filter(a => permsByPid[a.project_id]?.includes('view_audit') || permsByPid[a.project_id]?.includes('export')).map(a => ({ id: a.id, at: a.created_at, who: a.who, action: a.action, item: a.item, projectId: a.project_id })),
    notifications: notifications.map(n => ({ id: n.id, userId: n.user_id, text: n.text, reportId: n.report_id, kind: n.kind, read: n.read, at: n.created_at })),
    watchedIds: (watchedRows || []).map(w => w.report_id),
    apiKeys,
    
    
    webhooks: webhooks.filter(w => managePids.includes(w.project_id)).map(w => ({ id: w.id, url: w.url, events: w.events, format: normalizeWebhookFormat(w.format), hasSigningSecret: !!w.signing_secret_enc, projectId: w.project_id }))
  }
})





const rateWindowMs = 60000
const rateBuckets = new Map()
const rateHit = (key, limit) => {
  const nowMs = Date.now()
  const arr = (rateBuckets.get(key) || []).filter(t => nowMs - t < rateWindowMs)
  arr.push(nowMs)
  rateBuckets.set(key, arr)
  if (rateBuckets.size > 10000) for (const [k, v] of rateBuckets) if (!v.length || nowMs - v[v.length - 1] > rateWindowMs) rateBuckets.delete(k)
  return arr.length > limit
}

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
})

export async function handleApi(request) {
  try {
    const urlObj = new URL(request.url)
    const path = urlObj.pathname.replace(/\/$/, '')
    let params
    const route = routes.find(r => r.method === request.method && (params = r.regex.exec(path)))
    if (!route) return json({ error: 'Not found' }, 404)

    const token = (request.headers.get('authorization') || '').replace(/^Bearer /, '')
    
    
    
    
    
    
    let authUser = null, keyProject = null, keyProfile = null, authFailed = null
    if (!token) authFailed = json({ error: 'Sign in required' }, 401)
    else if (token.startsWith('mtg_')) {
      const key = await one(T('api_keys').select('*').eq('token_hash', sha256(token)))
      if (!key) authFailed = json({ error: 'Invalid API key' }, 401)
      else if ((await rulesFor(key.project_id)).allowApiKeys === false) authFailed = json({ error: 'API keys are disabled for this project' }, 403)
      else {
        keyProfile = await one(T('profiles').select('*').eq('id', key.created_by))
        if (!keyProfile) authFailed = json({ error: 'Invalid API key' }, 401)
        else {
          authUser = { id: key.created_by, email: keyProfile.email }; keyProject = key.project_id
          const lastUsedMs = key.last_used_at ? new Date(key.last_used_at).getTime() : 0
          if (!lastUsedMs || Date.now() - lastUsedMs > 300000) void q(T('api_keys').update({ last_used_at: now() }).eq('id', key.id)).catch(() => {})
        }
      }
    } else {
      const { data, error } = await supabaseAdmin.auth.getUser(token)
      if (error || !data.user) authFailed = json({ error: 'Sign in required' }, 401)
      else authUser = data.user
    }
    if (authFailed) {
      if (!route.public) return authFailed
      authUser = null; keyProject = null; keyProfile = null
    }

    let body = {}
    if (['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      const text = await request.text()
      if (text.length > 4_000_000) return json({ error: 'Request is too large' }, 413)
      try { body = JSON.parse(text || '{}') || {} } catch { return json({ error: 'Invalid request' }, 400) }
    }
    const profile = keyProfile || (authUser ? await ensureProfile(authUser) : null)

    const ip = request.headers.get('cf-connecting-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'
    const who = authUser?.id ? 'u:' + authUser.id : 'ip:' + ip
    const limited =
      (path === '/api/invites/accept' && rateHit('invite:' + ip, 10)) ||
      (request.method === 'POST' && (path.endsWith('/test') || path.endsWith('/run')) && rateHit('test:' + who, 20)) ||
      (path.startsWith('/api/connectors/') && rateHit('cve:' + ip, 120)) ||
      (path === '/api/health' && rateHit('health:' + who, 30)) ||
      (route.public && rateHit('pub:' + ip, 300))
    if (limited) return json({ error: 'Too many requests - wait a minute and try again' }, 429)
    const params_ = Object.fromEntries(Object.entries(params.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]))

    const projectOfRef = async (ref) =>
      (await one(T('reports').select('project_id').eq('id', ref)))?.project_id ||
      (await one(T('reports').select('project_id').eq('ref_id', ref)))?.project_id || null
    const projectOfId = async (table, id) => (await one(T(table).select('project_id').eq('id', id)))?.project_id || null

    
    if (keyProject) {
      if (path === '/api/state' || path === '/api/me' || path.startsWith('/api/me/') || path.startsWith('/api/auth/'))
        return json({ error: 'API keys cannot use account endpoints - use the project endpoints' }, 403)
      let targetPid = params_.pid || null
      if (!targetPid && params_.ref) targetPid = await projectOfRef(params_.ref)
      if (!targetPid && params_.id && path.startsWith('/api/files/')) targetPid = await projectOfId('files', params_.id)
      if (!targetPid && params_.id && path.startsWith('/api/members/')) targetPid = await projectOfId('members', params_.id)
      if (!targetPid && params_.id && path.startsWith('/api/keys/')) targetPid = await projectOfId('api_keys', params_.id)
      if (!targetPid && params_.id && path.startsWith('/api/webhooks/')) targetPid = await projectOfId('webhooks', params_.id)
      if (!targetPid && params_.id && path.startsWith('/api/assets/')) targetPid = await projectOfId('assets', params_.id)
      if (!targetPid && path === '/api/webhooks' && request.method === 'POST') targetPid = String(body.projectId || '') || null
      if (targetPid && targetPid !== keyProject) return json({ error: 'This API key belongs to a different project' }, 403)
    }

    
    
    if (['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      let apid = (params_.pid && /(assets|reports)$/.test(path)) ? params_.pid : null
      if (!apid && params_.ref) apid = await projectOfRef(params_.ref)
      if (!apid && params_.id && path.startsWith('/api/files/')) apid = await projectOfId('files', params_.id)
      if (!apid && params_.id && path.startsWith('/api/assets/')) apid = await projectOfId('assets', params_.id)
      if (apid && (await rulesFor(apid)).admin?.archived)
        return json({ error: 'This project is archived - a manager can unarchive it in Project settings' }, 403)
    }

    const out = await route.handler({ user: authUser, profile, token, params: params_, body, url: urlObj })
    return out instanceof Response ? out : json(out)
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error('API error', request.method, e?.code || '', e?.message)
    return json({ error: 'Server error - please try again' }, 500)
  }
}
