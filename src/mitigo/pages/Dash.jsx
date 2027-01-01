import React, { useMemo, useState } from "react";
import { useApp, slaDaysLeft, SEVS } from "../store.jsx";
import { Icon } from "../icons.jsx";
import {
  Card,
  Grid,
  Btn,
  Head,
  Table,
  SevPill,
  Chart,
  Heat,
  List,
  heatBuckets,
  download,
  refCell,
} from "../comps.jsx";
import { Kpi, Donut, HBars, VBars, SEV_COLOR } from "../charts.jsx";
import {
  dashboardMetrics,
  isOpen,
  attentionQueues,
  executiveSummary,
  mttrTrends,
  slaBurndown,
  assetHeatmap,
  cweCoverage,
  dormantFindings,
  retestPassRate,
  periodCompare,
} from "../metrics.js";
import { CumulativeChart } from "../tracker-viz.jsx";

const BUCKETS = {
  Day: [8, 3 * 36e5],
  Week: [7, 864e5],
  Month: [6, 5 * 864e5],
  Year: [12, 30.42 * 864e5],
};

function trend(reports, period) {
  const [n, size] = BUCKETS[period] || BUCKETS.Month;
  const now = Date.now();
  const labels = [],
    reported = [],
    patched = [];
  const within = (iso, a, b) => {
    const t = new Date(iso).getTime();
    return t > a && t <= b;
  };
  for (let i = n - 1; i >= 0; i--) {
    const start = now - (i + 1) * size,
      end = now - i * size;
    labels.push(
      period === "Day"
        ? new Date(start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
        : period === "Year"
          ? new Date(end).toLocaleDateString("en-GB", { month: "short" })
          : new Date(end).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
    );
    reported.push(
      reports.filter((r) => r.status !== "Draft" && within(r.createdAt, start, end)).length,
    );
    patched.push(reports.filter((r) => r.closedAt && within(r.closedAt, start, end)).length);
  }
  return { labels, reported, patched };
}

const Section = ({ title, children }) => (
  <section className="dsec">
    <h2>{title}</h2>
    <div className="dgrid">{children}</div>
  </section>
);

export function Dashboard() {
  const ctx = useApp();
  const { period, reports } = ctx;
  const [projectFilter, setProjectFilter] = useState("all");
  const [startedDismissed, setStartedDismissed] = useState(() => {
    try {
      return localStorage.getItem("mitigo-dash-started") === "1";
    } catch {
      return false;
    }
  });
  const dismissStarted = () => {
    setStartedDismissed(true);
    try {
      localStorage.setItem("mitigo-dash-started", "1");
    } catch {}
  };

  const scopedReports = useMemo(
    () =>
      projectFilter === "all" ? reports : reports.filter((r) => r.projectId === projectFilter),
    [projectFilter, reports],
  );
  const scopedProjects = useMemo(
    () =>
      projectFilter === "all" ? ctx.projects : ctx.projects.filter((p) => p.id === projectFilter),
    [projectFilter, ctx.projects],
  );
  const scopedAssets = useMemo(
    () =>
      projectFilter === "all"
        ? ctx.assets
        : ctx.assets.filter((a) => a.projectId === projectFilter),
    [projectFilter, ctx.assets],
  );
  const rulesFor = ctx.rulesFor;
  const m = useMemo(
    () => dashboardMetrics(scopedReports, rulesFor, period),
    [scopedReports, rulesFor, period],
  );
  const t = useMemo(() => trend(scopedReports, period), [scopedReports, period]);
  const heat = useMemo(() => heatBuckets(scopedReports), [scopedReports]);
  const per = period.toLowerCase();

  const exportCsv = () => {
    const cell = (v) => {
      const s = String(v ?? "");
      return `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replaceAll('"', '""')}"`;
    };
    const rows = [["id", "title", "severity", "status", "asset", "assignee", "created"]].concat(
      scopedReports.map((r) => [
        r.refId,
        r.title,
        r.severity,
        r.status,
        ctx.assetName(r.assetId),
        ctx.userByName(r.assigneeId || "u0").name,
        r.createdAt,
      ]),
    );
    download(
      "mitigo-dashboard.csv",
      "\uFEFF" + rows.map((x) => x.map(cell).join(",")).join("\r\n"),
      "text/csv",
    );
    ctx.say("Dashboard CSV downloaded");
  };

  const sevItems = m.bySeverity.map((s) => ({ ...s, color: SEV_COLOR[s.label] }));

  // Bucket the open findings once (was: one full scan of the report list per
  // asset per severity - O(assets x severities x reports) on every render).
  const assetRows = useMemo(() => {
    const open = new Map();
    for (const r of scopedReports) {
      if (!isOpen(r)) continue;
      let cur = open.get(r.assetId);
      if (!cur) {
        cur = { total: 0, sev: Object.create(null) };
        open.set(r.assetId, cur);
      }
      cur.total += 1;
      cur.sev[r.severity] = (cur.sev[r.severity] || 0) + 1;
    }
    return scopedAssets
      .map((a) => {
        const row = open.get(a.id);
        return {
          label: a.name,
          count: row?.total || 0,
          parts: SEVS.map((s) => ({ name: s, color: SEV_COLOR[s], value: row?.sev?.[s] || 0 })),
        };
      })
      .filter((a) => a.count)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [scopedAssets, scopedReports]);

  // One pass per render instead of one filter per project and per severity.
  const projectRows = useMemo(() => {
    const open = new Map(),
      closed = new Map();
    for (const r of scopedReports) {
      if (r.status === "Draft") continue;
      const bucket = isOpen(r) ? open : closed;
      bucket.set(r.projectId, (bucket.get(r.projectId) || 0) + 1);
    }
    return scopedProjects.map((p) => ({
      label: p.name,
      parts: [
        { name: "Open", color: "var(--pur)", value: open.get(p.id) || 0 },
        { name: "Closed or dismissed", color: "var(--lime)", value: closed.get(p.id) || 0 },
      ],
    }));
  }, [scopedProjects, scopedReports]);

  const ttcRows = useMemo(
    () =>
      SEVS.map((sev) => {
        let total = 0,
          n = 0;
        for (const r of scopedReports) {
          if (r.severity !== sev || !r.closedAt || !r.createdAt) continue;
          total += (new Date(r.closedAt) - new Date(r.createdAt)) / 864e5;
          n += 1;
        }
        if (!n) return null;
        return {
          label: sev,
          parts: [{ name: sev, value: Math.round((total / n) * 10) / 10, color: SEV_COLOR[sev] }],
        };
      }).filter(Boolean),
    [scopedReports],
  );

  const exec = useMemo(() => executiveSummary(scopedReports, rulesFor), [scopedReports, rulesFor]);
  const slaLabel = (r) => {
    const s = slaDaysLeft(r, ctx.rulesFor(r.projectId));
    if (["Closed", "Risk Accepted"].includes(r.status)) return "Done";
    if (s.overdue) return <span style={{ color: "var(--red)" }}>Overdue</span>;
    return s.left + " days";
  };

  const { groups: attentionGroups, total: attentionCount } = useMemo(
    () => attentionQueues(scopedReports, rulesFor, ctx.user?.id),
    [scopedReports, rulesFor, ctx.user?.id],
  );
  const visibleGroups = attentionGroups.filter((g) => g.rows.length);

  const teamCount = useMemo(() => {
    const ids = new Set(ctx.projects.map((p) => p.id));
    return ctx.members.filter((mb) => ids.has(mb.projectId)).length;
  }, [ctx.members, ctx.projects]);
  const startSteps = [
    {
      label: "Create your first project",
      done: ctx.projects.length > 0,
      go: "projects",
      cta: "Projects",
    },
    { label: "Invite your team", done: teamCount > 1, go: "members", cta: "Invite member" },
    {
      label: "File your first finding",
      done: reports.some((r) => r.status !== "Draft"),
      go: "editor",
      cta: "New report",
    },
  ];
  const showStarted = !startedDismissed && startSteps.some((s) => !s.done);

  const recent = useMemo(
    () =>
      [...scopedReports].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6),
    [scopedReports],
  );
  const notes = useMemo(
    () => ctx.notifications.filter((n) => n.userId === ctx.user?.id).slice(0, 5),
    [ctx.notifications, ctx.user?.id],
  );
  const teamActivity = useMemo(
    () =>
      (ctx.audit || [])
        .filter((a) => projectFilter === "all" || a.projectId === projectFilter)
        .slice(0, 6),
    [ctx.audit, projectFilter],
  );

  return (
    <>
      <Head
        title="Welcome back,"
        muted={ctx.user.name.split(" ")[0]}
        actions={
          <>
            <select
              aria-label="Filter dashboard by project"
              value={projectFilter}
              style={{ width: "auto" }}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="all">All projects</option>
              {ctx.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {["Day", "Week", "Month", "Year"].map((p) => (
              <Btn key={p} kind={p === period ? "on" : ""} onClick={() => ctx.setPeriod(p)}>
                {p}
              </Btn>
            ))}
            <Btn onClick={exportCsv}>Export CSV</Btn>
            <Btn kind="pri" go="editor">
              New report
            </Btn>
            <Btn go="members">Invite member</Btn>
          </>
        }
      />

      {showStarted && (
        <div style={{ marginBottom: 22 }}>
          <Card title="Getting started" sub="three steps to a useful dashboard">
            {startSteps.map((s) => (
              <div key={s.label} className={"start-step" + (s.done ? " done" : "")}>
                <span className="start-mark">{s.done ? "✓" : ""}</span>
                <span className="start-label">{s.label}</span>
                {!s.done && (
                  <span className="start-action">
                    <Btn go={s.go}>{s.cta}</Btn>
                  </span>
                )}
              </div>
            ))}
            <div className="row dash-foot-link">
              <a className="btnlink" href="/docs">
                Read the guide
              </a>
              <Btn onClick={dismissStarted}>Dismiss</Btn>
            </div>
          </Card>
        </div>
      )}

      <div className="kpis">
        <Kpi
          label={`Reported this ${per}`}
          value={m.inWindow}
          onClick={() => ctx.nav("reports")}
          note={`${m.change >= 0 ? "Up" : "Down"} ${Math.abs(m.change)}% on the ${per} before`}
        />
        <Kpi
          label="Open now"
          value={m.open}
          onClick={() => ctx.nav("reports")}
          note={`of ${m.total} findings`}
        />
        <Kpi
          label="Overdue SLA"
          value={m.overdue}
          tone={m.overdue ? "bad" : ""}
          onClick={() => ctx.nav("reports")}
          note={m.overdue ? "Past the fix deadline" : "Nothing past deadline"}
        />
        <Kpi
          label="Closed"
          value={m.closed}
          tone="good"
          onClick={() => ctx.nav("reports")}
          note={`${m.closureRate}% closure rate`}
        />
        <Kpi
          label="Average time to fix"
          value={m.avgFix === null ? "-" : m.avgFix < 1 ? "<1d" : m.avgFix + "d"}
          note={m.avgFix === null ? "No closed findings yet" : "From report to closure"}
        />
      </div>

      <Section title="Needs attention">
        <Card
          className="span12"
          title={
            attentionCount
              ? `${attentionCount} finding${attentionCount === 1 ? "" : "s"} need${attentionCount === 1 ? "s" : ""} attention`
              : "All clear"
          }
          sub={projectFilter === "all" ? "across your projects" : "in this project"}
        >
          {visibleGroups.length === 0 ? (
            <p className="m">Nothing overdue, unassigned or waiting on you. Enjoy the calm.</p>
          ) : (
            <div className="attn-grid">
              {visibleGroups.map((g) => (
                <div key={g.key} className={"attn-group" + (g.bad ? " bad" : "")}>
                  <div className="attn-head">
                    <b>{g.label}</b>
                    <span className="pillnum">{g.rows.length}</span>
                  </div>
                  {g.rows.slice(0, 4).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="attn-item"
                      onClick={() => ctx.nav("report/" + r.id)}
                    >
                      <span className="attn-title">
                        {r.refId} · {r.title}
                      </span>
                      <span className="attn-meta">
                        <span className={r.severity}>{r.severity}</span> · {r.status} ·{" "}
                        {slaLabel(r)} · {ctx.userByName(r.assigneeId || "u0").name}
                      </span>
                    </button>
                  ))}
                  {g.rows.length > 4 && (
                    <button type="button" className="attn-item" onClick={() => ctx.nav("reports")}>
                      <span className="attn-meta">+ {g.rows.length - 4} more in the tracker →</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {visibleGroups.length > 0 && (
            <div className="dash-foot-link">
              <Btn go="reports">Open the tracker</Btn>
            </div>
          )}
        </Card>
      </Section>

      <Section title="Trends">
        <Card title="Reported vs patched" sub={`Past ${per}`} className="span8">
          <div className="key">
            <span>
              <i />
              Reported
            </span>
            <span>
              <i style={{ background: "var(--mut)" }} />
              Patched
            </span>
          </div>
          <Chart
            width={640}
            height={240}
            labels={t.labels}
            series={[
              { name: "Reported", color: "var(--lime)", values: t.reported, area: true },
              { name: "Patched", color: "var(--mut)", values: t.patched, dashed: true },
            ]}
          />
        </Card>
        <Card title="Open by severity" className="span4">
          {m.open ? (
            <Donut items={sevItems} caption="open" />
          ) : (
            <p className="m">No open findings yet.</p>
          )}
        </Card>
      </Section>

      <Section title="Risk at a glance">
        <Card title="Open by severity" sub="live findings per severity" className="span8">
          {m.open ? <VBars items={sevItems} /> : <p className="m">No open findings yet.</p>}
        </Card>
        <Card title="SLA health" className="span4">
          {m.open ? (
            <Donut
              caption="on time"
              center={Math.round((m.onTrack / m.open) * 100) + "%"}
              items={[
                { label: "On track", value: m.onTrack, color: "var(--ok)" },
                { label: "Overdue", value: m.overdue, color: "var(--red)" },
              ]}
            />
          ) : (
            <p className="m">No open findings to measure yet.</p>
          )}
        </Card>
      </Section>

      <Section title="Risk breakdown">
        <Card title="Executive summary" sub="open risk at a glance" className="span12">
          <div className="stat-row">
            <div className="stat-tile">
              <b>{exec.open}</b>
              <span>Open findings</span>
            </div>
            <div className="stat-tile">
              <b style={{ color: exec.overdue ? "var(--red)" : undefined }}>{exec.overdue}</b>
              <span>SLA overdue</span>
            </div>
            <div className="stat-tile">
              <b>{exec.mttrDays ?? "-"}d</b>
              <span>Average days to close</span>
            </div>
            <div className="stat-tile">
              <b>
                +{exec.newLast30} / -{exec.closedLast30}
              </b>
              <span>New / closed (30d)</span>
            </div>
          </div>
          <p style={{ marginTop: 8 }}>
            {SEVS.map((s) => (
              <span key={s} className="p" style={{ marginRight: 6 }}>
                {s}: {exec.bySeverity[s] || 0}
              </span>
            ))}
          </p>
          {exec.topAssets.length > 0 && (
            <p className="m" style={{ fontSize: 12.5, marginTop: 6 }}>
              Hottest assets:{" "}
              {exec.topAssets
                .map(
                  (a) =>
                    `${ctx.assets.find((x) => x.id === a.assetId)?.name || a.assetId} (${a.count})`,
                )
                .join(" · ")}
            </p>
          )}
        </Card>
        <Card title="Findings by status" className="span4">
          <HBars
            rows={m.byStatus.map((s) => ({
              label: s.label,
              parts: [{ name: s.label, value: s.value, color: "var(--pur)" }],
            }))}
            empty="No findings yet."
          />
        </Card>
        <Card title="Age of open findings" className="span4">
          {m.open ? <VBars items={m.ageing} /> : <p className="m">No open findings yet.</p>}
        </Card>
        <Card title="Top vulnerability types" className="span4">
          <HBars
            rows={m.byType.map((s) => ({
              label: s.label,
              parts: [{ name: s.label, value: s.value, color: "var(--lil)" }],
            }))}
          />
        </Card>
        <Card title="Open findings by asset" className="span4">
          <HBars rows={assetRows} empty="No open findings on any asset." />
        </Card>
        <Card title="Projects" sub="open and closed" className="span4">
          <HBars rows={projectRows} empty="No projects yet." />
        </Card>
        <Card title="Time to close by severity" sub="avg days, report to closure" className="span4">
          <HBars rows={ttcRows} empty="No closed findings yet." />
        </Card>
      </Section>

      <Section title="Recent">
        <Card title="Recent vulnerabilities" className="span6">
          {recent.length === 0 ? (
            <p className="m">
              No findings yet{projectFilter !== "all" ? " in this project" : ""}
              {ctx.projects.length === 0
                ? " - create a project, then file your first report."
                : "."}
            </p>
          ) : (
            <>
              <Table
                cols={["ID", "Title", "Severity"]}
                rows={recent.map((r) => [
                  refCell(r),
                  r.title,
                  <SevPill key="s" sev={r.severity} />,
                ])}
                onRow={(r) => ctx.nav("report/" + r[0].props["data-id"])}
              />
              <div className="dash-foot-link">
                <Btn go="reports">Open the tracker</Btn>
              </div>
            </>
          )}
        </Card>
        <Card title="Recent notifications" className="span6">
          {notes.map((n) => (
            <p
              className="folder"
              key={n.id}
              style={{ cursor: "pointer" }}
              onClick={() => {
                if (n.reportId) {
                  const rep = reports.find((x) => x.id === n.reportId);
                  if (rep) ctx.nav("report/" + rep.id);
                }
              }}
            >
              {!n.read && <span style={{ color: "var(--lime)", marginRight: 8 }}>●</span>}
              {n.text}{" "}
              <span className="m" style={{ fontSize: 12 }}>
                · {new Date(n.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </span>
            </p>
          ))}
          {notes.length === 0 && <p className="m">No notifications yet.</p>}
          <div className="dash-foot-link">
            <Btn go="notifications">View all notifications</Btn>
          </div>
        </Card>
      </Section>

      <Section title="Activity">
        <Card title="Reports by day and time" className="span6">
          <Heat matrix={heat.m} rowLabels={heat.rows} colLabels={heat.cols} peak={heat.peak} />
          <div className="key" style={{ justifyContent: "flex-end", margin: "8px 0 0" }}>
            Less to more.{" "}
            <span>
              <i />
              Peak: {heat.peak ? heat.cols[heat.peak[0]] + " " + heat.rows[heat.peak[1]] : "-"}
            </span>
          </div>
        </Card>
        <Card title="Team activity" className="span6">
          {teamActivity.length === 0 && (
            <p className="m">No activity yet{projectFilter !== "all" ? " in this project" : ""}.</p>
          )}
          <List
            items={teamActivity.map(
              (a) => `${ctx.userByName(a.who).name} ${a.action.toLowerCase()} ${a.item}`,
            )}
          />
          {teamActivity.length > 0 && (
            <div className="dash-foot-link">
              <Btn go="audit">Open audit log</Btn>
            </div>
          )}
        </Card>
      </Section>
    </>
  );
}

const ANALYTICS_SECTIONS = [
  {
    id: "overview",
    icon: "dashboard",
    label: "Overview",
    note: "Headline numbers: severity mix, time to fix and SLA burndown.",
  },
  {
    id: "trends",
    icon: "activity",
    label: "Trends",
    note: "How the backlog moves over time - monthly closes and the cumulative line.",
  },
  {
    id: "breakdown",
    icon: "reports",
    label: "Breakdown",
    note: "Where findings sit: by asset, by OWASP/CWE, by person.",
  },
  {
    id: "quality",
    icon: "shield",
    label: "Quality & aging",
    note: "Retest outcomes, dormant findings and this month vs last month.",
  },
];

function initialAnalyticsSection() {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("tab");
    if (fromUrl && ANALYTICS_SECTIONS.some((s) => s.id === fromUrl)) return fromUrl;
  } catch {
    /* no URL: fall through */
  }
  return ANALYTICS_SECTIONS[0].id;
}

export function Analytics() {
  const ctx = useApp();
  const live = ctx.reports.filter((r) => !r.deletedAt);
  const closed = live.filter((r) => r.closedAt);
  const trends = mttrTrends(live, { months: 6 });
  const burndown = slaBurndown(live, ctx.rulesFor, { days: 30 });
  const heat = assetHeatmap(live, (r) =>
    ctx.assetName(r.assetId) !== "-" ? ctx.assetName(r.assetId) : r.endpoint || "Unassigned",
  );
  const cwe = cweCoverage(live);
  const dormant = dormantFindings(live, { days: 90 });
  const retest = retestPassRate(live);
  const compare = periodCompare(live, { days: 30 });
  const [tab, setTab] = useState(initialAnalyticsSection);
  const pick = (id) => {
    setTab(id);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("tab", id);
      window.history.replaceState(null, "", u.toString());
    } catch {
      /* history unavailable: the in-memory selection still applies */
    }
  };
  const current = ANALYTICS_SECTIONS.find((s) => s.id === tab) || ANALYTICS_SECTIONS[0];
  const ttf = (sev) => {
    const rs = closed.filter((r) => r.severity === sev);
    if (!rs.length) return ["-", ctx.rulesFor(ctx.projects[0]?.id || "").sla[sev] + " days"];
    const avg = Math.round(
      rs.reduce((a, r) => a + (new Date(r.closedAt) - new Date(r.createdAt)) / 864e5, 0) /
        rs.length,
    );
    return [avg + " days", (ctx.rulesFor(ctx.projects[0]?.id || "").sla[sev] || 30) + " days"];
  };
  const owasp = {};
  ctx.reports.forEach((r) => {
    if (r.owasp) owasp[r.owasp] = (owasp[r.owasp] || 0) + 1;
  });
  const team = {};
  ctx.reports.forEach((r) => {
    if (r.closedAt && r.assigneeId) {
      team[r.assigneeId] = team[r.assigneeId] || { fixed: 0, reopened: 0 };
      team[r.assigneeId].fixed++;
      if (r.status === "Reopened") team[r.assigneeId].reopened++;
    }
  });
  const csv = () => {
    const cell = (v) => {
      const s = String(v ?? "");
      return `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replaceAll('"', '""')}"`;
    };
    const rows = [["id", "title", "severity", "status", "asset", "assignee", "created"]].concat(
      ctx.reports.map((r) => [
        r.refId,
        r.title,
        r.severity,
        r.status,
        ctx.assetName(r.assetId),
        ctx.userByName(r.assigneeId || "u0").name,
        r.createdAt,
      ]),
    );
    download(
      "mitigo-analytics.csv",
      "\uFEFF" + rows.map((x) => x.map(cell).join(",")).join("\r\n"),
      "text/csv",
    );
    ctx.say("Analytics CSV downloaded");
  };
  const sevItems = SEVS.map((s) => ({
    label: s,
    value: ctx.reports.filter((r) => r.severity === s).length,
    color: SEV_COLOR[s],
  }));
  return (
    <>
      <Head title="Analytics" muted={current.label} actions={<Btn onClick={csv}>Export CSV</Btn>} />
      <nav className="page-tabs" aria-label="Analytics sections">
        {ANALYTICS_SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={"page-tab" + (s.id === tab ? " on" : "")}
            aria-current={s.id === tab ? "page" : undefined}
            onClick={() => pick(s.id)}
          >
            <Icon name={s.icon} size={15} />
            {s.label}
          </button>
        ))}
      </nav>
      <p className="m set-note">{current.note}</p>

      {tab === "overview" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Time to fix" className="span6">
              <Table
                cols={["Severity", "Average", "SLA"]}
                rows={SEVS.filter((s) => s !== "Info").map((s) => [s, ...ttf(s)])}
              />
            </Card>
            <Card title="Team performance" className="span6">
              {Object.keys(team).length ? (
                <Table
                  cols={["Member", "Fixed", "Reopened"]}
                  rows={Object.entries(team).map(([id, t]) => [
                    ctx.userByName(id).name,
                    t.fixed,
                    t.reopened,
                  ])}
                />
              ) : (
                <p className="m">Nothing closed yet, so there is no team performance to show.</p>
              )}
            </Card>
            <Card title="Severity distribution" className="span8">
              <VBars items={sevItems} />
            </Card>
            <Card title="SLA burndown (last 30 days)" className="span4">
              <List items={burndown.slice(-7).map((b) => `${b.day}: ${b.overdue} overdue`)} />
              <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
                Overdue open findings at each day-end. Falling is good.
              </p>
            </Card>
          </div>
        </section>
      )}

      {tab === "trends" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Mean time to close by month" className="span6">
              <Table
                cols={["Month", ...SEVS]}
                rows={trends.map((b) => [
                  b.month,
                  ...SEVS.map((s) => (b.by[s] == null ? "-" : b.by[s] + "d")),
                ])}
              />
              <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
                Average days from report to Closed, per severity. Dash means nothing closed that
                month.
              </p>
            </Card>
            <Card title="This month vs last month" className="span6">
              <List
                items={[
                  `New findings: ${compare.newCur} (was ${compare.newPrev})`,
                  `Closed: ${compare.closedCur} (was ${compare.closedPrev})`,
                  compare.newCur > compare.newPrev
                    ? "Influx is rising - check triage capacity."
                    : "Influx is stable or falling.",
                ]}
              />
            </Card>
            <Card title="Cumulative timeline - reported vs closed (D3)">
              <CumulativeChart reports={ctx.reports} />
              <p className="m" style={{ fontSize: 12 }}>
                Last 180 days across every finding you can see. The widening gap between the lines
                is the open backlog - open the tracker Timeline for per-finding lifecycles.
              </p>
            </Card>
          </div>
        </section>
      )}

      {tab === "breakdown" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Findings by asset" className="span6">
              {heat.length ? (
                <Table
                  cols={["Asset", "Open", "Crit", "High", "Med"]}
                  rows={heat.map((h) => [
                    h.asset,
                    h.total,
                    h.bySeverity.Critical || 0,
                    h.bySeverity.High || 0,
                    h.bySeverity.Medium || 0,
                  ])}
                />
              ) : (
                <p className="m">No findings yet.</p>
              )}
            </Card>
            <Card title="By OWASP category" className="span6">
              {Object.keys(owasp).length ? (
                <List
                  items={Object.entries(owasp)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([k, v]) => `${k}: ${v}`)}
                />
              ) : (
                <p className="m">No OWASP categories tagged yet.</p>
              )}
            </Card>
            <Card title="CWE / OWASP coverage" className="span6">
              {cwe.length ? (
                <List items={cwe.map((c) => `${c.key}: ${c.count}`)} />
              ) : (
                <p className="m">No CWE or OWASP tags on findings yet.</p>
              )}
            </Card>
          </div>
        </section>
      )}

      {tab === "quality" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Retest pass rate by assignee" className="span6">
              {retest.length ? (
                <Table
                  cols={["Assignee", "Requested", "Passed", "Failed", "Pass %"]}
                  rows={retest.map((r) => [
                    r.assigneeId ? ctx.userByName(r.assigneeId).name : "Unassigned",
                    r.requested,
                    r.passed,
                    r.failed,
                    r.rate + "%",
                  ])}
                />
              ) : (
                <p className="m">No revalidation outcomes recorded yet.</p>
              )}
            </Card>
            <Card title="Dormant findings (no activity 90+ days)" className="span6">
              {dormant.length ? (
                <Table
                  cols={["Ref", "Title", "Idle"]}
                  rows={dormant.slice(0, 8).map((r) => [
                    <Btn key="b" onClick={() => ctx.nav("report/" + r.id)}>
                      {r.refId}
                    </Btn>,
                    r.title,
                    r.idleDays + " days",
                  ])}
                />
              ) : (
                <p className="m">Nothing is dormant. Nice.</p>
              )}
            </Card>
          </div>
        </section>
      )}
    </>
  );
}
