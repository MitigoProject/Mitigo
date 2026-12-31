import React, { useMemo, useState } from 'react'
import { useApp } from '../store.jsx'
import { Card, Grid, Btn, Head, Table, SevPill } from '../comps.jsx'
import { RecentVulnsCard, CveLookup, ConnectorsCard } from '../connectors.jsx'

// Which external data sources Mitigo can pull from, what each gives you, and
// whether it is wired up on this deployment. Everything is fetched server-side,
// so no key or outbound call ever happens in the browser.
const SOURCES = [
  {
    name: 'OSV.dev', kind: 'CVE details', needsKey: false, status: 'live',
    what: 'Full CVE record: summary, CVSS vector/score, CWE, affected versions and references. Ships today.',
    route: '/api/connectors/cve/:id',
  },
  {
    name: 'NVD 2.0', kind: 'Recent vulnerabilities', needsKey: false, status: 'live',
    what: 'Newly published and recently modified CVEs. Unauthenticated calls are rate limited by NVD.',
    route: '/api/connectors/recent',
  },
  {
    name: 'CISA KEV', kind: 'Exploited in the wild', needsKey: false, status: 'live',
    what: 'Flags a CVE that is known to be exploited, with the required remediation date.',
    route: '/api/connectors/lookup (enrichment)',
  },
  {
    name: 'FIRST EPSS', kind: 'Exploitation probability', needsKey: false, status: 'live',
    what: 'Daily probability and percentile that a CVE will be exploited in the next 30 days.',
    route: '/api/connectors/lookup (enrichment)',
  },
  {
    name: 'Supabase Auth', kind: 'Identity', needsKey: true, status: 'env',
    what: 'Sign-in and sessions. Needs VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    route: 'config: VITE_SUPABASE_URL',
  },
  {
    name: 'Resend / SMTP', kind: 'Email', needsKey: true, status: 'env',
    what: 'Invite and notification email. Without it, invites are link-only.',
    route: 'config: RESEND_API_KEY or SMTP_URL',
  },
  {
    name: 'S3-compatible storage', kind: 'Backups', needsKey: false, status: 'live',
    what: 'Encrypted backup destinations you configure per account (S3, R2, MinIO).',
    route: '/api/me/connections',
  },
]

function StatusChip({ status }) {
  const label = status === 'live' ? 'Available' : 'Needs config'
  const color = status === 'live' ? 'var(--lime)' : 'var(--amber, var(--pur))'
  return <span className="p" style={{ color, borderColor: 'currentColor' }}>{label}</span>
}

export function Explore() {
  const ctx = useApp()
  const [cve, setCve] = useState('')

  // Workspace posture, computed once from the loaded state - no extra requests.
  const posture = useMemo(() => {
    const projects = ctx.projects || []
    const open = (ctx.reports || []).filter(r => !r.deletedAt && ['', 'New', 'Triaged', 'In Progress', 'Fixed', 'Retest'].includes(r.status) || false)
    const overdue = (ctx.reports || []).filter(r => r.overdue && !r.deletedAt)
    const withCreds = (ctx.assets || []).filter(a => a.creds && String(a.creds).length > 0)
    return [
      { label: 'Projects', value: projects.length },
      { label: 'Assets', value: (ctx.assets || []).length },
      { label: 'Findings', value: (ctx.reports || []).length },
      { label: 'Open findings', value: open.length || (ctx.reports || []).filter(r => !r.deletedAt).length },
      { label: 'Overdue', value: overdue.length },
      { label: 'Assets with stored credentials', value: withCreds.length },
    ]
  }, [ctx.projects, ctx.assets, ctx.reports])

  return (
    <>
      <Head title="Explore" muted="connectors, recent vulnerabilities and the external data this workspace can pull" />

      <Grid>
        <Card title="Workspace posture" sub="a quick read of what is loaded in this workspace">
          <Table cols={['Metric', 'Count']} rows={posture.map(p => [p.label, String(p.value)])} />
        </Card>
        <Card title="Look up a CVE" sub="OSV + CISA KEV + EPSS, fetched by the server">
          <CveLookup value={cve} onChange={setCve} />
        </Card>
      </Grid>

      <Card title="Connectors" className="wide" sub="what can be connected, and what each source gives you">
        <p className="m" style={{ fontSize: 12.5, marginBottom: 12 }}>
          Every connector is called from the server (relative <code>/api/connectors/…</code> routes), so no
          API key or third-party origin is ever exposed to the browser - the Content-Security-Policy only
          allows this origin plus Supabase.
        </p>
        <Table
          cols={['Source', 'Gives you', 'Status', 'What it does']}
          rows={SOURCES.map(s => [
            <b key="n">{s.name}</b>,
            s.kind,
            <StatusChip key="s" status={s.status} />,
            s.what,
          ])}
        />
      </Card>

      <RecentVulnsCard />
      <ConnectorsCard />
    </>
  )
}
