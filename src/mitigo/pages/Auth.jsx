import React, { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { Skeleton } from '../auth-ui.jsx'
import { useApp } from '../store.jsx'
import { Card, Grid, Btn, F, Sel, Head, Avatar } from '../comps.jsx'

export function Landing() {
  const ctx = useApp()
  return (
    <>
      <div className="hero">
        <h1>Track every vulnerability from report to closure</h1>
        <p className="m sub" style={{ margin: '16px 0 24px' }}>
          Mitigo gives pentesters, developers and project managers one place to report, fix, retest and close findings.
          Real accounts. Real workflow. Server-enforced permissions.
        </p>
        <Btn kind="pri" go="login">Create an account</Btn> <Btn go="login">Sign in</Btn>
      </div>
      <Grid three>
        <Card title="Report"><p className="m">Full pentest reports with proof of concept, CVSS scoring and templates.</p></Card>
        <Card title="Fix together"><p className="m">A chat on every finding, revalidation on request, live notifications.</p></Card>
        <Card title="Close with proof"><p className="m">Your rules, retests and an immutable audit trail — enforced server-side.</p></Card>
      </Grid>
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
              {inv.email === ctx.user.email ? 'This invite is for your email.' : 'Invite token'} — join as <b style={{ color: 'var(--txt)' }}>{inv.role}</b>.
              Expires {new Date(inv.expiresAt).toLocaleDateString('en-GB')}.
            </p>
            <br />
            <div className="row">
              <Btn kind="pri" onClick={() => ctx.acceptInvite(inv.token)}>Accept invite</Btn>
              <Btn onClick={() => ctx.declineInvite(inv.id)}>Decline</Btn>
            </div>
          </>
        ) : <p className="m">No pending invite found for this link — it may have been used or expired.</p>}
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
        <Sel label="Job role (profile label only — permissions come from project roles)" value={form.jobRole} onChange={set('jobRole')}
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
