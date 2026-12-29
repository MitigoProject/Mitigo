import React, { useMemo } from 'react'
import { useApp, slaDaysLeft, SEVS } from '../store.jsx'
import { Card, Grid, Btn, Head, Table, SevPill, StPill, Chart, Heat, List, heatBuckets, download, refCell } from '../comps.jsx'

const inPeriod = (r, period) => {
  const age = Date.now() - new Date(r.createdAt).getTime()
  const days = { Day: 1, Week: 7, Month: 30, Year: 365 }[period] || 30
  return age <= days * 864e5
}

function statNumbers(ctx) {
  const all = ctx.reports
  const open = all.filter(r => !['Closed', 'Risk Accepted', 'Duplicate', 'False Positive', 'Draft'].includes(r.status))
  const patched = all.filter(r => r.status === 'Closed')
  const inprog = all.filter(r => ['In Progress', 'Fixed', 'Triaged', 'Assigned', 'Revalidation Requested', 'Closure Requested'].includes(r.status))
  const win = { Day: 1, Week: 7, Month: 30, Year: 365 }[ctx.period] || 30
  const nowInWin = all.filter(r => Date.now() - new Date(r.createdAt).getTime() <= win * 864e5).length
  const prevInWin = all.filter(r => {
    const age = Date.now() - new Date(r.createdAt).getTime()
    return age > win * 864e5 && age <= 2 * win * 864e5
  }).length
  const change = prevInWin ? Math.round(((nowInWin - prevInWin) / prevInWin) * 100) : (nowInWin ? 100 : 0)
  const fixTimes = all.filter(r => r.closedAt).map(r => (new Date(r.closedAt) - new Date(r.createdAt)) / 864e5)
  const avgFix = fixTimes.length ? Math.max(1, Math.round(fixTimes.reduce((a, b) => a + b, 0) / fixTimes.length)) : 6
  return { total: all.length, openCount: open.length, patched: patched.length, inprog: inprog.length, nowInWin, change, avgFix, open }
}

export function Dashboard() {
  const ctx = useApp()
  const { period } = ctx
  const stats = statNumbers(ctx)
  const rules = ctx.projectOf(ctx.projects[0]?.id) ? ctx.rulesFor(ctx.projects[0].id) : null

  const chartData = useMemo(() => {
    const win = { Day: 1, Week: 7, Month: 6, Year: 12 }[period] // buckets
    const n = period === 'Day' ? 8 : period === 'Week' ? 7 : period === 'Month' ? 6 : 12
    const size = period === 'Day' ? 3 * 36e5 : period === 'Week' ? 1 * 864e5 : period === 'Month' ? 5 * 864e5 : 30 * 864e5
    const labels = []
    const rep = [], pat = []
    for (let i = n - 1; i >= 0; i--) {
      const start = Date.now() - (i + 1) * size, end = Date.now() - i * size
      labels.push(period === 'Day'
        ? new Date(start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        : new Date(end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).replace(' ', ' '))
      rep.push(ctx.reports.filter(r => { const t = new Date(r.createdAt).getTime(); return t > start && t <= end }).length)
      pat.push(ctx.reports.filter(r => r.closedAt && new Date(r.closedAt).getTime() > start && new Date(r.closedAt).getTime() <= end).length)
    }
    return { labels, rep, pat }
  }, [ctx.reports, period])

  const heat = useMemo(() => heatBuckets(ctx.reports), [ctx.reports])
  const filtered = ctx.reports.filter(r => inPeriod(r, period))

  const myItems = ctx.reports.filter(r => r.assigneeId === ctx.user.id && !['Closed', 'Risk Accepted', 'Duplicate', 'False Positive'].includes(r.status))
  const overdue = ctx.reports.filter(r => slaDaysLeft(r, ctx.rulesFor(r.projectId)).overdue)
  const slaRows = [...myItems.map(r => [r, slaDaysLeft(r, ctx.rulesFor(r.projectId))]), ...overdue.filter(r => r.assigneeId !== ctx.user.id).map(r => [r, slaDaysLeft(r, ctx.rulesFor(r.projectId))])]
    .filter(([r]) => r.status !== 'Closed')

  const sevByAsset = ctx.assets.filter(a => a.parentId && ctx.reports.some(r => r.assetId === a.id)).slice(0, 4).map(a => {
    const rs = ctx.reports.filter(r => r.assetId === a.id)
    const c = s => rs.filter(r => r.severity === s && r.status !== 'Closed').length
    return [a.name, c('Critical'), c('High'), c('Medium'), c('Low')]
  })

  const recent = [...ctx.reports].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6)
  const tableRow = (r) => [
    refCell(r), r.title, <SevPill key="s" sev={r.severity} />, <StPill key="st" status={r.status} />,
    ctx.userByName(r.assigneeId || 'u0').name, slaLabel(r)
  ]
  const slaLabel = (r) => {
    const s = slaDaysLeft(r, ctx.rulesFor(r.projectId))
    if (['Closed', 'Risk Accepted'].includes(r.status)) return 'Done'
    if (s.overdue) return <span style={{ color: 'var(--red)' }}>Overdue</span>
    return s.left + ' days'
  }

  return (
    <>
      <Head title="Welcome back," muted={ctx.user.name.split(' ')[0]} actions={
        ['Day', 'Week', 'Month', 'Year'].map(p => <Btn key={p} kind={p === period ? 'on' : ''} onClick={() => ctx.setPeriod(p)}>{p}</Btn>)
      } />
      <div className="statgrid">
        <div>
          <p className="m">Total reported</p>
          <div className="big">{stats.nowInWin}</div>
          <p className="m">Open: {stats.openCount}. {stats.change >= 0 ? 'Up' : 'Down'} {Math.abs(stats.change)}% this {period.toLowerCase()}</p>
          <div className="row" style={{ marginTop: 12 }}>
            <Btn kind="pri" go="editor">New report</Btn>
            <Btn kind="pri" go="members">Invite member</Btn>
          </div>
        </div>
        <div className="bars">
          <div>{stats.patched} patched<i /></div>
          <div className="s">{stats.inprog} in progress (avg fix {stats.avgFix} days)<i /></div>
          <div className="o s">{stats.openCount} open<i /></div>
        </div>
      </div>
      <Grid three>
        <Card title="Reported vs patched">
          <div className="key"><span><i /></span>Reported<span><i style={{ background: 'var(--mut)' }} />Patched</span></div>
          <Chart labels={chartData.labels} series={[
            { name: 'Reported', color: 'var(--lime)', values: chartData.rep, area: true },
            { name: 'Patched', color: 'var(--mut)', values: chartData.pat, dashed: true }
          ]} />
        </Card>
        <Card title="Activity by time">
          <Heat matrix={heat.m} rowLabels={heat.rows} colLabels={heat.cols} peak={heat.peak} />
          <div className="key" style={{ justifyContent: 'flex-end', margin: '8px 0 0' }}>
            Less to more. <span><i />Peak: {heat.peak ? heat.cols[heat.peak[0]] + ' ' + heat.rows[heat.peak[1]] : '—'}</span>
          </div>
        </Card>
        <Card title="Recent vulnerabilities">
          <Table cols={['Title', 'Severity']} rows={recent.map(r => [r.title, <SevPill key="s" sev={r.severity} />])}
            onRow={() => ctx.nav('reports')} />
        </Card>
        <Card title="My assigned items and overdue SLA" className="wide">
          {slaRows.length === 0
            ? <p className="m">Nothing assigned to you and no SLA breaches. Enjoy the calm.</p>
            : <Table cols={['ID', 'Title', 'Severity', 'Status', 'Assignee', 'SLA']} rows={slaRows.map(([r]) => tableRow(r))}
              onRow={(r) => ctx.nav('report/' + r[0].props['data-id'])} />}
        </Card>
        <Card title="Recent notifications">
          {ctx.notifications.filter(n => n.userId === ctx.user.id).slice(0, 4).map(n => (
            <p className="folder" key={n.id} style={{ cursor: 'pointer' }} onClick={() => { if (n.reportId) { const rep = ctx.reports.find(x => x.id === n.reportId); if (rep) ctx.nav('report/' + rep.id) } }}>
              {!n.read && <span style={{ color: 'var(--lime)', marginRight: 8 }}>●</span>}{n.text} <span className="m" style={{ fontSize: 12 }}>· {new Date(n.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
            </p>
          ))}
          {ctx.notifications.filter(n => n.userId === ctx.user.id).length === 0 && <p className="m">No notifications yet.</p>}
        </Card>
        <Card title="Team activity">
          <List items={ctx.audit.slice(0, 5).map(a => `${ctx.userByName(a.who).name} ${a.action.toLowerCase()} ${a.item}`)} />
        </Card>
        <Card title="Severity by asset">
          <Table cols={['Asset', 'Crit', 'High', 'Med', 'Low']} rows={sevByAsset} />
        </Card>
      </Grid>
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
      </Grid>
    </>
  )
}
