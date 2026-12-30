import React from 'react'

export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low', 'Info']
export const STATUSES = ['Reported', 'Triaged', 'Assigned', 'In Progress', 'Fixed', 'Revalidation Requested', 'Closure Requested', 'Closed', 'Risk Accepted', 'Duplicate', 'False Positive']
export const CLOSED_STATUSES = ['Closed', 'Risk Accepted', 'Duplicate', 'False Positive']
export const SEV_COLOR = { Critical: 'var(--red)', High: 'var(--org)', Medium: 'var(--lime)', Low: 'var(--lil)', Info: 'var(--mut)' }

export function SevPill({ sev }) {
  return <span className={`p ${SEVERITIES.includes(sev) ? sev : ''}`}>{sev}</span>
}

export function StatusPill({ status }) {
  const cls = status === 'Closed' ? 'st-closed' : status === 'Fixed' ? 'st-fixed'
    : status === 'In Progress' ? 'st-progress' : status === 'Reopened' || status === 'Revalidation Requested' ? 'st-alert'
    : ['Risk Accepted', 'Duplicate', 'False Positive'].includes(status) ? 'st-muted' : 'st-open'
  return <span className={`p ${cls}`}>{status}</span>
}

export function Field({ label, ...props }) {
  return (
    <label>
      {label}
      <input {...props} />
    </label>
  )
}

export function TextArea({ label, ...props }) {
  return (
    <label>
      {label}
      <textarea {...props} />
    </label>
  )
}

export function SelectField({ label, value, onChange, options }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(o => {
          const [v, ...rest] = String(o).split('|')
          return <option key={v + rest.join('|')} value={v}>{rest.join('|') || v}</option>
        })}
      </select>
    </label>
  )
}

export const fmtDate = (ts) => {
  if (!ts) return '-'
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const fmtDateTime = (ts) => {
  if (!ts) return '-'
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function Loading({ label = 'Loading…' }) {
  return <p className="m" aria-busy="true" style={{ padding: '8vh 0', textAlign: 'center' }}>{label}</p>
}

export function initials(name = '') {
  return String(name).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
}
