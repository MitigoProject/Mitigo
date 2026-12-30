import React from 'react'
import { useApp, slaDaysLeft, SEVS } from '../store.jsx'
import { Card, Grid, Btn, Head, Table, SevPill, StPill, Chart, Heat, List, heatBuckets, download, refCell } from '../comps.jsx'
import { Kpi, Donut, HBars, VBars, SEV_COLOR } from '../charts.jsx'
import { dashboardMetrics, isOpen } from '../metrics.js'
import { CumulativeChart } from '../tracker-viz.jsx'

// Trend buckets per period: [how many, size of each in ms]
const BUCKETS = { Day: [8, 3 * 36e5], Week: [7, 864e5], Month: [6, 5 * 864e5], Year: [12, 30.42 * 864e5] }

function trend(reports, period) {
  const [n, size] = BUCKETS[period] || BUCKETS.Month
  const now = Date.now()
  const labels = [], reported = [], patched = []
  const within = (iso, a, b) => { const t = new Date(iso).getTime(); return t > a && t <= b }
  for (let i = n - 1; i >= 0; i--) {
    const start = now - (i + 1) * size, end = now - i * size
    labels.push(period === 'Day'
      ? new Date(start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      : period === 'Year'
        ? new Date(end).toLocaleDateString('en-GB', { month: 'short' })
        : new Date(end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))
    reported.push(reports.filter(r => r.status !== 'Draft' && within(r.createdAt, start, end)).length)
    patched.push(reports.filter(r => r.closedAt && within(r.closedAt, start, end)).length)
  }
  return { labels, reported, patched }
}

const Section = ({ title, children }) => (
  <section className="dsec">
    <h2>{title}</h2>
    <div className="dgrid">{children}</div>
  </section>
)

export function Dashboard() {
  const ctx = useApp()
  const { period, reports } = ctx
  const m = dashboardMetrics(reports, ctx.rulesFor, period)
  const t = trend(reports, period)
  const heat = heatBuckets(reports)
  const per = period.toLowerCase()

  const sevItems = m.bySeverity.map(s => ({ ...s, color: SEV_COLOR[s.label] }))

  const assetRows = ctx.assets.map(a => {
    const rs = reports.filter(r => r.assetId === a.id && isOpen(r))
    return { label: a.name, count: rs.length, parts: SEVS.map(s => ({ name: s, color: SEV_COLOR[s], value: rs.filter(r => r.severity === s).length })) }
  }).filter(a => a.count).sort((a, b) => b.count - a.count).slice(0, 6)

  const projectRows = ctx.projects.map(p => {
    const rs = reports.filter(r => r.projectId === p.id && r.status !== 'Draft')
    return { label: p.name, parts: [
      { name: 'Open', color: 'var(--pur)', value: rs.filter(isOpen).length },
      { name: 'Closed or dismissed', color: 'var(--lime)', value: rs.filter(r => !isOpen(r)).length }
    ] }
  })

  const slaLabel = (r) => {
    const s = slaDaysLeft(r, ctx.rulesFor(r.projectId))
    if (['Closed', 'Risk Accepted'].includes(r.status)) return 'Done'
    if (s.overdue) return <span style={{ color: 'var(--red)' }}>Overdue</span>
    return s.left + ' days'
  }
  const mine = reports.filter(r => isOpen(r) && r.assigneeId === ctx.user.id)
  const lateOthers = reports.filter(r => isOpen(r) && r.assigneeId !== ctx.user.id && slaDaysLeft(r, ctx.rulesFor(r.projectId)).overdue)
  const workRows = [...mine, ...lateOthers].map(r => [
    refCell(r), r.title, <SevPill key="s" sev={r.severity} />, <StPill key="st" status={r.status} />,
    ctx.userByName(r.assigneeId || 'u0').name, slaLabel(r)
  ])
  const recent = [...reports].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6)
  const notes = ctx.notifications.filter(n => n.userId === ctx.user.id).slice(0, 5)

  return (
    <>
      <Head title="Welcome back," muted={ctx.user.name.split(' ')[0]} actions={<>
        {['Day', 'Week', 'Month', 'Year'].map(p => <Btn key={p} kind={p === period ? 'on' : ''} onClick={() => ctx.setPeriod(p)}>{p}</Btn>)}
        <Btn kind="pri" go="editor">New report</Btn>
        <Btn go="members">Invite member</Btn>
      </>} />

      <div className="kpis">
        <Kpi label={`Reported this ${per}`} value={m.inWindow} note={`${m.change >= 0 ? 'Up' : 'Down'} ${Math.abs(m.change)}% on the ${per} before`} />
        <Kpi label="Open now" value={m.open} note={`of ${m.total} findings`} />
        <Kpi label="Overdue SLA" value={m.overdue} tone={m.overdue ? 'bad' : ''} note={m.overdue ? 'Past the fix deadline' : 'Nothing past deadline'} />
        <Kpi label="Closed" value={m.closed} tone="good" note={`${m.closureRate}% closure rate`} />
        <Kpi label="Average time to fix" value={m.avgFix === null ? '—' : m.avgFix < 1 ? '<1d' : m.avgFix + 'd'} note={m.avgFix === null ? 'No closed findings yet' : 'From report to closure'} />
      </div>

      <Section title="Trends">
        <Card title="Reported vs patched" sub={`Past ${per}`} className="span8">
          <div className="key"><span><i />Reported</span><span><i style={{ background: 'var(--mut)' }} />Patched</span></div>
          <Chart width={640} height={220} labels={t.labels} series={[
            { name: 'Reported', color: 'var(--lime)', values: t.reported, area: true },
            { name: 'Patched', color: 'var(--mut)', values: t.patched, dashed: true }
          ]} />
        </Card>
        <Card title="Open by severity" className="span4">
          <Donut items={sevItems} caption="open" />
        </Card>
      </Section>

      <Section title="Risk breakdown">
        <Card title="SLA health" className="span4">
          <Donut caption="on time" center={m.open ? Math.round((m.onTrack / m.open) * 100) + '%' : '—'} items={[
            { label: 'On track', value: m.onTrack, color: 'var(--ok)' },
            { label: 'Overdue', value: m.overdue, color: 'var(--red)' }
          ]} />
        </Card>
        <Card title="Findings by status" className="span4">
          <HBars rows={m.byStatus.map(s => ({ label: s.label, parts: [{ name: s.label, value: s.value, color: 'var(--pur)' }] }))} />
        </Card>
        <Card title="Age of open findings" className="span4">
          <VBars items={m.ageing} />
        </Card>
        <Card title="Top vulnerability types" className="span4">
          <HBars rows={m.byType.map(s => ({ label: s.label, parts: [{ name: s.label, value: s.value, color: 'var(--lil)' }] }))} />
        </Card>
        <Card title="Open findings by asset" className="span4">
          <HBars rows={assetRows} empty="No open findings on any asset." />
        </Card>
        <Card title="Projects" sub="open and closed" className="span4">
          <HBars rows={projectRows} empty="No projects yet." />
        </Card>
      </Section>

      <Section title="Your work">
        <Card title="My assigned items and overdue SLA" className="span12">
          {workRows.length === 0
            ? <p className="m">Nothing assigned to you and no SLA breaches. Enjoy the calm.</p>
            : <Table cols={['ID', 'Title', 'Severity', 'Status', 'Assignee', 'SLA']} rows={workRows}
              onRow={(r) => ctx.nav('report/' + r[0].props['data-id'])} />}
        </Card>
        <Card title="Recent vulnerabilities" className="span6">
          <Table cols={['ID', 'Title', 'Severity']} rows={recent.map(r => [refCell(r), r.title, <SevPill key="s" sev={r.severity} />])}
            onRow={(r) => ctx.nav('report/' + r[0].props['data-id'])} />
        </Card>
        <Card title="Recent notifications" className="span6">
          {notes.map(n => (
            <p className="folder" key={n.id} style={{ cursor: 'pointer' }} onClick={() => { if (n.reportId) { const rep = reports.find(x => x.id === n.reportId); if (rep) ctx.nav('report/' + rep.id) } }}>
              {!n.read && <span style={{ color: 'var(--lime)', marginRight: 8 }}>●</span>}{n.text} <span className="m" style={{ fontSize: 12 }}>· {new Date(n.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
            </p>
          ))}
          {notes.length === 0 && <p className="m">No notifications yet.</p>}
        </Card>
      </Section>

      <Section title="Activity">
        <Card title="Reports by day and time" className="span6">
          <Heat matrix={heat.m} rowLabels={heat.rows} colLabels={heat.cols} peak={heat.peak} />
          <div className="key" style={{ justifyContent: 'flex-end', margin: '8px 0 0' }}>
            Less to more. <span><i />Peak: {heat.peak ? heat.cols[heat.peak[0]] + ' ' + heat.rows[heat.peak[1]] : '—'}</span>
          </div>
        </Card>
        <Card title="Team activity" className="span6">
          {ctx.audit.length === 0 && <p className="m">No activity yet.</p>}
          <List items={ctx.audit.slice(0, 6).map(a => `${ctx.userByName(a.who).name} ${a.action.toLowerCase()} ${a.item}`)} />
        </Card>
      </Section>
    </>
  )
}

export function Analytics() {
  const ctx = useApp()
  const closed = ctx.reports.filter(r => r.closedAt)
  const ttf = (sev) => {
    const rs = closed.filter(r => r.severity === sev)
    if (!rs.length) return ['—', ctx.rulesFor(ctx.projects[0]?.id || '').sla[sev] + ' days']
    const avg = Math.round(rs.reduce((a, r) => a + (new Date(r.closedAt) - new Date(r.createdAt)) / 864e5, 0) / rs.length)
    return [avg + ' days', (ctx.rulesFor(ctx.projects[0]?.id || '').sla[sev] || 30) + ' days']
  }
  const owasp = {}
  ctx.reports.forEach(r => { if (r.owasp) owasp[r.owasp] = (owasp[r.owasp] || 0) + 1 })
  const team = {}
  ctx.reports.forEach(r => {
    if (r.closedAt && r.assigneeId) {
      team[r.assigneeId] = team[r.assigneeId] || { fixed: 0, reopened: 0 }
      team[r.assigneeId].fixed++
      if (r.status === 'Reopened') team[r.assigneeId].reopened++
    }
  })
  const csv = () => {
    const rows = [['id', 'title', 'severity', 'status', 'asset', 'assignee', 'created']].concat(
      ctx.reports.map(r => [r.refId, r.title, r.severity, r.status, ctx.assetName(r.assetId), ctx.userByName(r.assigneeId || 'u0').name, r.createdAt])
    )
    download('mitigo-analytics.csv', rows.map(x => x.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n'), 'text/csv')
    ctx.say('Analytics CSV downloaded')
  }
  return (
    <>
      <Head title="Analytics" actions={<Btn onClick={csv}>Export CSV</Btn>} />
      <Grid three>
        <Card title="Time to fix">
          <Table cols={['Severity', 'Average', 'SLA']} rows={SEVS.filter(s => s !== 'Info').map(s => [s, ...ttf(s)])} />
        </Card>
        <Card title="By OWASP category">
          <List items={Object.entries(owasp).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}: ${v}`)} />
        </Card>
        <Card title="Team performance">
          <Table cols={['Member', 'Fixed', 'Reopened']} rows={Object.entries(team).map(([id, t]) => [ctx.userByName(id).name, t.fixed, t.reopened])} />
        </Card>
        <Card title="Severity distribution" className="wide">
          <div className="bars" style={{ maxWidth: 640 }}>
            {SEVS.map(s => (
              <div key={s} className={s === 'Critical' ? '' : 's'}>{ctx.reports.filter(r => r.severity === s).length} {s}<i /></div>
            ))}
          </div>
        </Card>
        <Card title="Cumulative timeline — reported vs closed (D3)" className="wide">
          <CumulativeChart reports={ctx.reports} />
          <p className="m" style={{ fontSize: 12 }}>Last 180 days across every finding you can see. The widening gap between the lines is the open backlog — open the tracker Timeline for per-finding lifecycles.</p>
        </Card>
      </Grid>
    </>
  )
}
