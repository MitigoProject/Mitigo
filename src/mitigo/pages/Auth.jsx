import React, { Suspense, lazy, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { Skeleton } from '../auth-ui.jsx'
import { useApp } from '../store.jsx'
import { Card, Btn, F, Sel, Head, Avatar, List } from '../comps.jsx'
import { buildGraphData } from '../tracker-data.js'

const REPO_URL = 'https://github.com/alham-rizvi/swift-shield-launchpad'
const FORK_URL = REPO_URL + '/fork'
const ISSUES_URL = REPO_URL + '/issues/new'
const ISSUES_LIST_URL = REPO_URL + '/issues'


const GraphChartLazy = lazy(() => import('../tracker-viz.jsx').then(m => ({ default: m.GraphChart })))

const DAY = 864e5, NOW0 = Date.now()
const iso = (daysAgo) => new Date(NOW0 - daysAgo * DAY).toISOString()
const DEMO_USERS = { u1: 'Asha · pentester', u2: 'Ravi · developer', u3: 'Mei · PM' }
const DEMO_ASSETS = { a1: 'Public API', a2: 'Customer portal' }
const demoReport = (id, refId, title, severity, status, assetId, reporterId, assigneeId, type, createdDays, closedDays, hist) => ({
  id, refId, title, severity, status, projectId: 'demo', assetId, reporterId, assigneeId, type,
  createdAt: iso(createdDays), closedAt: closedDays === null ? null : iso(closedDays),
  history: (hist || []).map(([s, who, d]) => ({ status: s, who, at: iso(d) }))
})
const DEMO_REPORTS = [
  demoReport('d1', 'MTG-0001', 'SQL injection in search', 'Critical', 'In Progress', 'a1', 'u1', 'u2', 'Injection', 24, null, [['Reported', 'u1', 24], ['Triaged', 'u3', 23], ['Assigned', 'u3', 23], ['In Progress', 'u2', 20]]),
  demoReport('d2', 'MTG-0002', 'Stored XSS in comments', 'High', 'Assigned', 'a2', 'u1', 'u2', 'Cross-site scripting', 18, null, [['Reported', 'u1', 18], ['Triaged', 'u3', 17], ['Assigned', 'u3', 17]]),
  demoReport('d3', 'MTG-0003', 'IDOR on invoice download', 'Medium', 'Fixed', 'a2', 'u1', 'u2', 'Broken access control', 12, null, [['Reported', 'u1', 12], ['In Progress', 'u2', 9], ['Fixed', 'u2', 3]]),
  demoReport('d4', 'MTG-0004', 'SSRF via webhook test', 'High', 'Revalidation Requested', 'a1', 'u3', 'u2', 'Server-side request forgery', 30, null, [['Reported', 'u3', 30], ['In Progress', 'u2', 25], ['Fixed', 'u2', 14], ['Revalidation Requested', 'u1', 2]]),
  demoReport('d5', 'MTG-0005', 'Verbose errors leak paths', 'Low', 'Closed', 'a1', 'u1', 'u2', 'Information disclosure', 40, 35, [['Reported', 'u1', 40], ['Fixed', 'u2', 37], ['Closed', 'u3', 35]]),
  demoReport('d6', 'MTG-0006', 'Auth bypass on password reset', 'Critical', 'Triaged', 'a2', 'u1', '', 'Broken authentication', 5, null, [['Reported', 'u1', 5], ['Triaged', 'u3', 4]]),
  demoReport('d7', 'MTG-0007', 'Command injection in export', 'Critical', 'Closed', 'a1', 'u1', 'u2', 'Injection', 52, 44, [['Reported', 'u1', 52], ['Fixed', 'u2', 47], ['Closed', 'u3', 44]]),
  demoReport('d8', 'MTG-0008', 'Missing rate limiting on OTP', 'Medium', 'Reported', 'a2', 'u1', '', 'Broken authentication', 1, null, [['Reported', 'u1', 1]])
]
const demoGraph = buildGraphData(DEMO_REPORTS, {
  assetName: (id) => DEMO_ASSETS[id] || '',
  userByName: (id) => ({ name: DEMO_USERS[id] || 'Unknown' })
})
const demoById = new Map(DEMO_REPORTS.map(r => [r.id, r]))

export function Landing() {
  const ctx = useApp()
  return (
    <>
      <div className="hero">
        <h1>Track every vulnerability from report to closure</h1>
        <p className="m sub" style={{ margin: '16px 0 24px' }}>
          Mitigo gives <strong>pentesters, developers and project managers</strong> one place to{' '}
          <em>report, fix, retest and close</em> findings, with Markdown reports, a CVSS 3.1/4.0 calculator,
          live CVE intelligence, D3 graph and timeline views, and{' '}
          <strong>backups to storage you control</strong>. Real accounts. Server-enforced permissions.
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          {ctx.user
            ? <a className="btnlink cta" href="/dashboard">Open dashboard</a>
            : <><a className="btnlink cta" href="/login">Create an account</a><a className="btnlink" href="/login">Sign in</a><a className="btnlink" href="/login">Continue as guest</a></>}
          <a className="btnlink" href="/docs">Read the guide</a>
          <a className="btnlink" href="/public">Explore public projects</a>
        </div>
      </div>

      <Card title="Live demo: finding graph" className="wide">
        <Suspense fallback={<p className="m">Drawing the demo graph…</p>}>
          <GraphChartLazy data={demoGraph} reportsById={demoById} height={380} />
        </Suspense>
        <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
          Findings linked to assets, people and types. The same view lives in your tracker, with filters and click-through to each finding.
        </p>
      </Card>

      <div style={{ maxWidth: 760, margin: '34px auto 0' }}>
        <h2 style={{ marginBottom: 10 }}>How it works</h2>
        <List items={[
          'Create a project and invite the team with links, bulk invites or your own roles. You become its Project Manager.',
          'File findings with Markdown detail, CVSS scores, CVE lookups and attachments.',
          'Developers fix, pentesters retest, managers approve. Every rule is checked by the server.',
          'Export everything (8 formats plus attachments and the full audit log) or stream backups to your own storage.'
        ]} />
        <h2 style={{ margin: '26px 0 10px' }}>Built for the whole workflow</h2>
        <p className="m">
          Pentesters write evidence-rich reports with live CVE intelligence. Developers fix with commit evidence
          attached. Retesters prove the fix. Managers approve closure only when the rules say so, and the audit log
          remembers all of it, with full timestamps on every entry.
        </p>
        <p className="m" style={{ marginTop: 10 }}>
          <strong style={{ color: 'var(--txt)' }}>Your data stays yours.</strong> Exports never contain credentials,
          and backups stream to storage you control: your VPS, your bucket, your WebDAV folder. Nothing leaves the
          building unless you send it there. <a href="/docs">Read the 131-topic guide</a> for the full tour.
        </p>
      </div>

      <div className="row" style={{ justifyContent: 'center', marginTop: 34 }}>
        <a className="btnlink" href={FORK_URL} target="_blank" rel="noopener noreferrer">Fork on GitHub</a>
        <a className="btnlink" href={REPO_URL} target="_blank" rel="noopener noreferrer">Repository</a>
        <a className="btnlink" href={ISSUES_URL} target="_blank" rel="noopener noreferrer">Report an issue</a>
        <a className="btnlink" href="/terms">Terms</a>
        <a className="btnlink" href="/privacy">Privacy</a>
      </div>
    </>
  )
}

export function Invite({ param }) {
  const ctx = useApp()
  const router = useRouter()
  const inv = (ctx.data?.invites || []).find(i => i.token === param) || (ctx.data?.invites || []).find(i => i.forMe && i.status === 'pending')
  const proj = inv && ctx.projectOf(inv.projectId)
  if (!ctx.ready) return <Skeleton />
  if (!ctx.user) {
    return (
      <div style={{ maxWidth: 520, margin: '8vh auto 0' }}>
        <Head title="You are invited" />
        <Card>
          <p className="m">Sign in with the invited email to join.</p>
          <br />
          <button className="pri" onClick={() => router.navigate({ to: '/login', search: { next: `/invite/${param}` } })}>Sign in</button>
        </Card>
      </div>
    )
  }
  return (
    <div style={{ maxWidth: 520, margin: '8vh auto 0' }}>
      <Head title="You are invited" />
      <Card title={proj ? proj.name : 'Pending invite'}>
        {inv ? (
          <>
            <p className="m">
              {inv.email === ctx.user.email ? 'This invite is for your email.' : 'Invite token'} - join as <b style={{ color: 'var(--txt)' }}>{inv.role}</b>.
              Expires {new Date(inv.expiresAt).toLocaleDateString('en-GB')}.
            </p>
            <br />
            <div className="row">
              <Btn kind="pri" onClick={() => ctx.acceptInvite(inv.token)}>Accept invite</Btn>
              <Btn onClick={() => ctx.declineInvite(inv.id)}>Decline</Btn>
            </div>
          </>
        ) : <p className="m">No pending invite found for this link - it may have been used or expired.</p>}
      </Card>
    </div>
  )
}

export function Onboarding() {
  const ctx = useApp()
  const u = ctx.user || {}
  const [form, setForm] = useState({ name: u.name || '', jobRole: u.jobRole || 'Pentester', org: u.org || '', tz: u.tz && u.tz !== 'UTC' ? u.tz : Intl.DateTimeFormat().resolvedOptions().timeZone, skills: u.skills || '' })
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const [busy, setBusy] = useState(false)
  return (
    <div style={{ maxWidth: 560, margin: '6vh auto 0' }}>
      <Head title="Set up your profile" />
      <Card>
        <div className="row" style={{ marginBottom: 14 }}><Avatar u={u} big /><span className="m">{u.email}</span></div>
        <F label="Full name" value={form.name} onChange={set('name')} />
        <Sel label="Job role (profile label only - permissions come from project roles)" value={form.jobRole} onChange={set('jobRole')}
          options={['Pentester', 'Developer', 'Project Manager', 'QA', 'Other']} />
        <F label="Organization" value={form.org} onChange={set('org')} />
        <F label="Timezone" value={form.tz} onChange={set('tz')} />
        <F label="Skills" value={form.skills} onChange={set('skills')} />
        <Btn kind="pri" disabled={busy} onClick={async () => { setBusy(true); await ctx.completeOnboarding(form); setBusy(false) }}>
          Continue to dashboard
        </Btn>
      </Card>
    </div>
  )
}
