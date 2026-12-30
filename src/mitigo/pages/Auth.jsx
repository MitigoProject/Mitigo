import React, { Suspense, lazy, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { Skeleton } from '../auth-ui.jsx'
import { useApp } from '../store.jsx'
import { Card, Grid, Btn, F, Sel, Head, Avatar, List } from '../comps.jsx'
import { buildGraphData, buildTimelineData } from '../tracker-data.js'
import { BUILTIN_ROLES } from '../roles.js'
import { Donut, HBars, SEV_COLOR } from '../charts.jsx'

const REPO_URL = 'https://github.com/alham-rizvi/swift-shield-launchpad'
const FORK_URL = REPO_URL + '/fork'
const ISSUES_URL = REPO_URL + '/issues/new'
const ISSUES_LIST_URL = REPO_URL + '/issues'

// Live D3 demo on the landing page (sample data, drawn in the browser).
const GraphChartLazy = lazy(() => import('../tracker-viz.jsx').then(m => ({ default: m.GraphChart })))
const TimelineChartLazy = lazy(() => import('../tracker-viz.jsx').then(m => ({ default: m.TimelineChart })))
const CumulativeChartLazy = lazy(() => import('../tracker-viz.jsx').then(m => ({ default: m.CumulativeChart })))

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
const DEMO_SLA = { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 60 }
const demoTimeline = buildTimelineData(DEMO_REPORTS, () => ({ sla: DEMO_SLA }))
const demoById = new Map(DEMO_REPORTS.map(r => [r.id, r]))
const demoOpen = DEMO_REPORTS.filter(r => !['Closed', 'Risk Accepted', 'Duplicate', 'False Positive'].includes(r.status))
const demoSevItems = ['Critical', 'High', 'Medium', 'Low', 'Info']
  .map(label => ({ label, value: demoOpen.filter(r => r.severity === label).length, color: SEV_COLOR[label] }))
const demoOverdue = demoOpen.filter(r => NOW0 > new Date(r.createdAt).getTime() + (DEMO_SLA[r.severity] || 30) * DAY).length
const demoStatusRows = [...new Set(DEMO_REPORTS.map(r => r.status))]
  .map(label => ({ label, parts: [{ name: label, value: DEMO_REPORTS.filter(r => r.status === label).length, color: 'var(--pur)' }] }))
  .sort((a, b) => b.parts[0].value - a.parts[0].value)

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
        {ctx.user
          ? <a className="btnlink pri" href="/dashboard">Open dashboard</a>
          : <><a className="btnlink pri" href="/login">Create an account</a>{' '}<a className="btnlink" href="/login">Sign in</a></>}
        {' '}<a className="btnlink" href="/docs">Read the guide</a>{' '}<a className="btnlink" href="/login">Continue as guest</a>{' '}<a className="btnlink" href="/public">Explore public projects</a>
      </div>

      <Grid>
        <Card title="Live demo - finding graph (D3)" className="wide">
          <Suspense fallback={<p className="m">Drawing the demo graph…</p>}>
            <GraphChartLazy data={demoGraph} reportsById={demoById} height={380} />
          </Suspense>
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
            Findings linked to assets, people and types - the same view lives in your tracker, with filters and click-through to each finding.
          </p>
        </Card>
        <Card title="Live demo - lifecycle timeline (D3)" className="wide">
          <Suspense fallback={<p className="m">Drawing the demo timeline…</p>}>
            <TimelineChartLazy rows={demoTimeline} rowH={24} />
          </Suspense>
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
            Status history per finding, with SLA due markers. Overdue work turns red before it bites.
          </p>
        </Card>
        <Card title="Live demo - reported vs closed over time (D3)" className="wide">
          <Suspense fallback={<p className="m">Drawing the demo chart…</p>}>
            <CumulativeChartLazy reports={DEMO_REPORTS} />
          </Suspense>
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
            Every reported finding (lime) against every closure (purple), cumulative. <strong style={{ color: 'var(--txt)' }}>The widening gap between the lines is the open backlog</strong> - the same chart sits on your Analytics page.
          </p>
        </Card>
      </Grid>

      <Grid three>
        <Card title="Report in Markdown" className="land-feat"><p className="m"><strong>Rich sections</strong> - summary, impact, business impact, steps, proof of concept, remediation, affected versions, project-defined fields - with <em>live preview</em>, templates and the CVSS 3.1/4.0 calculator built in.</p></Card>
        <Card title="CVE intelligence" className="land-feat"><p className="m">Look up any CVE and pour OSV’s summary, CVSS, CWE, references and affected versions into the report. <strong>CISA’s Known Exploited catalog flags the dangerous ones</strong>; NVD feeds the latest.</p></Card>
        <Card title="Fix together" className="land-feat"><p className="m">A chat on every finding, revalidation on request, per-project rules for every step - <strong>enforced server-side</strong>, including for API keys.</p></Card>
        <Card title="Close with proof" className="land-feat"><p className="m"><strong>Mandatory retests</strong>, evidence requirements, self-approval guards and an immutable audit trail.</p></Card>
        <Card title="Back up anywhere" className="land-feat"><p className="m"><strong>Your VPS over HTTPS</strong>, any S3-compatible bucket (MinIO, R2, B2…), or WebDAV - encrypted secrets, <em>optional payload passphrase</em>, automatic after every download.</p></Card>
        <Card title="Access for every team" className="land-feat"><p className="m"><strong>{BUILTIN_ROLES.length} built-in roles</strong> from Owner to Auditor and Client, plus custom roles with fine-grained permissions, deep workflow settings and project administration.</p></Card>
      </Grid>

      <Grid three>
        <Card title="Demo - open findings by severity" className="land-feat">
          <Donut items={demoSevItems} caption="open" />
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>The dashboard’s severity donut, drawn here from the same sample findings as the graphs above.</p>
        </Card>
        <Card title="Demo - SLA health" className="land-feat">
          <Donut caption="on time" center={demoOpen.length ? Math.round(((demoOpen.length - demoOverdue) / demoOpen.length) * 100) + '%' : '-'} items={[
            { label: 'On track', value: demoOpen.length - demoOverdue, color: 'var(--ok)' },
            { label: 'Overdue', value: demoOverdue, color: 'var(--red)' }
          ]} />
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>Sample SLAs (Critical 3d, High 7d, Medium 30d) against the demo findings’ ages.</p>
        </Card>
        <Card title="Demo - findings by status" className="land-feat">
          <HBars rows={demoStatusRows} empty="No demo findings." />
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>Where the sample backlog sits today - Reported through Closed, plus side exits.</p>
        </Card>
      </Grid>

      <Grid>
        <Card title="How it works" className="wide">
          <List items={[
            '1. Create a project - you become its Project Manager. Invite the team with links, bulk invites or your own roles.',
            '2. File findings with Markdown detail, CVSS scores, CVE lookups and attachments.',
            '3. Developers fix, pentesters retest, managers approve - every rule checked by the server.',
            '4. Export everything (8 formats + attachments + full logs) or stream backups to your own storage.'
          ]} />
        </Card>
        <Card title="Exports for every audience">
          <p className="m">PDF, Excel, Word, CSV, JSON, XML, HTML and Markdown - the ZIP adds all attachments, the full audit log, a complete redacted snapshot and a manifest. Credentials never leave the building.</p>
        </Card>
        <Card title="Connectors & API">
          <p className="m">Free OSV / CISA KEV / NVD intelligence, project API keys, event webhooks with a test button, and a documented REST API.</p>
          <div className="row" style={{ marginTop: 10 }}>
            <a className="btnlink" href="/docs">Guide</a><a className="btnlink" href="/terms">Terms</a><a className="btnlink" href="/privacy">Privacy</a>
          </div>
        </Card>
      </Grid>

      <Grid>
        <Card title="About Mitigo" className="wide land-about">
          <p>
            Mitigo is an <strong>open-source vulnerability tracker</strong> built around <em>one shared source of truth</em>:
            a finding travels a clear, auditable path from first report to verified closure, and every step of that
            path is enforced by server-side rules instead of goodwill.
          </p>
          <p style={{ marginTop: 10 }}>
            <strong>Built for the whole workflow.</strong> Pentesters write evidence-rich Markdown reports with CVSS
            scoring and live CVE lookups. Developers fix with commit evidence attached. Retesters prove the fix.
            Managers approve closure only when the rules say so - and the audit log remembers all of it.
          </p>
          <p style={{ marginTop: 10 }}>
            <strong>Your data stays yours.</strong> Real accounts with fine-grained roles, exports that never contain
            secrets, and backups streamed to storage you control - your VPS, your bucket, your WebDAV folder.
            <em> No findings leave the building unless you send them there.</em>
          </p>
        </Card>
      </Grid>

      <div className="contrib-grid">
        <div className="contrib-card">
          <h3>Contribute to Mitigo</h3>
          <p>
            Mitigo is developed in the open. <strong>Fork the repository on GitHub</strong>, make your change on a
            branch, and open a pull request - docs, translations, bug fixes and new views are all welcome.
          </p>
          <div className="row">
            <a className="btnlink pri" href={FORK_URL} target="_blank" rel="noopener noreferrer">Fork on GitHub</a>
            <a className="btnlink" href={REPO_URL} target="_blank" rel="noopener noreferrer">View repository</a>
          </div>
        </div>
        <div className="contrib-card">
          <h3>Report an issue</h3>
          <p>
            Found a bug, a confusing screen or a broken link? <strong>Open an issue on GitHub</strong> with what you
            expected, what happened, and the steps to reproduce it. Never paste secrets or private findings into a
            public issue.
          </p>
          <div className="row">
            <a className="btnlink pri" href={ISSUES_URL} target="_blank" rel="noopener noreferrer">Report an issue</a>
            <a className="btnlink" href={ISSUES_LIST_URL} target="_blank" rel="noopener noreferrer">Browse issues</a>
          </div>
        </div>
        <div className="contrib-card">
          <h3>Read the guide</h3>
          <p>
            <strong>131 topics</strong> across 14 sections: getting started, CVSS, CVE connectors, roles, backups,
            the API - plus a troubleshooting section that decodes the errors you are most likely to meet.
          </p>
          <div className="row">
            <a className="btnlink pri" href="/docs">Open the guide</a>
            <a className="btnlink" href="/docs#troubleshooting">Troubleshooting</a>
          </div>
        </div>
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
