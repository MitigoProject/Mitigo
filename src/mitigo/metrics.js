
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
      { label: '0-7 days', value: ageDays.filter(d => d <= 7).length },
      { label: '8-30', value: ageDays.filter(d => d > 7 && d <= 30).length },
      { label: '31-90', value: ageDays.filter(d => d > 30 && d <= 90).length },
      { label: '90+', value: ageDays.filter(d => d > 90).length }
    ]
  }
}





export function attentionQueues(reports, rulesFor, userId) {
  const slaOf = (r) => slaDaysLeft(r, rulesFor(r.projectId))
  const sevRank = { Critical: 0, High: 1, Medium: 2, Low: 3, Info: 4 }
  const bySeverity = (a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9)
  const bySla = (a, b) => (slaOf(a).left - slaOf(b).left) || bySeverity(a, b)
  const open = reports.filter(isOpen)
  const groups = [
    { key: 'overdue', label: 'Overdue SLA', bad: true, rows: open.filter(r => slaOf(r).overdue).sort(bySla) },
    { key: 'due', label: 'Due soon', rows: open.filter(r => { const s = slaOf(r); const w = rulesFor(r.projectId).slaWarnDays ?? 2; return !s.overdue && s.left >= 0 && s.left <= Math.max(0, w) }).sort(bySla) },
    { key: 'mine', label: 'Assigned to me', rows: open.filter(r => r.assigneeId === userId).sort(bySeverity) },
    { key: 'unassigned', label: 'Unassigned', rows: open.filter(r => !r.assigneeId).sort(bySeverity) },
    { key: 'retest', label: 'Awaiting revalidation', rows: reports.filter(r => r.status === 'Revalidation Requested').sort(bySeverity) },
    { key: 'closure', label: 'Awaiting closure approval', rows: reports.filter(r => r.status === 'Closure Requested').sort(bySeverity) },
    { key: 'stale', label: 'Fixed, going stale', rows: reports.filter(r => {
        if (r.status !== 'Fixed') return false
        const w = rulesFor(r.projectId).staleFixedWarnDays || 0
        if (!w) return false
        const at = r.history?.length ? r.history[r.history.length - 1].at : (r.updatedAt || r.createdAt)
        return Date.now() - new Date(at).getTime() > w * DAY
      }).sort(bySeverity) },
  ]
  return { groups, total: new Set(groups.flatMap(g => g.rows.map(r => r.id))).size }
}

export function executiveSummary(reports, rulesFor, now = Date.now()) {
  const list = (reports || []).filter(r => r && r.status !== 'Draft')
  const open = list.filter(isOpen)
  const closedWithDates = list.filter(r => DONE.includes(r.status) && r.closedAt)
  const mttrDays = closedWithDates.length
    ? Math.round((closedWithDates.reduce((a, r) => a + (new Date(r.closedAt).getTime() - new Date(r.createdAt).getTime()), 0) / closedWithDates.length / DAY) * 10) / 10
    : null
  const since30 = now - 30 * DAY
  const bySeverity = {}
  for (const s of SEVS) bySeverity[s] = 0
  for (const r of open) bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1
  const overdue = rulesFor ? open.filter(r => slaDaysLeft(r, rulesFor(r.projectId)).overdue).length : 0
  const assetCounts = {}
  for (const r of open) if (r.assetId) assetCounts[r.assetId] = (assetCounts[r.assetId] || 0) + 1
  return {
    open: open.length,
    closedTotal: list.filter(r => DONE.includes(r.status)).length,
    bySeverity,
    mttrDays,
    closedLast30: closedWithDates.filter(r => new Date(r.closedAt).getTime() >= since30).length,
    newLast30: list.filter(r => new Date(r.createdAt).getTime() >= since30).length,
    overdue,
    topAssets: Object.entries(assetCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([assetId, count]) => ({ assetId, count })),
  }
}
