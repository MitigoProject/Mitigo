// CVE connector UI: OSV lookup (details, CVSS, CWE, references), the CISA
// KEV known-exploited check, and the NVD recently-modified feed. All calls go
// through the server (/api/connectors/*) — see store actions lookupCve/latestCves.
import React, { useState } from 'react'
import { useApp, SEVS } from './store.jsx'
import { Card, Btn, F, SevPill } from './comps.jsx'

export function CveResult({ vuln, kev }) {
  const ctx = useApp()
  if (!vuln) return null
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => ctx.say('Copied'), () => ctx.say('Copy failed', true))
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: 14, marginTop: 10 }}>
      <p><b>{vuln.id}</b> {vuln.cvss && <span className="p" style={{ marginLeft: 6 }}>CVSS {vuln.cvss.score} · {vuln.cvss.severity}</span>}
        {vuln.cwe && <span className="p" style={{ marginLeft: 6 }}>{vuln.cwe}</span>}
        <span className="m" style={{ fontSize: 12, marginLeft: 6 }}>via {vuln.source}{vuln.published ? ` · ${new Date(vuln.published).toLocaleDateString('en-GB')}` : ''}</span></p>
      {vuln.summary && <p style={{ marginTop: 8 }}>{vuln.summary}</p>}
      {!!vuln.affected?.length && <p className="m" style={{ fontSize: 12.5, marginTop: 6 }}>Affected: {vuln.affected.join('; ')}</p>}
      {kev && (
        <p style={{ marginTop: 8, color: 'var(--red)' }}>
          ⚠ Known exploited (CISA KEV): {kev.vendorProject} {kev.product} — added {kev.dateAdded}, federal due {kev.dueDate}
          {kev.ransomware === 'Known' ? ', ransomware campaign use known' : ''}. {kev.requiredAction}
        </p>
      )}
      {!!vuln.references?.length && (
        <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
          References: {vuln.references.slice(0, 6).map((r, i) => (
            <span key={i}> <a href={r.url} target="_blank" rel="noreferrer">{new URL(r.url).hostname}</a></span>
          ))}
        </p>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <Btn onClick={() => copy(vuln.id)}>Copy CVE id</Btn>
        <Btn onClick={() => copy(vuln.details || vuln.summary)}>Copy summary</Btn>
      </div>
    </div>
  )
}

// CVE id input + lookup button. Used in the report editor (with onFill to
// pour the result into the form) and in Settings (informational).
export function CveLookup({ value, onChange, onFill, autoLookup = false }) {
  const ctx = useApp()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [kev, setKev] = useState(null)
  const run = async () => {
    const id = String(value || '').trim()
    if (!/^CVE-\d{4}-\d{4,}$/i.test(id)) return ctx.say('Enter a CVE id like CVE-2024-3094 first', true)
    setBusy(true)
    const out = await ctx.lookupCve(id)
    setBusy(false)
    if (!out) { setResult(null); setKev(null); return }
    setResult(out.vuln); setKev(out.kev)
    if (onFill) onFill(out.vuln, out.kev)
  }
  return (
    <div>
      <div className="row">
        <F label="CVE ID" value={value} onChange={onChange} placeholder="CVE-2024-3094" />
        <Btn kind="pri" disabled={busy} onClick={run}>{busy ? 'Looking up…' : 'Look up CVE'}</Btn>
      </div>
      <p className="m" style={{ fontSize: 12 }}>Free lookup via OSV + CISA KEV check (server-side, no key).</p>
      {result && <CveResult vuln={result} kev={kev} />}
    </div>
  )
}

// Settings card: lookup anything + the NVD recent-CVE feed.
export function ConnectorsCard() {
  const ctx = useApp()
  const [cve, setCve] = useState('')
  const [items, setItems] = useState(null)
  const [busyFeed, setBusyFeed] = useState(false)
  const loadFeed = async () => {
    setBusyFeed(true)
    const out = await ctx.latestCves()
    setBusyFeed(false)
    if (out) setItems(out.items || [])
  }
  return (
    <Card title="Connectors — CVE intelligence (free APIs)" className="wide">
      <p className="m" style={{ marginBottom: 12, fontSize: 12.5 }}>
        Live data from public sources, fetched by the server so no key ever reaches your browser:
        <b> OSV</b> for CVE details (summary, CVSS, CWE, references), the <b>CISA Known Exploited
        Vulnerabilities</b> catalog to flag CVEs that are exploited in the wild, and the <b>NVD</b>
        feed of recently modified CVEs. The report editor has the same lookup built in — it can
        fill CWE, CVSS vector/score, references, affected versions and the summary for you.
      </p>
      <CveLookup value={cve} onChange={setCve} />
      <hr className="sep" />
      <div className="row" style={{ marginBottom: 10 }}>
        <Btn disabled={busyFeed} onClick={loadFeed}>{busyFeed ? 'Loading…' : 'Load latest CVEs (NVD, last 7 days)'}</Btn>
        <span className="m" style={{ fontSize: 12 }}>Unauthenticated NVD calls are rate-limited — if it fails, wait a minute and retry.</span>
      </div>
      {items && (items.length === 0 ? <p className="m">No recently modified CVEs came back.</p> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {items.map(v => (
            <div key={v.id} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
              <p>
                <a href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.id)}`} target="_blank" rel="noreferrer"><b>{v.id}</b></a>{' '}
                {v.severity && SEVS.includes(v.severity) && <SevPill sev={v.severity} />}{' '}
                <span className="m" style={{ fontSize: 12 }}>modified {v.modified ? new Date(v.modified).toLocaleDateString('en-GB') : '—'}</span>
              </p>
              <p className="m" style={{ fontSize: 12.5 }}>{String(v.summary || '').slice(0, 220)}{String(v.summary || '').length > 220 ? '…' : ''}</p>
            </div>
          ))}
        </div>
      ))}
    </Card>
  )
}
