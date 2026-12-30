import React, { Suspense, lazy, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { Skeleton } from '../auth-ui.jsx'
import { useApp } from '../store.jsx'
import { Card, Btn, F, Sel, Head, Avatar, List } from '../comps.jsx'
import { buildGraphData } from '../tracker-data.js'

const REPO_URL = 'https://github.com/alham-rizvi/Mitigo'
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
  const [menuOpen, setMenuOpen] = useState(false)
  const arrow = <svg viewBox="0 0 17 17" aria-hidden="true"><path d="M2.8 14.2L14.2 2.8M5 2.8h9.2V12" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" /></svg>
  const shield = (cls) => (
    <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2l7.2 2.6V10c0 4.8-3.1 8.3-7.2 9.9C7.9 18.3 4.8 14.8 4.8 10V4.6L12 2z" fill="currentColor" />
      <path d="M8.8 11.8l2.2 2.2 4.2-4.4" fill="none" stroke="#060607" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
  const check = (
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M8.3 12.4l2.5 2.5 4.9-5.3" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" /></svg>
  )
  const primaryBtn = ctx.user
    ? <a className="lp-btn lp-btn-primary" href="/dashboard">Open dashboard<span className="lp-btn-icon" aria-hidden="true">{arrow}</span></a>
    : <a className="lp-btn lp-btn-primary" href="/login">Get started<span className="lp-btn-icon" aria-hidden="true">{arrow}</span></a>
  const ghostBtn = ctx.user
    ? <a className="lp-btn lp-btn-ghost" href="/docs">Read the guide</a>
    : <a className="lp-btn lp-btn-ghost" href="/login">Continue as guest</a>
  return (
    <>
      <div className="lp">
        <header className="lp-hero">
          <div className="lp-bg" aria-hidden="true" />
          <div className="lp-stage">
            <nav className="lp-nav" aria-label="Primary">
              <a className="lp-brand" href="/" aria-label="Mitigo home">
                {shield('lp-brand-mark')}
                <span className="lp-brand-name">Mitigo</span>
              </a>
              <ul className={'lp-links' + (menuOpen ? ' is-open' : '')} id="lp-primary-links">
                <li><a href="#platform" onClick={() => setMenuOpen(false)}>Platform</a></li>
                <li><a href="#workflow" onClick={() => setMenuOpen(false)}>Workflow</a></li>
                <li><a href="/docs">Docs</a></li>
                <li><a href="/status">Status</a></li>
                <li className="lp-links-auth"><a href="/login">Sign in</a></li>
                <li className="lp-links-auth"><a href="/login">Continue as guest</a></li>
              </ul>
              {ctx.user
                ? <a className="lp-nav-cta" href="/dashboard">Dashboard</a>
                : <a className="lp-nav-cta" href="/login">Sign in</a>}
              <button className="lp-menu-btn" type="button" aria-controls="lp-primary-links" aria-expanded={menuOpen} aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen(o => !o)}>
                <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5.5h14M2 12.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" /></svg>
              </button>
            </nav>

            <section className="lp-intro" aria-labelledby="lp-hero-title">
              <h1 className="lp-title" id="lp-hero-title">
                <span>Every finding.</span>
                <span>Triaged. Tracked.</span>
                <span>Verified closed.</span>
              </h1>
              <p className="lp-sub">Pentesters report, developers fix, and Mitigo keeps every vulnerability moving against SLA — with retests, evidence and an audit trail from first report to verified closure.</p>
              <div className="lp-ctas">
                {primaryBtn}
                {ghostBtn}
              </div>
              <div className="lp-badge">
                <svg viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.3" /><circle cx="11" cy="11" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
                <p>Open source under MIT. Self-host with Docker in minutes.</p>
              </div>
            </section>

            <figure className="lp-flow" aria-label="Findings flow through Mitigo from report to verified closure">
              <div className="lp-flow-col">
                <div className="lp-pill"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2.5h8L19 7v14.5H6z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /><path d="M14 2.5V7h5M9 12h6M9 15.5h6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg><span>Pentest report</span></div>
                <div className="lp-pill"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v10.5m0 0L8 9.5m4 4l4-4M4 17.5V21h16v-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg><span>Scanner import</span></div>
                <div className="lp-pill"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M11.2 11.8L20 3m-3 3l3 3M14.5 8l2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg><span>API key</span></div>
              </div>
              <div className="lp-links lp-links-in" aria-hidden="true"><i className="lp-bracket" /><i className="lp-mid" /><i className="lp-dot lp-dot-1" /><i className="lp-dot lp-dot-2" /><i className="lp-dot lp-dot-3" /></div>
              <div className="lp-hub">
                <div className="lp-hub-tile">{shield('lp-hub-mark')}</div>
                <i className="lp-stem" aria-hidden="true" />
              </div>
              <div className="lp-links lp-links-out" aria-hidden="true"><i className="lp-bracket" /><i className="lp-mid" /><i className="lp-dot lp-dot-1" /><i className="lp-dot lp-dot-2" /><i className="lp-dot lp-dot-3" /></div>
              <div className="lp-flow-col">
                <div className="lp-pill lp-pill-ok">{check}<span>Triaged</span></div>
                <div className="lp-pill lp-pill-ok">{check}<span>SLA tracked</span></div>
                <div className="lp-pill lp-pill-ok">{check}<span>Verified closed</span></div>
              </div>
            </figure>
          </div>
        </header>

        <section id="platform" className="lp-section" aria-labelledby="lp-features-title">
          <h2 id="lp-features-title">Everything between found and fixed</h2>
          <div className="lp-grid">
            <div className="lp-feat"><h3>Triage that sticks</h3><p>Server-enforced workflow from Reported to verified closure, with mandatory fields per status, closure quorum and custom roles for every team.</p></div>
            <div className="lp-feat"><h3>Imports in minutes</h3><p>SARIF, CSV, Burp, Nuclei and Dependabot output becomes tracked reports automatically — duplicates merged, evidence attached.</p></div>
            <div className="lp-feat"><h3>SLAs with memory</h3><p>Business-day clocks, holiday calendars, escalation rules and burndown charts, so nothing rots quietly in a queue.</p></div>
            <div className="lp-feat"><h3>API &amp; webhooks</h3><p>Project API keys with scopes, expiry and IP allowlists. Signed webhooks with delivery logs, and a full OpenAPI 3.1 playground.</p></div>
            <div className="lp-feat"><h3>Proof, not promises</h3><p>Hash-chained audit log, evidence attachments, version snapshots and one-click compliance packs for SOC 2 and ISO 27001.</p></div>
            <div className="lp-feat"><h3>Yours to host</h3><p>Supabase or Firebase, Docker in minutes, and a guest mode with zero setup. Exports never contain credentials.</p></div>
          </div>
        </section>

        <section id="workflow" className="lp-section" aria-labelledby="lp-workflow-title">
          <h2 id="lp-workflow-title">How it works</h2>
          <ol className="lp-steps">
            <li><b>1 · Report</b><p>Pentesters file evidence-rich findings with CVSS scores and live CVE intelligence.</p></li>
            <li><b>2 · Triage</b><p>Managers confirm severity and assignment; required-field rules gate every status move.</p></li>
            <li><b>3 · Fix</b><p>Developers ship the fix with commit evidence attached; owners and watchers stay in the loop.</p></li>
            <li><b>4 · Retest</b><p>Pentesters revalidate — failed fixes reopen automatically with the whole history intact.</p></li>
            <li><b>5 · Verify closure</b><p>Quorum approval closes only when the rules say so, and the audit log remembers all of it.</p></li>
          </ol>
        </section>

        <section className="lp-section lp-cta-band" aria-labelledby="lp-cta-title">
          <h2 id="lp-cta-title">Start your first project</h2>
          <p>Five minutes from clone to first finding — or skip the setup and try a guest workspace right now.</p>
          <div className="lp-ctas lp-ctas-center">
            <a className="lp-btn lp-btn-primary" href="/login">Create an account<span className="lp-btn-icon" aria-hidden="true">{arrow}</span></a>
            <a className="lp-btn lp-btn-ghost" href="/login">Continue as guest</a>
          </div>
          <p className="lp-cta-note">Already have an account? <a href="/login">Sign in</a> · <a href="/docs">Read the guide</a></p>
        </section>

        <footer className="lp-footer">
          <a className="lp-brand" href="/" aria-label="Mitigo home">{shield('lp-brand-mark')}<span className="lp-brand-name">Mitigo</span></a>
          <nav aria-label="Footer">
            <a href="/docs">Guide</a>
            <a href="/status">Status</a>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href={FORK_URL} target="_blank" rel="noopener noreferrer">Fork</a>
            <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">Report an issue</a>
          </nav>
          <p>Open source under MIT. Track every vulnerability from report to verified closure.</p>
        </footer>
      </div>

      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '0 24px 8px' }}>
        <Card title="Live demo: finding graph" className="wide">
          <Suspense fallback={<p className="m">Drawing the demo graph…</p>}>
            <GraphChartLazy data={demoGraph} reportsById={demoById} height={380} />
          </Suspense>
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
            Findings linked to assets, people and types. The same view lives in your tracker, with filters and click-through to each finding. <a href="/docs">Read the guide</a> for the full tour.
          </p>
        </Card>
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
