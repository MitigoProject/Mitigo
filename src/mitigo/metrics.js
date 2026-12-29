// Numbers behind the dashboard, computed from the reports the user can already see.
import { SEVS, FLOW, slaDaysLeft } from './store.jsx'

const DAY = 864e5
export const PERIOD_DAYS = { Day: 1, Week: 7, Month: 30, Year: 365 }
const DONE = ['Closed', 'Risk Accepted', 'Duplicate', 'False Positive']
export const isOpen = (r) => r.status !== 'Draft' && !DONE.includes(r.status)

const countBy = (list, key) => list.reduce((acc, x) => {
  const k = key(x)
  acc[k] = (acc[k] || 0) + 1
  return acc
}, {})

export function dashboardMetrics(reports, rulesFor, period, now = Date.now()) {
  const win = (PERIOD_DAYS[period] || 30) * DAY
  const age = (r) => now - new Date(r.createdAt).getTime()
  const filed = reports.filter(r => r.status !== 'Draft')
  const open = filed.filter(isOpen)
  const closed = filed.filter(r => r.status === 'Closed')
  const overdue = open.filter(r => slaDaysLeft(r, rulesFor(r.projectId)).overdue)

  const inWindow = filed.filter(r => age(r) <= win).length
  const before = filed.filter(r => age(r) > win && age(r) <= 2 * win).length
  const change = before ? Math.round(((inWindow - before) / before) * 100) : (inWindow ? 100 : 0)

  const fixDays = closed.filter(r => r.closedAt).map(r => (new Date(r.closedAt) - new Date(r.createdAt)) / DAY)
  const avgFix = fixDays.length ? Math.round(fixDays.reduce((a, b) => a + b, 0) / fixDays.length) : null

  const sev = countBy(open, r => r.severity)
  const status = countBy(filed, r => r.status)
  const types = countBy(filed, r => r.type || r.owasp || 'Not set')
  const ageDays = open.map(r => age(r) / DAY)

  return {
    total: filed.length,
    open: open.length,
    closed: closed.length,
    closureRate: filed.length ? Math.round((closed.length / filed.length) * 100) : 0,
    overdue: overdue.length,
    onTrack: open.length - overdue.length,
    inWindow,
    change,
    avgFix,
    bySeverity: SEVS.map(s => ({ label: s, value: sev[s] || 0 })),
    byStatus: [...FLOW.slice(1), 'Reopened', 'Risk Accepted', 'Duplicate', 'False Positive']
      .filter(s => status[s]).map(s => ({ label: s, value: status[s] })),
    byType: Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value })),
    ageing: [
      { label: '0–7 days', value: ageDays.filter(d => d <= 7).length },
      { label: '8–30', value: ageDays.filter(d => d > 7 && d <= 30).length },
      { label: '31–90', value: ageDays.filter(d => d > 30 && d <= 90).length },
      { label: '90+', value: ageDays.filter(d => d > 90).length }
    ]
  }
}
