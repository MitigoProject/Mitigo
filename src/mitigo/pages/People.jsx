import { SecurityCard, AccountsCard } from '../account.jsx'
import React, { useState } from 'react'
import { useApp, PERMS, PERM_LABELS } from '../store.jsx'
import { Card, Grid, Btn, Head, F, TA, Sel, Table, SevPill, StPill, List, ChkOne, download, Empty, Modal, Avatar } from '../comps.jsx'
import { fileToB64 } from '../api.js'
import { Denied, NotFound } from './Work.jsx'

export function Members({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const proj = ctx.projectOf(pid)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('Developer')
  const [rn, setRn] = useState('')
  const [rp, setRp] = useState(['view'])
  if (!proj) return <NotFound />
  if (!ctx.can('manage_members', pid)) return <Denied />
  const members = ctx.projectMembers(pid)
  const customRoles = ctx.roles[pid] || []
  const pending = ctx.invites.filter(i => i.projectId === pid && i.status === 'pending')
  return (
    <>
      <Head title="Members and roles" actions={<Btn onClick={() => ctx.nav('overview/' + pid)}>{proj.name}</Btn>} />
      <Grid>
        <Card title="Team" className="wide">
          <Table cols={['Name', 'Email', 'Role', 'Actions']}
            rows={members.map(m => {
              const roleVal = m.role === 'custom' ? 'custom|' + (m.customRole || 'custom') : m.role
              return [
                <span key="n" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Avatar u={ctx.userByName(m.userId)} /> {ctx.userByName(m.userId).name}</span>,
                ctx.userByName(m.userId).email,
                <select key="r" value={roleVal} style={{ width: 190 }} onChange={e => {
                  const v = e.target.value
                  if (v.startsWith('custom|')) ctx.changeRole(pid, m.id, 'custom', v.split('|')[1])
                  else ctx.changeRole(pid, m.id, v)
                }}>
                  {['Owner', 'Project Manager', 'Pentester', 'Developer', 'Viewer'].map(r => <option key={r}>{r}</option>)}
                  {customRoles.map(cr => <option key={cr.id} value={'custom|' + cr.name}>{cr.name} (custom)</option>)}
                </select>,
                <span key="a" className="row">
                  <Btn className="danger" onClick={() => { if (confirm('Remove ' + ctx.userByName(m.userId).name + ' from ' + proj.name + '?')) ctx.removeMember(pid, m.id) }}>Remove</Btn>
                </span>
              ]
            })} />
        </Card>
        <Card title="Invite member">
          <F label="Email" value={email} onChange={setEmail} placeholder="dev@company.com" />
          <Sel label="Role at invite time" value={role} onChange={setRole} options={['Developer', 'Pentester', 'Viewer', 'Project Manager', ...customRoles.map(c => c.name)]} />
          <div className="row">
            <Btn kind="pri" onClick={() => { ctx.inviteMember(pid, email, role); setEmail('') }}>Create invite</Btn>
            <Btn onClick={() => ctx.copyInviteLink(pid, email)}>Copy link for last invite</Btn>
          </div>
          <p className="m" style={{ marginTop: 8, fontSize: 12 }}>
            Invites expire in 7 days. The invitee signs up/signs in with that email and opens the link (no SMTP in this deployment — share the link directly).
          </p>
          {!!pending.length && (
            <>
              <hr className="sep" />
              <Table cols={['Email', 'Role', 'Expires', 'Link']}
                rows={pending.map(i => [i.email, i.role, new Date(i.expiresAt).toLocaleDateString('en-GB'),
                  <Btn key="b" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/invite/${i.token}`); ctx.say('Link copied') }}>Copy</Btn>])} />
            </>
          )}
        </Card>
        <Card title="Create custom role">
          <F label="Role name" value={rn} onChange={setRn} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 12 }}>
            {PERMS.map(p => <ChkOne key={p} label={PERM_LABELS[p]} checked={rp.includes(p)} onChange={on => setRp(rp.includes(p) ? rp.filter(x => x !== p) : [...rp, p])} />)}
          </div>
          <Btn kind="pri" onClick={() => { ctx.createCustomRole(pid, { name: rn, perms: rp }); setRn(''); setRp(['view']) }}>Save role</Btn>
          {!!customRoles.length && <p className="m" style={{ marginTop: 8, fontSize: 12 }}>Existing: {customRoles.map(c => c.name).join(', ')}</p>}
        </Card>
      </Grid>
    </>
  )
}

export function Rules({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const [rules, setRules] = useState(() => structuredClone(ctx.rulesFor(pid)))
  if (!ctx.projectOf(pid)) return <NotFound />
  if (!ctx.can('edit_rules', pid)) return <Denied />
  const set = (k) => (v) => setRules(o => ({ ...o, [k]: v }))
  const setSla = (s) => (v) => setRules(o => ({ ...o, sla: { ...o.sla, [s]: Number(v) || 0 } }))
  return (
    <>
      <Head title="Reporting and closure rules" actions={<Btn onClick={() => ctx.nav('overview/' + pid)}>{ctx.projectOf(pid).name}</Btn>} />
      <Grid>
        <Card title="SLA days">
          {['Critical', 'High', 'Medium', 'Low'].map(s => (
            <F key={s} label={s} type="number" value={rules.sla[s]} onChange={setSla(s)} />
          ))}
          <Sel label="Severity scheme" value={rules.scheme} onChange={set('scheme')} options={['CVSS 4.0', 'CVSS 3.1']} />
        </Card>
        <Card title="Reporting">
          <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
            {['Title required', 'Impact required', 'Steps required', 'PoC required', 'Remediation required'].map(req => (
              <ChkOne key={req} label={req} checked={rules.required.includes(req)}
                onChange={on => setRules(o => ({ ...o, required: on ? [...o.required, req] : o.required.filter(x => x !== req) }))} />
            ))}
          </div>
          <Sel label="Who can report" value={rules.whoCanReport} onChange={set('whoCanReport')} options={['Pentesters', 'Any member']} />
          <Sel label="Auto-assign" value={rules.autoAssign} onChange={set('autoAssign')} options={['Asset owner', 'Manual']} />
          <Sel label="Revalidation requests" value={rules.revalWho} onChange={set('revalWho')} options={['Any member', 'Developers only']} />
          <F label="Revalidation cooldown (days)" type="number" value={rules.revalCooldownDays} onChange={v => setRules(o => ({ ...o, revalCooldownDays: Number(v) || 0 }))} />
        </Card>
        <Card title="Closure">
          <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
            <ChkOne label="Retest is mandatory" checked={rules.retestMandatory} onChange={v => setRules(o => ({ ...o, retestMandatory: v }))} />
            <ChkOne label="Commit or PR link required" checked={rules.commitRequired} onChange={v => setRules(o => ({ ...o, commitRequired: v }))} />
            <ChkOne label="Retest evidence required" checked={rules.evidenceRequired} onChange={v => setRules(o => ({ ...o, evidenceRequired: v }))} />
            <ChkOne label="Escalate overdue items" checked={rules.escalateOverdue} onChange={v => setRules(o => ({ ...o, escalateOverdue: v }))} />
            <ChkOne label="Notify on status change" checked={rules.notifyStatus} onChange={v => setRules(o => ({ ...o, notifyStatus: v }))} />
          </div>
          <Sel label="Who can approve closure" value={rules.approveBy} onChange={set('approveBy')} options={['Project Manager', 'Owner', 'Pentester']} />
        </Card>
      </Grid>
      <Btn kind="pri" onClick={() => ctx.saveRules(pid, rules)}>Save rules</Btn>
      <p className="m" style={{ marginTop: 10, fontSize: 12.5 }}>
        The API server enforces these on every request: required fields at submit, retest before closure, evidence before pass, SLA escalation, cooldowns.
      </p>
    </>
  )
}

export function Queue({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  if (!ctx.projectOf(pid)) return <NotFound />
  if (!ctx.can('view', pid)) return <Denied />
  const revalQ = ctx.reportsIn(pid).filter(r => r.status === 'Revalidation Requested')
  const closureQ = ctx.reportsIn(pid).filter(r => r.status === 'Closure Requested')
  return (
    <>
      <Head title="Retest and approvals" actions={<Btn onClick={() => ctx.nav('reports/' + pid)}>Reports</Btn>} />
      <Grid>
        <Card title="Revalidation requests" className="wide">
          {revalQ.length === 0 ? <p className="m">Queue is clear — nothing waiting for retest.</p> :
            <Table cols={['Report', 'Title', 'Requested by', 'Reason', 'Waiting']}
              rows={revalQ.map(r => [r.refId, r.title, ctx.userByName(r.reval?.by || r.assigneeId).name, r.reval?.reason || '—', <TimeAgo key="t" iso={r.reval?.at || r.history.at(-1)?.at} />])}
              onRow={(x) => ctx.nav('report/' + x[0])} />}
        </Card>
        <Card title="Closure approvals" className="wide">
          {closureQ.length === 0 ? <p className="m">No closure requests waiting.</p> :
            <Table cols={['Report', 'Title', 'Requested by', 'Waiting']}
              rows={closureQ.map(r => [r.refId, r.title, ctx.userByName(r.assigneeId).name, <TimeAgo key="t" iso={r.history.at(-1)?.at} />])}
              onRow={(x) => ctx.nav('report/' + x[0])} />}
        </Card>
      </Grid>
    </>
  )
}
const TimeAgo = ({ iso }) => <span className="m">{iso ? Math.max(1, Math.round((Date.now() - new Date(iso)) / 36e5)) + ' hours ago' : '—'}</span>

export function Export({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const proj = ctx.projectOf(pid)
  const [which, setWhich] = useState('All')
  const [summary, setSummary] = useState('')
  const [scope, setScope] = useState('')
  const [methodology, setMethodology] = useState('')
  if (!proj) return <NotFound />
  if (!ctx.can('export', pid)) return <Denied />
  let rs = ctx.reportsIn(pid)
  if (which === 'Open only') rs = rs.filter(r => !['Closed', 'Risk Accepted', 'Duplicate', 'False Positive'].includes(r.status))
  if (which === 'Closed only') rs = rs.filter(r => r.status === 'Closed')
  const csvRows = () => [['ref', 'title', 'severity', 'status', 'asset', 'assignee'].join(',')].concat(
    rs.map(r => [r.refId, '"' + r.title.replaceAll('"', '""') + '"', r.severity, r.status, ctx.assetName(r.assetId), ctx.userByName(r.assigneeId || 'u0').name].join(','))
  ).join('\n')
  const docHtml = () => `<!doctype html><html><head><meta charset="utf-8"><title>${proj.name} pentest report</title>
<style>body{font:13px/1.6 -apple-system,Segoe UI,sans-serif;color:#111}h1{font-size:24px}h2{margin-top:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px 8px;font-size:12px}th{background:#eee}</style></head>
<body><h1>${proj.name} pentest report</h1><p>${summary}</p><h2>Scope</h2><p>${scope}</p><h2>Methodology</h2><p>${methodology}</p>
<h2>Findings (${rs.length})</h2><table><tr><th>ID</th><th>Title</th><th>Severity</th><th>Status</th><th>Asset</th></tr>
${rs.map(r => `<tr><td>${r.refId}</td><td>${r.title}</td><td>${r.severity}</td><td>${r.status}</td><td>${ctx.assetName(r.assetId)}</td></tr>`).join('')}</table></body></html>`
  return (
    <>
      <Head title="Project report" actions={
        <>
          <Btn kind="pri" onClick={() => window.print()}>Download PDF</Btn>
          <Btn onClick={() => download(proj.name.toLowerCase().replace(/\s+/g, '-') + '-pentest-report.doc', docHtml(), 'application/vnd.ms-word')}>DOCX</Btn>
          <Btn onClick={() => { download(proj.name.toLowerCase().replace(/\s+/g, '-') + '-findings.csv', csvRows(), 'text/csv'); ctx.say('CSV downloaded') }}>CSV</Btn>
          <Btn onClick={() => { download(proj.name.toLowerCase().replace(/\s+/g, '-') + '-findings.json', JSON.stringify(rs, null, 2), 'application/json'); ctx.say('JSON downloaded') }}>JSON</Btn>
        </>
      } />
      <Grid>
        <Card title="Build">
          <Sel label="Findings" value={which} onChange={setWhich} options={['All', 'Open only', 'Closed only']} />
          <TA label="Executive summary" value={summary} onChange={setSummary} />
          <TA label="Scope" value={scope} onChange={setScope} />
          <TA label="Methodology" value={methodology} onChange={setMethodology} />
        </Card>
        <Card title="Preview">
          <h2 style={{ marginBottom: 6 }}>{proj.name} pentest report</h2>
          <p className="m" style={{ marginBottom: 10 }}>Summary, scope, methodology, findings ({rs.length})</p>
          <Table cols={['ID', 'Title', 'Severity', 'Status']} rows={rs.map(r => [r.refId, r.title, <SevPill key="s" sev={r.severity} />, <StPill key="st" status={r.status} />])} />
        </Card>
      </Grid>
    </>
  )
}

export function Audit({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const [q, setQ] = useState('')
  if (!ctx.projectOf(pid)) return <NotFound />
  if (!ctx.can('view', pid)) return <Denied />
  let entries = ctx.audit.filter(a => a.projectId === pid)
  if (q) {
    const s = q.toLowerCase()
    entries = entries.filter(a => ctx.userByName(a.who).name.toLowerCase().includes(s) || a.action.toLowerCase().includes(s) || String(a.item).toLowerCase().includes(s))
  }
  return (
    <>
      <Head title="Audit log" actions={<Btn onClick={() => { download('mitigo-audit.csv', entries.map(a => [a.at, ctx.userByName(a.who).name, a.action, a.item].join(',')).join('\n'), 'text/csv'); ctx.say('Audit CSV downloaded') }}>Export CSV</Btn>} />
      <Grid>
        <Card className="wide">
          <F label="Filter by member, report or action" value={q} onChange={setQ} />
          <Table cols={['When', 'Who', 'Action', 'Item']}
            rows={entries.slice(0, 60).map(a => [
              new Date(a.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
              ctx.userByName(a.who).name, a.action, a.item
            ])} />
        </Card>
      </Grid>
    </>
  )
}

export function Notifications() {
  const ctx = useApp()
  const mine = ctx.notifications.filter(n => n.userId === ctx.user.id)
  return (
    <>
      <Head title="Notifications" actions={<Btn onClick={() => ctx.markAllRead()}>Mark all read</Btn>} />
      <Grid>
        <Card className="wide">
          {mine.length === 0 ? <p className="m">Nothing here yet — activity on your projects will appear.</p> :
            <Table cols={['Event', 'Report', 'When', 'Read']}
              rows={mine.map(n => [n.text, n.reportId ? (ctx.reports.find(r => r.id === n.reportId)?.refId || '—') : '—',
                <TimeAgo key="t" iso={n.at} />, n.read ? 'yes' : 'NEW'])}
              onRow={(x) => {
                const n = mine[mine.findIndex(m => m.text === x[0])]
                if (n) {
                  ctx.markRead(n.id)
                  const rep = ctx.reports.find(r => r.id === n.reportId)
                  if (rep) ctx.nav('report/' + rep.refId)
                }
              }} />}
        </Card>
      </Grid>
    </>
  )
}

export function Profile() {
  const ctx = useApp()
  const u = ctx.user
  const [form, setForm] = useState({ name: u.name, jobRole: u.jobRole, org: u.org, tz: u.tz, skills: u.skills })
  const [avatarData, setAvatarData] = useState(null)
  const set = (k) => (v) => setForm(o => ({ ...o, [k]: v }))
  const mine = ctx.reports.filter(r => r.reporterId === u.id).length
  const closed = ctx.reports.filter(r => r.closedAt && r.assigneeId === u.id).length
  const onAvatar = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (file.size > 300000) return ctx.say('Avatar must be under 300 KB', true)
    setAvatarData(await fileToB64(file))
  }
  const save = async () => {
    await ctx.updateProfile({ ...form, ...(avatarData ? { avatar: avatarData } : {}) })
    setAvatarData(null)
  }
  return (
    <>
      <Head title="Profile" actions={<Btn kind="pri" onClick={save}>Save profile</Btn>} />
      <Grid>
        <Card title="About you">
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 14 }}>
            {avatarData ? <img src={avatarData} alt="avatar" style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover' }} />
              : <Avatar u={u} big />}
            <input type="file" accept="image/*" onChange={onAvatar} style={{ width: 'auto' }} />
          </div>
          <F label="Name" value={form.name} onChange={set('name')} />
          <Sel label="Job role" value={form.jobRole} onChange={set('jobRole')} options={['Pentester', 'Developer', 'Project Manager', 'QA', 'Other']} />
          <F label="Organization" value={form.org} onChange={set('org')} />
          <F label="Timezone" value={form.tz} onChange={set('tz')} />
          <F label="Skills" value={form.skills} onChange={set('skills')} />
        </Card>
        <Card title="Your work">
          <List items={[`Projects: ${ctx.projects.length}`, `Reports filed: ${mine}`, `Items closed: ${closed}`]} />
          <Btn onClick={() => ctx.nav('settings')}>Settings</Btn>
        </Card>
      </Grid>
    </>
  )
}

export function Settings() {
  const ctx = useApp()
  const [keyName, setKeyName] = useState('')
  const [hookUrl, setHookUrl] = useState('')
  const [newKey, setNewKey] = useState(null)
  const [showApi, setShowApi] = useState(false)
  const pid = ctx.projects[0]?.id
  return (
    <>
      <Head title="Settings" />
      <Grid>
        <Card title="Notifications">
          <div style={{ display: 'grid', gap: 6 }}>
            <ChkOne label="In-app notifications" checked={!!ctx.user.prefs.inapp} onChange={v => ctx.setPrefs({ inapp: v })} />
            <ChkOne label="Mentions" checked={!!ctx.user.prefs.mentions} onChange={v => ctx.setPrefs({ mentions: v })} />
            <ChkOne label="Assignments" checked={!!ctx.user.prefs.assignments} onChange={v => ctx.setPrefs({ assignments: v })} />
            <ChkOne label="SLA warnings" checked={!!ctx.user.prefs.sla} onChange={v => ctx.setPrefs({ sla: v })} />
          </div>
        </Card>
        <Card title="Appearance">
          <Sel label="Theme" value={ctx.theme} onChange={ctx.setTheme} options={['Dark', 'Light', 'System']} />
        </Card>
        <SecurityCard />
        <AccountsCard />
        <Card title="API keys">
          <F label="Key name" value={keyName} onChange={setKeyName} />
          <div className="row" style={{ marginBottom: 12 }}>
            <Btn onClick={async () => { const t = await ctx.createApiKey(pid, keyName); if (t) { setNewKey(t); setKeyName('') } }}>Create API key</Btn>
            <Btn onClick={() => setShowApi(true)}>API docs</Btn>
          </div>
          {newKey && <p style={{ color: 'var(--lime)', fontSize: 13, marginBottom: 10 }}>Copy now, shown once: <code>{newKey}</code></p>}
          {!!ctx.apiKeys.length && <Table cols={['Name', 'Key', 'Created', '']}
            rows={ctx.apiKeys.map(k => [k.name, <code key="c">{k.prefix}…</code>, new Date(k.createdAt).toLocaleDateString('en-GB'),
              <Btn key="b" className="danger" onClick={() => ctx.revokeApiKey(k.id)}>Revoke</Btn>])} />}
          <hr className="sep" />
          <F label="Webhook URL" value={hookUrl} onChange={setHookUrl} placeholder="https://hooks.example.com/mitigo" />
          <div className="row">
            <Btn onClick={() => { ctx.addWebhook(hookUrl, pid); setHookUrl('') }}>Add webhook</Btn>
          </div>
          {!!ctx.webhooks.length && <List items={ctx.webhooks.map(w => (
            <span key={w.id}>{w.url} <Btn className="danger" onClick={() => ctx.removeWebhook(w.id)}>Remove</Btn></span>
          ))} />}
        </Card>
        <Card title="System">
          <List items={[
            'Sign-in: Google, Microsoft or an emailed code — no passwords',
            'Data: Lovable Cloud database, credential notes encrypted with AES-256-GCM',
            'Live updates: the app refreshes every 15 seconds while open',
            'All permissions and workflow rules enforced server-side'
          ]} />
        </Card>
        <Card title="Danger zone">
          <div className="row">
            <Btn onClick={() => { download('mitigo-my-data.json', JSON.stringify(ctx.data, null, 2), 'application/json'); ctx.say('Your data exported as JSON') }}>Export my data</Btn>
            <Btn onClick={() => ctx.signOut()}>Sign out</Btn>
          </div>
        </Card>
      </Grid>
      {showApi && (
        <Modal title="Mitigo REST API" onClose={() => setShowApi(false)}>
          <p className="m" style={{ marginBottom: 10 }}>All endpoints require your signed-in session as an <code>Authorization: Bearer</code> token.</p>
          <List items={[
            'GET /api/state — everything visible to you',
            'GET /api/me, PATCH /api/me — profile',
            'POST /api/projects — create project',
            'POST /api/projects/:pid/reports — create report (rules enforced)',
            'POST /api/reports/:ref/fix · closure · revalidation · approve · reject · side',
            'POST /api/reports/:ref/comments · files, GET /api/files/:id',
            'PATCH /api/projects/:pid/rules — PM rules'
          ]} />
        </Modal>
      )}
    </>
  )
}

export function Search() {
  const ctx = useApp()
  const q = (ctx.searchQ || '').toLowerCase()
  const rs = q ? ctx.reports.filter(r => r.title.toLowerCase().includes(q) || r.type.toLowerCase().includes(q) || r.cwe.toLowerCase().includes(q) || r.refId.toLowerCase().includes(q)) : []
  const assets = q ? ctx.assets.filter(a => a.name.toLowerCase().includes(q)) : []
  const members = q ? Object.values(ctx.users).filter(u => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) : []
  return (
    <>
      <Head title="Search results" muted={`“${ctx.searchQ || ''}”`} />
      <Grid>
        <Card title="Reports" className="wide">
          {rs.length ? <Table cols={['ID', 'Title', 'Severity', 'Status']}
            rows={rs.map(r => [r.refId, r.title, <SevPill key="s" sev={r.severity} />, <StPill key="st" status={r.status} />])}
            onRow={(x) => ctx.nav('report/' + x[0])} /> : <p className="m">No reports match.</p>}
        </Card>
        <Card title="Assets and members">
          <List items={[...assets.map(a => a.name), ...members.map(m => `${m.name}, ${m.jobRole}`)]} />
          {!assets.length && !members.length && <p className="m">No assets or members match.</p>}
        </Card>
      </Grid>
    </>
  )
}

export function EmptyState() {
  const ctx = useApp()
  return (
    <>
      <Head title="Projects" />
      <Empty title="No projects yet" note="Create a project or open an invite link to start." cta="Create project" go="projects" />
    </>
  )
}
