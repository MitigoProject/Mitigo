import React, { useEffect, useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../api.js'
import { Card, Grid, Btn, Head, SevPill, StPill, Table, Empty, List } from '../comps.jsx'
import { CONFIDENTIALITY_LABELS, VISIBILITY_LABELS } from '../access.js'

// Read-only showcase of projects whose owners chose to share them beyond their
// membership (Project settings, Access & confidentiality). The API returns
// sanitized summaries only: no evidence, comments, files, credential notes or
// email addresses. Signed-out visitors see only projects marked public with
// guest access on; signed-in users also see signed-in-visible projects.
export function PublicProjects() {
  const ctx = useApp()
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [detail, setDetail] = useState(null)
  const [detailId, setDetailId] = useState('')
  const [detailErr, setDetailErr] = useState('')

  useEffect(() => {
    api.get('/api/public/projects')
      .then(r => setList(r.projects || []))
      .catch(e => setErr(e.message || 'Could not load public projects'))
  }, [])

  const open = (id) => {
    setDetailId(id); setDetail(null); setDetailErr('')
    api.get(`/api/public/projects/${id}`)
      .then(setDetail)
      .catch(e => setDetailErr(e.message || 'Could not load this project'))
  }

  const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-'
  const sevCounts = (p) => Object.entries(p.counts?.bySeverity || {})
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${s} ${n}`)
    .join(' · ')

  return (
    <>
      <Head title="Public projects" muted="shared read-only by their owners" />
      <p className="m" style={{ maxWidth: 720, marginBottom: 16 }}>
        Teams can share a project here as a read-only summary. Evidence stays private: impact, steps, proof of
        concept, remediation, comments, files and credential notes are never shown. Projects your team owns live
        under Projects instead.
      </p>
      {err && <p role="alert" style={{ color: 'var(--red)', marginBottom: 12 }}>{err}</p>}
      {list === null && !err && <p className="m">Loading public projects…</p>}
      {list !== null && list.length === 0 && (
        <Empty title="No public projects right now" note="When a team shares a project beyond its members, it appears here. Signed-in users also see projects shared with any signed-in user." />
      )}
      {list !== null && list.length > 0 && (
        <Grid>
          {list.map(p => (
            <Card key={p.id} title={p.name}>
              <p style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <span className="p">{VISIBILITY_LABELS[p.visibility]}</span>
                <span className="p">{CONFIDENTIALITY_LABELS[p.confidentiality]}</span>
                {p.guestAccess && <span className="p">Guests welcome</span>}
              </p>
              <p className="m" style={{ fontSize: 12.5, marginBottom: 8 }}>{p.description || 'No description.'}</p>
              <p className="m" style={{ fontSize: 12.5 }}>
                {p.counts.total} findings ({p.counts.open} open, {p.counts.closed} closed)
                {sevCounts(p) ? ` - ${sevCounts(p)}` : ''}
              </p>
              <Btn kind={detailId === p.id ? '' : 'pri'} onClick={() => detailId === p.id ? (setDetailId(''), setDetail(null)) : open(p.id)}>
                {detailId === p.id ? 'Hide findings' : 'View findings'}
              </Btn>
            </Card>
          ))}
        </Grid>
      )}
      {detailId && (
        <Card title={detail?.project?.name || 'Loading…'}>
          {detailErr && <p role="alert" style={{ color: 'var(--red)' }}>{detailErr}</p>}
          {!detail && !detailErr && <p className="m">Loading…</p>}
          {detail && (
            <>
              <p className="m" style={{ marginBottom: 10 }}>
                Owner {detail.project.ownerName} · shared {fmtDate(detail.project.createdAt)} · {VISIBILITY_LABELS[detail.project.visibility]} · {CONFIDENTIALITY_LABELS[detail.project.confidentiality]} confidentiality
              </p>
              {detail.project.description && <p style={{ marginBottom: 12 }}>{detail.project.description}</p>}
              {detail.reports.length === 0 && <p className="m">No findings shared yet.</p>}
              {detail.reports.length > 0 && (
                <Table
                  cols={['Ref', 'Title', 'Severity', 'Status', 'Type', 'CVE', 'CVSS', 'Created']}
                  rows={detail.reports.map(r => [
                    <span className="mono" key="ref">{r.refId}</span>,
                    r.title,
                    <SevPill key="sev" sev={r.severity} />,
                    <StPill key="st" status={r.status} />,
                    r.type || '-',
                    r.cve || '-',
                    r.cvss || '-',
                    fmtDate(r.createdAt),
                  ])}
                />
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16, marginTop: 16 }}>
                <div>
                  <h3 style={{ marginBottom: 8 }}>Team</h3>
                  <List items={detail.members.map(m => `${m.name} - ${m.role}`)} />
                </div>
                <div>
                  <h3 style={{ marginBottom: 8 }}>Assets in scope</h3>
                  <List items={detail.assets.map(a => `${a.name} (${a.type}, ${a.env}, ${a.criticality})`)} />
                </div>
              </div>
              {!ctx.user && (
                <p className="m" style={{ marginTop: 14 }}>
                  Want to track findings like these? <a href="/login">Sign in or continue as guest</a>.
                </p>
              )}
            </>
          )}
        </Card>
      )}
    </>
  )
}
