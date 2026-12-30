import { SecurityCard, AccountsCard } from '../account.jsx'
import React, { useState } from 'react'
import { useApp, PERMS, PERM_LABELS, BUILTIN_ROLES, ROLE_DESCS } from '../store.jsx'
import { AdvancedUserCard, BackupConnectionsCard, DeveloperCard, ExportEverythingCard } from '../advanced.jsx'
import { Card, Grid, Btn, Head, F, TA, Sel, Table, SevPill, StPill, List, ChkOne, download, Empty, Modal, Avatar, refCell } from '../comps.jsx'
import { ACCESS_VISIBILITIES, CONFIDENTIALITIES, CONFIDENTIALITY_LABELS, VISIBILITY_LABELS, accessSummary, normalizeAccess } from '../access.js'
import { fileToB64 } from '../api.js'
import { Denied, NotFound } from './Work.jsx'
import { DownloadBar } from '../download.jsx'

export function Members({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const proj = ctx.projectOf(pid)
  const [email, setEmail] = useState('')
  const [bulk, setBulk] = useState('')
  const [role, setRole] = useState('Developer')
  const [rn, setRn] = useState('')
  const [rp, setRp] = useState(['view'])
  const [tpl, setTpl] = useState('Developer')
  if (!proj) return <NotFound />
  if (!ctx.can('manage_members', pid)) return <Denied />
  const members = ctx.members.filter(m => m.projectId === pid)
  const customRoles = ctx.roles[pid] || []
  const pending = ctx.invites.filter(i => i.projectId === pid && i.status === 'pending')
  return (
    <>
      <Head title="Members and roles" actions={<Btn onClick={() => ctx.nav('overview/' + pid)}>{proj.name}</Btn>} />
      <Grid>
        <Card title="Team" className="wide">
          <Table cols={['Name', 'Email', 'Role', 'Status', 'Actions']}
            rows={members.map(m => {
              const roleVal = m.role === 'custom' ? 'custom|' + (m.customRole || 'custom') : m.role
              const suspended = m.status === 'suspended'
              return [
                <span key="n" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Avatar u={ctx.userByName(m.userId)} /> {ctx.userByName(m.userId).name}</span>,
                ctx.userByName(m.userId).email,
                <select key="r" value={roleVal} style={{ width: 190 }} onChange={e => {
                  const v = e.target.value
                  if (v.startsWith('custom|')) ctx.changeRole(pid, m.id, 'custom', v.split('|')[1])
                  else ctx.changeRole(pid, m.id, v)
                }}>
                  {BUILTIN_ROLES.map(r => <option key={r.name}>{r.name}</option>)}
                  {customRoles.map(cr => <option key={cr.id} value={'custom|' + cr.name}>{cr.name} (custom)</option>)}
                </select>,
                <span key="s" className={suspended ? 'p High' : 'p'}>{suspended ? 'Suspended' : 'Active'}</span>,
                <span key="a" className="row">
                  {suspended
                    ? <Btn onClick={() => ctx.setMemberStatus(m.id, 'active')}>Reactivate</Btn>
                    : <Btn disabled={m.userId === ctx.user.id} title={m.userId === ctx.user.id ? 'You cannot suspend yourself' : 'Pause their access without removing them'} onClick={() => { if (confirm('Suspend ' + ctx.userByName(m.userId).name + '? They lose access until reactivated; their work stays.')) ctx.setMemberStatus(m.id, 'suspended') }}>Suspend</Btn>}
                  <Btn className="danger" onClick={() => { if (confirm('Remove ' + ctx.userByName(m.userId).name + ' from ' + proj.name + '?')) ctx.removeMember(pid, m.id) }}>Remove</Btn>
                </span>
              ]
            })} />
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
            Suspended members keep their history but cannot sign in to this project. The last Owner cannot be suspended, demoted or removed - transfer ownership first (Project settings).
          </p>
        </Card>
        <Card title="Invite member">
          <F label="Email" value={email} onChange={setEmail} placeholder="dev@company.com" />
          <Sel label="Role at invite time" value={role} onChange={setRole} options={[...BUILTIN_ROLES.map(r => r.name), ...customRoles.map(c => c.name)]} />
          <div className="row">
            <Btn kind="pri" onClick={() => { ctx.inviteMember(pid, email, role); setEmail('') }}>Create invite</Btn>
            <Btn onClick={() => ctx.copyInviteLink(pid, email)}>Copy link for last invite</Btn>
          </div>
          <TA label="Or invite several people at once - one email per line, same role as above" value={bulk} onChange={setBulk} placeholder={'ana@company.com\nben@company.com'} />
          <Btn onClick={async () => {
            const list = [...new Set(bulk.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(e => e.includes('@')))]
            if (!list.length) return ctx.say('Paste at least one email address', true)
            for (const e of list) await ctx.inviteMember(pid, e, role)
            setBulk('')
          }}>Invite everyone in the box</Btn>
          <p className="m" style={{ marginTop: 8, fontSize: 12 }}>
            Invites expire in 7 days. The invitee signs up/signs in with that email and opens the link (no SMTP in this deployment - share the link directly).
          </p>
          {!!pending.length && (
            <>
              <hr className="sep" />
              <Table cols={['Email', 'Role', 'Expires', 'Link', '']}
                rows={pending.map(i => [i.email, i.role, new Date(i.expiresAt).toLocaleDateString('en-GB'),
                  <Btn key="b" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/invite/${i.token}`); ctx.say('Link copied') }}>Copy</Btn>,
                  <Btn key="r" className="danger" onClick={() => { if (confirm('Revoke the invite for ' + i.email + '? The link stops working at once.')) ctx.revokeInvite(i.id) }}>Revoke</Btn>])} />
            </>
          )}
        </Card>
        <Card title="Create custom role">
          <Sel label="Start from a built-in role" value={tpl} onChange={v => { setTpl(v); setRp(BUILTIN_ROLES.find(r => r.name === v)?.perms || ['view']) }} options={BUILTIN_ROLES.map(r => r.name)} />
          <F label="Role name" value={rn} onChange={setRn} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 12 }}>
            {PERMS.map(p => <ChkOne key={p} label={PERM_LABELS[p]} checked={rp.includes(p)} onChange={on => setRp(rp.includes(p) ? rp.filter(x => x !== p) : [...rp, p])} />)}
          </div>
          <Btn kind="pri" onClick={() => { ctx.createCustomRole(pid, { name: rn, perms: rp }); setRn(''); setRp(['view']) }}>Save role</Btn>
          <p className="m" style={{ marginTop: 8, fontSize: 12 }}>Custom roles must include “View project” and can only grant the permissions listed here - the server enforces the same list on every request.</p>
          {customRoles.map(cr => <CustomRoleEditor key={cr.id} pid={pid} role={cr} />)}
        </Card>
        <Card title="Built-in roles and permissions" className="wide">
          <Table cols={['Permission', ...BUILTIN_ROLES.map(r => r.name)]}
            rows={PERMS.map(p => [PERM_LABELS[p], ...BUILTIN_ROLES.map(r => r.perms.includes(p) ? '✓' : '-')])} />
          <List items={BUILTIN_ROLES.map(r => `${r.name} - ${ROLE_DESCS[r.name]}`)} />
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
            New built-ins: Security Lead (triage and approvals), QA / Retester (verifies fixes), DevOps (integrations and backups),
            Auditor (read-only with the full log) and Client (follows findings and exports).
            Owner is the only built-in that can delete reports.
          </p>
        </Card>
      </Grid>
    </>
  )
}

function CustomRoleEditor({ pid, role }) {
  const ctx = useApp()
  const [name, setName] = useState(role.name)
  const [perms, setPerms] = useState(role.perms)
  const using = ctx.members.filter(m => m.projectId === pid && m.role === 'custom' && m.customRole === role.name).length
  return (
    <div style={{ borderTop: '1px solid var(--line)', marginTop: 12, paddingTop: 10 }}>
      <F label="Custom role" value={name} onChange={setName} />
      <p className="m" style={{ fontSize: 12 }}>Used by {using} member(s). Renaming updates those members automatically.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 10 }}>
        {PERMS.map(p => <ChkOne key={p} label={PERM_LABELS[p]} checked={perms.includes(p)} onChange={on => setPerms(perms.includes(p) ? perms.filter(x => x !== p) : [...perms, p])} />)}
      </div>
      <div className="row">
        <Btn kind="pri" onClick={() => ctx.updateCustomRole(pid, role.id, { name, perms })}>Save role</Btn>
        <Btn className="danger" onClick={() => { if (confirm(`Delete custom role ${role.name}? Members using it must be reassigned first.`)) ctx.deleteCustomRole(pid, role.id) }}>Delete</Btn>
      </div>
    </div>
  )
}




function AccessCard({ pid, access }) {
  const ctx = useApp()
  const [acc, setAcc] = useState(() => normalizeAccess(access))
  const canChange = ctx.can('manage_settings', pid)
  const set = (k) => (v) => setAcc(o => normalizeAccess({ ...o, [k]: v }))
  const noEdit = () => {}
  const eff = normalizeAccess(acc)
  return (
    <Card title="Access & confidentiality">
      <Sel label="Who can see this project" value={acc.visibility} onChange={canChange ? set('visibility') : noEdit}
        options={ACCESS_VISIBILITIES.map(v => v + '|' + VISIBILITY_LABELS[v])} />
      <Sel label="Confidentiality" value={acc.confidentiality} onChange={canChange ? set('confidentiality') : noEdit}
        options={CONFIDENTIALITIES.map(v => v + '|' + CONFIDENTIALITY_LABELS[v])} />
      {eff.visibility === 'public' ? (
        <ChkOne label="Allow guests (no account) to view this public project"
          checked={eff.guestAccess} onChange={canChange ? set('guestAccess') : noEdit} />
      ) : (
        <p className="m" style={{ fontSize: 12.5 }}>Guest access applies when visibility is Anyone (public): guests would then see this project read-only with no account.</p>
      )}
      <p className="m" style={{ fontSize: 12.5, margin: '8px 0' }}>{accessSummary(acc)}</p>
      {acc.confidentiality === 'confidential' && (
        <p className="m" style={{ fontSize: 12.5 }}>Confidential projects stay Members only - the visibility choice is locked, and nothing is ever listed publicly.</p>
      )}
      {acc.confidentiality === 'internal' && acc.visibility === 'public' && (
        <p className="m" style={{ fontSize: 12.5 }}>Internal projects can be visible to signed-in users, but not public - this saves as signed-in only.</p>
      )}
      {canChange ? (
        <Btn kind="pri" onClick={() => ctx.saveRules(pid, { access: normalizeAccess(acc) })}>Save access settings</Btn>
      ) : (
        <p className="m" style={{ fontSize: 12.5 }}>Only members with the Change project settings permission can change who can see this project.</p>
      )}
      <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
        Non-members never see evidence or credentials: public views hide impact, steps, PoC, remediation, comments,
        files and asset credential notes, and show team members by name and role only. Members keep full access either way.
      </p>
    </Card>
  )
}

export function Rules({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const [rules, setRules] = useState(() => structuredClone(ctx.rulesFor(pid)))
  const [basic, setBasic] = useState(() => ({ name: ctx.projectOf(pid)?.name || '', description: ctx.projectOf(pid)?.description || '', prefix: ctx.projectOf(pid)?.prefix || '' }))
  const [transferTo, setTransferTo] = useState('')
  if (!ctx.projectOf(pid)) return <NotFound />
  if (!ctx.can('edit_rules', pid)) return <Denied />
  const set = (k) => (v) => setRules(o => ({ ...o, [k]: v }))
  const setSla = (s) => (v) => setRules(o => ({ ...o, sla: { ...o.sla, [s]: Number(v) || 0 } }))
  const setB = (k) => (v) => setBasic(o => ({ ...o, [k]: v }))
  const setAdmin = (k) => (v) => setRules(o => ({ ...o, admin: { ...(o.admin || {}), [k]: v } }))
  const isOwner = ctx.memberOf(pid)?.role === 'Owner'
  return (
    <>
      <Head title="Project settings" muted={ctx.projectOf(pid).name} actions={<Btn onClick={() => ctx.nav('overview/' + pid)}>{ctx.projectOf(pid).name}</Btn>} />
      <Grid>
        <Card title="Project basics">
          <F label="Project name" value={basic.name} onChange={setB('name')} />
          <TA label="Description" value={basic.description} onChange={setB('description')} />
          <F label="Finding reference prefix (MTG → MTG-0001)" value={basic.prefix} onChange={v => setB('prefix')(v.toUpperCase())} />
          <Btn kind="pri" onClick={() => ctx.updateProject(pid, basic)}>Save basics</Btn>
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>The prefix applies to findings created from now on; existing references keep theirs.</p>
        </Card>
        <AccessCard pid={pid} access={rules.access} />
        {isOwner && (
          <Card title="Ownership">
            <Sel label="Transfer ownership to" value={transferTo} onChange={setTransferTo}
              options={['', ...ctx.projectMembers(pid).filter(m => m.userId !== ctx.user.id).map(m => m.userId + '|' + ctx.userByName(m.userId).name)]} />
            <Btn className="danger" disabled={!transferTo} onClick={() => { if (confirm('Transfer ownership? You become Project Manager and the other member becomes Owner with full control.')) ctx.transferOwnership(pid, transferTo) }}>Transfer ownership</Btn>
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>Only the current Owner sees this. The project’s Owner is the only built-in role that can delete reports.</p>
          </Card>
        )}
        <Card title="SLA days">
          {['Critical', 'High', 'Medium', 'Low'].map(s => (
            <F key={s} label={s} type="number" value={rules.sla[s]} onChange={setSla(s)} />
          ))}
          <Sel label="Severity scheme" value={rules.scheme} onChange={set('scheme')} options={['CVSS 4.0', 'CVSS 3.1']} />
          <ChkOne label="Warn before the SLA breach (assignee and managers)" checked={!!rules.slaWarn} onChange={v => setRules(o => ({ ...o, slaWarn: v }))} />
          <F label="Warn when this many days are left" type="number" value={rules.slaWarnDays ?? 2} onChange={v => setRules(o => ({ ...o, slaWarnDays: Number(v) || 0 }))} />
        </Card>
        <Card title="Reporting">
          <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
            {['Title required', 'Impact required', 'Steps required', 'PoC required', 'Remediation required', 'CVE required', 'Endpoint required', 'References required', 'CVSS required', 'Affected versions required'].map(req => (
              <ChkOne key={req} label={req} checked={rules.required.includes(req)}
                onChange={on => setRules(o => ({ ...o, required: on ? [...o.required, req] : o.required.filter(x => x !== req) }))} />
            ))}
          </div>
          <Sel label="Who can report" value={rules.whoCanReport} onChange={set('whoCanReport')} options={['Pentesters', 'Any member']} />
          <Sel label="Auto-assign" value={rules.autoAssign} onChange={set('autoAssign')} options={['Asset owner', 'Project Manager', 'Manual']} />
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
        <Card title="Advanced - limits and integrations">
          <F label="Max attachment size in MB (0 = 2 MB)" type="number" value={rules.maxFileSizeMb ?? 2} onChange={v => setRules(o => ({ ...o, maxFileSizeMb: Number(v) || 0 }))} />
          <F label="Max attachments per finding (0 = 10)" type="number" value={rules.maxFilesPerReport ?? 10} onChange={v => setRules(o => ({ ...o, maxFilesPerReport: Number(v) || 0 }))} />
          <F label="Retention guidance in days (0 = keep everything)" type="number" value={rules.retentionDays ?? 0} onChange={v => setRules(o => ({ ...o, retentionDays: Number(v) || 0 }))} />
          <div style={{ display: 'grid', gap: 6 }}>
            <ChkOne label="Allow project API keys (mtg_…)" checked={rules.allowApiKeys !== false} onChange={v => setRules(o => ({ ...o, allowApiKeys: v }))} />
            <ChkOne label="Allow outgoing webhooks" checked={rules.allowWebhooks !== false} onChange={v => setRules(o => ({ ...o, allowWebhooks: v }))} />
          </div>
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
            Turning API keys off immediately invalidates every key for this project (session users are unaffected).
            Attachment limits are enforced on upload; retention guidance is stamped into exports and backups so your deletion jobs can use it.
          </p>
        </Card>
        <DeepWorkflowCard rules={rules} setRules={setRules} />
        <CustomFieldsCard rules={rules} setRules={setRules} />
        <TemplatesCard rules={rules} setRules={setRules} />
        <Card title="Administration">
          <F label="Engagement / client code" value={rules.admin?.code || ''} onChange={setAdmin('code')} placeholder="ACME-2026-014" />
          <F label="Project timezone (IANA name)" value={rules.admin?.timezone || ''} onChange={setAdmin('timezone')} placeholder="Asia/Kolkata" />
          <Sel label="Default assignee for new findings" value={rules.admin?.defaultAssigneeId || ''} onChange={setAdmin('defaultAssigneeId')}
            options={['', ...ctx.projectMembers(pid).map(m => m.userId + '|' + ctx.userByName(m.userId).name)]} />
          <ChkOne label="Archive this project (read-only)" checked={!!rules.admin?.archived} onChange={v => setAdmin('archived')(v)} />
          <p className="m" style={{ fontSize: 12 }}>
            Archived projects reject changes to findings and assets with a clear message. Members, these settings and backups keep working, so unarchiving is one save away.
          </p>
        </Card>
      </Grid>
      <Btn kind="pri" onClick={() => ctx.saveRules(pid, rules)}>Save project settings</Btn>
      <p className="m" style={{ marginTop: 10, fontSize: 12.5 }}>
        The API server enforces these on every request: required fields at submit, who-can-report, retest before closure, evidence before pass,
        SLA warnings and escalation, upload limits, API-key and webhook switches, cooldowns and archiving.
      </p>
    </>
  )
}

function DeepWorkflowCard({ rules, setRules }) {
  const set = (k) => (v) => setRules(o => ({ ...o, [k]: v }))
  return (
    <Card title="Advanced workflow - deep customisation">
      <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
        <ChkOne label="SLA deadlines count business days only (skip weekends)" checked={!!rules.businessDaysSla} onChange={set('businessDaysSla')} />
        <ChkOne label="Require an assignee before a finding can be marked Fixed" checked={!!rules.requireAssigneeBeforeFix} onChange={set('requireAssigneeBeforeFix')} />
        <ChkOne label="Assignee/reporter cannot approve closure of their own finding" checked={!!rules.preventSelfApprove} onChange={set('preventSelfApprove')} />
        <ChkOne label="Allow saving drafts" checked={rules.allowDrafts !== false} onChange={set('allowDrafts')} />
        <ChkOne label="Notify assignee/reporter on new comments" checked={rules.notifyOnComment !== false} onChange={set('notifyOnComment')} />
        <ChkOne label="Derive severity from the CVSS score at submission" checked={!!rules.severityFromCvss} onChange={set('severityFromCvss')} />
      </div>
      <F label="Remind when a Fixed finding waits for retest more than this many days (0 = off)" type="number"
        value={rules.staleFixedWarnDays ?? 0} onChange={v => setRules(o => ({ ...o, staleFixedWarnDays: Number(v) || 0 }))} />
      <p className="m" style={{ fontSize: 12 }}>
        Business-day SLAs move every due date in the tracker, dashboard and alerts together.
        Turning drafts off also removes the Save draft button. Every switch here is enforced by the server,
        including for API-key calls.
      </p>
    </Card>
  )
}

function CustomFieldsCard({ rules, setRules }) {
  const [label, setLabel] = useState('')
  const [type, setType] = useState('text')
  const [options, setOptions] = useState('')
  const [required, setRequired] = useState(false)
  const fields = rules.customFields || []
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'field'
  const add = () => {
    if (!label.trim()) return
    let key = slug(label)
    let n = 2
    while (fields.some(f => f.key === key)) key = slug(label) + '_' + (n++)
    setRules(o => ({ ...o, customFields: [...(o.customFields || []), { key, label: label.trim(), type, options, required }] }))
    setLabel(''); setOptions(''); setRequired(false)
  }
  const remove = (key) => setRules(o => ({ ...o, customFields: (o.customFields || []).filter(f => f.key !== key) }))
  return (
    <Card title="Custom report fields">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Extra per-finding fields your team always collects (e.g. “Affected versions”, “Customer impact”, “Jira ticket”).
        They appear in the report editor, can be required at submission, show on the finding page and land in every export.
      </p>
      {fields.length === 0 && <p className="m">None defined yet.</p>}
      {fields.map(f => (
        <p className="folder" key={f.key}>{f.label} <span className="p">{f.type}</span>{f.required && <span className="p">required</span>}{' '}
          <Btn className="danger" onClick={() => remove(f.key)}>Remove</Btn></p>
      ))}
      <hr className="sep" />
      <F label="Field label" value={label} onChange={setLabel} placeholder="Customer impact" />
      <Sel label="Input type" value={type} onChange={setType} options={['text', 'textarea', 'number', 'select']} />
      {type === 'select' && <F label="Options (comma separated)" value={options} onChange={setOptions} placeholder="Low, Medium, High" />}
      <ChkOne label="Required at submission" checked={required} onChange={setRequired} />
      <Btn kind="pri" onClick={add}>Add field</Btn>
      <p className="m" style={{ fontSize: 12, marginTop: 8 }}>Remember to press “Save project settings” below - field keys are generated from the label and never change afterwards.</p>
    </Card>
  )
}

function TemplatesCard({ rules, setRules }) {
  const [name, setName] = useState('')
  const [base, setBase] = useState('SQL injection')
  const templates = rules.templates || []
  const add = () => {
    if (!name.trim()) return
    setRules(o => ({ ...o, templates: [...(o.templates || []), { name: name.trim(), fields: structuredClone(REPORT_TEMPLATES[base] || {}) }] }))
    setName('')
  }
  const remove = (n) => setRules(o => ({ ...o, templates: (o.templates || []).filter(t => t.name !== n) }))
  return (
    <Card title="Project report templates">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Templates appear in the report editor’s Template picker alongside the built-ins.
        Start one from a built-in, then edit the prefilled text per report as usual.
      </p>
      {templates.length === 0 && <p className="m">No project templates yet.</p>}
      {templates.map(t => (
        <p className="folder" key={t.name}>{t.name} <Btn className="danger" onClick={() => remove(t.name)}>Remove</Btn></p>
      ))}
      <hr className="sep" />
      <F label="Template name" value={name} onChange={setName} placeholder="SSRF (internal)" />
      <Sel label="Start from built-in" value={base} onChange={setBase} options={Object.keys(REPORT_TEMPLATES)} />
      <Btn kind="pri" onClick={add}>Add template</Btn>
    </Card>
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
          {revalQ.length === 0 ? <p className="m">Queue is clear - nothing waiting for retest.</p> :
            <Table cols={['Report', 'Title', 'Requested by', 'Reason', 'Waiting']}
              rows={revalQ.map(r => [refCell(r), r.title, ctx.userByName(r.reval?.by || r.assigneeId).name, r.reval?.reason || '-', <TimeAgo key="t" iso={r.reval?.at || r.history.at(-1)?.at} />])}
              onRow={(x) => ctx.nav('report/' + x[0].props['data-id'])} />}
        </Card>
        <Card title="Closure approvals" className="wide">
          {closureQ.length === 0 ? <p className="m">No closure requests waiting.</p> :
            <Table cols={['Report', 'Title', 'Requested by', 'Waiting']}
              rows={closureQ.map(r => [refCell(r), r.title, ctx.userByName(r.assigneeId).name, <TimeAgo key="t" iso={r.history.at(-1)?.at} />])}
              onRow={(x) => ctx.nav('report/' + x[0].props['data-id'])} />}
        </Card>
      </Grid>
    </>
  )
}
const TimeAgo = ({ iso }) => <span className="m">{iso ? Math.max(1, Math.round((Date.now() - new Date(iso)) / 36e5)) + ' hours ago' : '-'}</span>

export function Export({ param }) {
  const ctx = useApp()
  const pid = param || ctx.projects[0]?.id
  const proj = ctx.projectOf(pid)
  const [which, setWhich] = useState('All')
  const [summary, setSummary] = useState('')
  const [scope, setScope] = useState('')
  const [methodology, setMethodology] = useState('')
  const [scopeAll, setScopeAll] = useState(false)
  if (!proj) return <NotFound />
  if (!ctx.can('export', pid)) return <Denied />
  let rs = ctx.reportsIn(pid)
  if (which === 'Open only') rs = rs.filter(r => !['Closed', 'Risk Accepted', 'Duplicate', 'False Positive'].includes(r.status))
  if (which === 'Closed only') rs = rs.filter(r => r.status === 'Closed')
  const exportable = ctx.projects.filter(p => ctx.can('export', p.id)).map(p => p.id)
  return (
    <>
      <Head title="Project report" actions={
        <DownloadBar projectIds={scopeAll ? exportable : [pid]} filter={which} texts={{ summary, scope, methodology }} />
      } />
      <Grid>
        <Card title="Build">
          <Sel label="Projects" value={scopeAll ? 'all' : 'one'} onChange={v => setScopeAll(v === 'all')} options={['one|This project', 'all|All my projects']} />
          <Sel label="Findings" value={which} onChange={setWhich} options={['All', 'Open only', 'Closed only']} />
          <TA label="Executive summary" value={summary} onChange={setSummary} />
          <TA label="Scope" value={scope} onChange={setScope} />
          <TA label="Methodology" value={methodology} onChange={setMethodology} />
        </Card>
        <Card title="Preview">
          <h2 style={{ marginBottom: 6 }}>{proj.name} pentest report</h2>
          <p className="m" style={{ marginBottom: 10 }}>Summary, scope, methodology, findings ({rs.length})</p>
          <Table cols={['ID', 'Title', 'Severity', 'Status']} rows={rs.map(r => [refCell(r), r.title, <SevPill key="s" sev={r.severity} />, <StPill key="st" status={r.status} />])} />
        </Card>
        <Card title="Everything in the ZIP">
          <List items={[
            'report.* - this report in PDF, Excel, Word, CSV, JSON, XML, HTML and Markdown',
            'attachments/ - every finding file, organised by project and finding',
            'logs/audit-log.json + .csv - the full audit log',
            'backup/state.json - complete snapshot (members, rules, roles, invites, notifications, key/webhook metadata)',
            'manifest.json + README.txt - contents and counts',
            'Asset credential notes and secrets are never included'
          ]} />
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>Choose “Everything (.zip)” in the format picker above.</p>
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
  if (!(ctx.can('view_audit', pid) || ctx.can('export', pid))) return <Denied />
  let entries = ctx.audit.filter(a => a.projectId === pid)
  if (q) {
    const s = q.toLowerCase()
    entries = entries.filter(a => ctx.userByName(a.who).name.toLowerCase().includes(s) || a.action.toLowerCase().includes(s) || String(a.item).toLowerCase().includes(s))
  }
  return (
    <>
      <Head title="Audit log" actions={<><Btn onClick={() => ctx.exportAuditLog(pid, 'csv')}>Export full log (CSV)</Btn><Btn onClick={() => ctx.exportAuditLog(pid, 'json')}>Export full log (JSON)</Btn></>} />
      <Grid>
        <Card className="wide">
          <F label="Filter by member, report or action" value={q} onChange={setQ} />
          <p className="m" style={{ fontSize: 12, marginBottom: 10 }}>Showing {Math.min(60, entries.length)} of {entries.length} loaded entries, newest first. The export buttons download the complete log for this project straight from the server.</p>
          <Table cols={['When', 'Who', 'Action', 'Item']}
            rows={entries.slice(0, 60).map(a => {
              const who = ctx.userByName(a.who)
              return [
                <span key="w"><span className="mono">{new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span><br /><TimeAgo iso={a.at} /></span>,
                <span key="u">{who.name}{who.email ? <><br /><span className="m">{who.email}</span></> : null}</span>,
                a.action, a.item,
              ]
            })} />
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
          {mine.length === 0 ? <p className="m">Nothing here yet - activity on your projects will appear.</p> :
            <Table cols={['Event', 'Report', 'When', 'Read']}
              rows={mine.map(n => [n.text, n.reportId ? (ctx.reports.find(r => r.id === n.reportId)?.refId || '-') : '-',
                <TimeAgo key="t" iso={n.at} />, n.read ? 'yes' : 'NEW'])}
              onRow={(x) => {
                const n = mine[mine.findIndex(m => m.text === x[0])]
                if (n) {
                  ctx.markRead(n.id)
                  const rep = ctx.reports.find(r => r.id === n.reportId)
                  if (rep) ctx.nav('report/' + rep.id)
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
  const [showGuestId, setShowGuestId] = useState(false)
  const [confirmErase, setConfirmErase] = useState(false)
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
        {u.isGuest && (
          <Card title="Guest workspace">
            <p className="m" style={{ marginBottom: 6 }}>Your guest ID (hidden until you tap View - you need it to resume this workspace in this browser):</p>
            <p className="row" style={{ marginBottom: 12 }}>
              <span className="mono">{showGuestId ? u.id : '••••••••' + String(u.id).slice(-4)}</span>
              <Btn onClick={() => setShowGuestId(v => !v)}>{showGuestId ? 'Hide' : 'View'}</Btn>
            </p>
            <p className="m" style={{ fontSize: 12.5, marginBottom: 14 }}>
              Everything here is stored only in this browser's local storage. It does not sync to a server,
              and backup destinations need a real account. Signing out keeps the data; erasing deletes it forever.
            </p>
            <div className="row">
              <Btn onClick={() => navigator.clipboard?.writeText(u.id).then(() => ctx.say('Guest ID copied'), () => ctx.say('Copy failed', true))}>Copy guest ID</Btn>
              <Btn onClick={() => ctx.signOut()}>Sign out of guest</Btn>
              <Btn kind="danger" onClick={() => { if (!confirmErase) { setConfirmErase(true); return } ctx.eraseGuestData() }}>
                {confirmErase ? 'Click again to erase permanently' : 'Erase guest data'}
              </Btn>
            </div>
          </Card>
        )}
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
  const [hookEvents, setHookEvents] = useState(['status change', 'closure'])
  const [hookFormat, setHookFormat] = useState('generic')
  const [hookSecret, setHookSecret] = useState('')
  const [newKey, setNewKey] = useState(null)
  const [showApi, setShowApi] = useState(false)
  const pid = ctx.projects[0]?.id
  return (
    <>
      <Head title="Settings" />
      <Grid>
        <Card title="Notifications">
          <div style={{ display: 'grid', gap: 6 }}>
            <Sel label="On sign-in, open" value={ctx.user.prefs.homeProjectId || ''} onChange={v => ctx.setPrefs({ homeProjectId: v || '' })}
              options={['|Dashboard (default)', ...ctx.projects.map(pr => pr.id + '|' + pr.name)]} />
            <ChkOne label="In-app notifications" checked={ctx.user.prefs.inapp !== false} onChange={v => ctx.setPrefs({ inapp: v })} />
            <ChkOne label="Mentions" checked={ctx.user.prefs.mentions !== false} onChange={v => ctx.setPrefs({ mentions: v })} />
            <ChkOne label="Assignments" checked={ctx.user.prefs.assignments !== false} onChange={v => ctx.setPrefs({ assignments: v })} />
            <ChkOne label="SLA warnings" checked={ctx.user.prefs.sla !== false} onChange={v => ctx.setPrefs({ sla: v })} />
          </div>
        </Card>
        <Card title="Appearance">
          <Sel label="Theme" value={ctx.theme} onChange={ctx.setTheme} options={['Dark', 'Light', 'System']} />
        </Card>
        <AdvancedUserCard />
        <SecurityCard />
        <AccountsCard />
        <Card title="API keys">
          <F label="Key name" value={keyName} onChange={setKeyName} />
          <div className="row" style={{ marginBottom: 12 }}>
            <Btn onClick={async () => { const t = await ctx.createApiKey(pid, keyName); if (t) { setNewKey(t); setKeyName('') } }}>Create API key</Btn>
            <Btn onClick={() => setShowApi(true)}>API docs</Btn>
            <Btn go="api-center">API &amp; health page</Btn>
          </div>
          {newKey && <p style={{ color: 'var(--lime)', fontSize: 13, marginBottom: 10 }}>Copy now, shown once: <code>{newKey}</code></p>}
          {!!ctx.apiKeys.length && <Table cols={['Name', 'Key', 'Created', 'Last used', '']}
            rows={ctx.apiKeys.map(k => [k.name, <code key="c">{k.prefix}…</code>, new Date(k.createdAt).toLocaleDateString('en-GB'), k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString('en-GB') : 'Never',
              <Btn key="b" className="danger" onClick={() => ctx.revokeApiKey(k.id)}>Revoke</Btn>])} />}
          <hr className="sep" />
          <F label="Webhook URL" value={hookUrl} onChange={setHookUrl} placeholder="https://hooks.example.com/mitigo" />
          <Sel label="Payload format" value={hookFormat} onChange={setHookFormat}
            options={['generic|Generic JSON', 'slack|Slack incoming webhook', 'teams|Microsoft Teams webhook', 'discord|Discord webhook']} />
          <F label="Signing secret (optional)" type="password" value={hookSecret} onChange={setHookSecret} placeholder="If set, deliveries carry X-Mitigo-Signature: sha256=…" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 12 }}>
            {['status change', 'closure', 'report created', 'comment', 'sla breach'].map(ev => (
              <ChkOne key={ev} label={ev} checked={hookEvents.includes(ev)}
                onChange={on => setHookEvents(hookEvents.includes(ev) ? hookEvents.filter(x => x !== ev) : [...hookEvents, ev])} />
            ))}
          </div>
          <div className="row">
            <Btn onClick={() => { ctx.addWebhook(hookUrl, pid, hookEvents, hookFormat, hookSecret); setHookUrl(''); setHookSecret('') }}>Add webhook</Btn>
          </div>
          {!!ctx.webhooks.length && <List items={ctx.webhooks.map(w => (
            <span key={w.id}>{w.url} <span className="m">({w.events} · {w.format || 'generic'}{w.hasSigningSecret ? ' · signed' : ''})</span>{' '}
              <Btn onClick={async () => { const out = await ctx.testWebhook(w.id); if (out) ctx.say(out.message || (out.ok ? 'Delivered' : 'Delivery failed'), !out.ok) }}>Test</Btn>{' '}
              <Btn className="danger" onClick={() => ctx.removeWebhook(w.id)}>Remove</Btn></span>
          ))} />}
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>Webhooks fire for real now: status changes, closures, new findings and SLA breaches POST a JSON payload ({`{tool, event, at, projectId, data}`} for Generic, or Slack/Teams/Discord-shaped messages) with automatic retries on failure.</p>
        </Card>
        <Card title="System">
          <List items={[
            'Sign-in: Google, Microsoft or an emailed code - no passwords',
            'Data: managed Postgres database, credential notes encrypted with AES-256-GCM',
            'Live updates: chat, status changes and notifications appear at once',
            'All permissions and workflow rules enforced server-side'
          ]} />
        </Card>
        <ConnectorsCard />
        <BackupConnectionsCard />
        <ExportEverythingCard />
        <DeveloperCard />
        <Card title="Danger zone">
          <div className="row">
            <Btn onClick={() => { download('mitigo-my-data.json', JSON.stringify(ctx.data, (key, value) => key === 'creds' || key === 'token' ? undefined : value, 2), 'application/json'); ctx.say('Your data exported as JSON') }}>Export my data</Btn>
            <Btn onClick={() => ctx.signOut()}>Sign out</Btn>
          </div>
        </Card>
      </Grid>
      {showApi && (
        <Modal title="Mitigo REST API" onClose={() => setShowApi(false)}>
          <p className="m" style={{ marginBottom: 10 }}>All endpoints require your signed-in session as an <code>Authorization: Bearer</code> token.</p>
          <List items={[
            'GET /api/state - everything visible to you',
            'GET /api/me, PATCH /api/me - profile',
            'POST /api/projects - create project',
            'POST /api/projects/:pid/reports - create report (rules enforced)',
            'POST /api/reports/:ref/fix · closure · revalidation · approve · reject · side',
            'POST /api/reports/:ref/comments · files, GET /api/files/:id',
            'PATCH /api/projects/:pid/rules - PM rules',
            'GET /api/audit - full audit log across your projects',
            'GET/POST/PATCH/DELETE /api/me/connections · POST …/test · POST …/run - backup destinations (VPS/S3/WebDAV)',
            'API keys (mtg_…) work on the project endpoints above, scoped to their project',
            'Pages: /graph/:id (D3 finding graph) · /timeline/:id (D3 lifecycle timeline)'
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
            rows={rs.map(r => [refCell(r), r.title, <SevPill key="s" sev={r.severity} />, <StPill key="st" status={r.status} />])}
            onRow={(x) => ctx.nav('report/' + x[0].props['data-id'])} /> : <p className="m">No reports match.</p>}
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
