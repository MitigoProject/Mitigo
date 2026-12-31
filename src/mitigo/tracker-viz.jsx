import React, { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { useApp, SEVS, FLOW } from "./store.jsx";
import { Card, Btn, Head, Sel, Empty, ChkOne } from "./comps.jsx";
import {
  buildGraphData,
  buildTimelineData,
  cumulativeSeries,
  adjacencyOf,
  SEV_HEX,
  STATUS_HEX,
} from "./tracker-data.js";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const DAY = 864e5;
const fmtDay = (t) => d3.timeFormat("%d %b %Y")(new Date(t));

function useTip() {
  const ref = useRef(null);
  const show = (wrap, html, event) => {
    const tip = ref.current;
    if (!tip || !wrap) return;
    const box = wrap.getBoundingClientRect();
    tip.innerHTML = html;
    tip.style.opacity = "1";
    tip.style.left = Math.min(box.width - 270, Math.max(6, event.clientX - box.left + 14)) + "px";
    tip.style.top = Math.max(6, event.clientY - box.top - 10) + "px";
  };
  const hide = () => {
    if (ref.current) ref.current.style.opacity = "0";
  };
  return { ref, show, hide };
}

const nodeFill = (n) =>
  n.kind === "report"
    ? SEV_HEX[n.severity] || "#8b8b93"
    : n.kind === "asset"
      ? "#7c3aed"
      : n.kind === "person"
        ? n.role === "Reporter"
          ? "#d9f560"
          : "#4ade80"
        : "#8b8b93";

function nodeTip(n, reportsById) {
  if (n.kind === "report") {
    const r = reportsById.get(n.reportId);
    return `<b>${esc(n.refId)} - ${esc(n.title)}</b><br>${esc(n.severity)} · ${esc(n.status)}${r?.assetId ? "" : ""}<br><span style="color:var(--mut)">Click to open the finding</span>`;
  }
  if (n.kind === "asset")
    return `<b>${esc(n.label)}</b><br><span style="color:var(--mut)">Asset · ${n.degree} linked finding(s)</span>`;
  if (n.kind === "person")
    return `<b>${esc(n.label)}</b><br><span style="color:var(--mut)">${esc(n.role)} on ${n.degree} finding(s)</span>`;
  return `<b>${esc(n.label)}</b><br><span style="color:var(--mut)">Finding type · ${n.degree} finding(s)</span>`;
}

export function GraphChart({ data, reportsById, onOpen, height = 540, resetKey = 0 }) {
  const wrapRef = useRef(null);
  const tip = useTip();
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || !data.nodes.length) return undefined;
    const W = wrap.clientWidth || 800;
    const H = height;
    const nodes = data.nodes.map((n) => ({ ...n }));
    const links = data.links.map((l) => ({ ...l }));
    const adj = adjacencyOf(data.links);
    const svg = d3
      .select(wrap)
      .html("")
      .append("svg")
      .attr("viewBox", `0 0 ${W} ${H}`)
      .attr("role", "img")
      .attr("aria-label", `Finding graph with ${nodes.length} nodes`);
    const g = svg.append("g");
    svg.call(
      d3
        .zoom()
        .scaleExtent([0.25, 4])
        .on("zoom", (e) => g.attr("transform", e.transform)),
    );
    const sim = d3
      .forceSimulation(nodes)
      .force(
        "link",
        d3
          .forceLink(links)
          .id((d) => d.id)
          .distance((l) => (l.rel === "asset" ? 95 : 75))
          .strength(0.55),
      )
      .force(
        "charge",
        d3.forceManyBody().strength((n) => (n.kind === "report" ? -150 : -230)),
      )
      .force("center", d3.forceCenter(W / 2, H / 2))
      .force(
        "collide",
        d3
          .forceCollide()
          .radius((n) => n.r + 5)
          .iterations(2),
      );
    const linkSel = g
      .append("g")
      .selectAll("line")
      .data(links)
      .join("line")
      .attr("stroke", "#3a3a40")
      .attr("stroke-width", 1)
      .attr("opacity", 0.75);
    const nodeG = g.append("g").selectAll("g").data(nodes).join("g").attr("cursor", "pointer");
    nodeG
      .append("circle")
      .attr("r", (n) => n.r)
      .attr("fill", nodeFill)
      .attr("stroke", "#0b0b0d")
      .attr("stroke-width", 1.2);
    nodeG
      .append("text")
      .text((n) => n.label)
      .attr("text-anchor", "middle")
      .attr("dy", (n) => (n.kind === "report" ? n.r + 13 : -n.r - 5))
      .attr("font-size", (n) => (n.kind === "report" ? 9 : 10.5))
      .attr("fill", (n) => (n.kind === "report" ? "#8b8b93" : "#d4d4d8"))
      .style("pointer-events", "none");
    nodeG
      .on("mouseenter", (e, n) => {
        const keep = new Set([n.id, ...(adj.get(n.id) || [])]);
        nodeG.attr("opacity", (d) => (keep.has(d.id) ? 1 : 0.14));
        linkSel.attr("opacity", (l) => (l.source.id === n.id || l.target.id === n.id ? 1 : 0.08));
        tip.show(wrap, nodeTip(n, reportsById), e);
      })
      .on("mousemove", (e, n) => tip.show(wrap, nodeTip(n, reportsById), e))
      .on("mouseleave", () => {
        nodeG.attr("opacity", 1);
        linkSel.attr("opacity", 0.75);
        tip.hide();
      })
      .on("click", (e, n) => {
        if (n.kind === "report" && onOpen) onOpen(n.reportId);
      })
      .call(
        d3
          .drag()
          .on("start", (e, n) => {
            if (!e.active) sim.alphaTarget(0.3).restart();
            n.fx = n.x;
            n.fy = n.y;
          })
          .on("drag", (e, n) => {
            n.fx = e.x;
            n.fy = e.y;
          })
          .on("end", (e, n) => {
            if (!e.active) sim.alphaTarget(0);
            if (!e.altKey) {
              n.fx = null;
              n.fy = null;
            }
          }),
      );
    sim.on("tick", () => {
      linkSel
        .attr("x1", (l) => l.source.x)
        .attr("y1", (l) => l.source.y)
        .attr("x2", (l) => l.target.x)
        .attr("y2", (l) => l.target.y);
      nodeG.attr("transform", (n) => `translate(${n.x},${n.y})`);
    });
    return () => {
      sim.stop();
      wrap.innerHTML = "";
    };
  }, [data, height, resetKey]);
  if (!data.nodes.length) return <p className="m">No findings to draw yet.</p>;
  return (
    <div className="viz" ref={wrapRef}>
      <div className="viz-tip" ref={tip.ref} aria-hidden="true" />
    </div>
  );
}

export function TimelineChart({ rows, onOpen, rowH = 26 }) {
  const wrapRef = useRef(null);
  const tip = useTip();
  const key = rows.map((r) => r.id + (r.closed ? "c" : "o")).join(",");
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || !rows.length) return undefined;
    const W = wrap.clientWidth || 800;
    const labelW = 92,
      top = 30,
      bottom = 32;
    const H = top + rows.length * rowH + bottom;
    const nowMs = Date.now();
    const lo = Math.min(...rows.map((r) => Math.min(r.createdAt, r.dueAt)));
    const hi = Math.max(...rows.map((r) => Math.max(r.endAt, r.dueAt, nowMs)));
    const x = d3
      .scaleTime()
      .domain([lo - DAY, hi + DAY])
      .range([labelW, W - 14])
      .nice();
    const y = d3
      .scaleBand()
      .domain(rows.map((r) => r.id))
      .range([top, H - bottom])
      .padding(0.28);
    const svg = d3
      .select(wrap)
      .html("")
      .append("svg")
      .attr("viewBox", `0 0 ${W} ${H}`)
      .attr("role", "img")
      .attr("aria-label", `Lifecycle timeline for ${rows.length} findings`);
    const axis = svg
      .append("g")
      .attr("transform", `translate(0,${H - bottom})`)
      .call(
        d3
          .axisBottom(x)
          .ticks(Math.min(8, Math.max(2, rows.length)))
          .tickFormat(d3.timeFormat("%d %b"))
          .tickSizeInner(-(H - top - bottom))
          .tickSizeOuter(0),
      );
    axis.select(".domain").attr("stroke", "#3a3a40");
    axis.selectAll(".tick line").attr("stroke", "#262629").attr("stroke-dasharray", "2 4");
    axis.selectAll("text").attr("fill", "#8b8b93").attr("font-size", 10);
    if (nowMs >= x.domain()[0].getTime() && nowMs <= x.domain()[1].getTime())
      svg
        .append("line")
        .attr("x1", x(nowMs))
        .attr("x2", x(nowMs))
        .attr("y1", top - 6)
        .attr("y2", H - bottom)
        .attr("stroke", "#d9f560")
        .attr("stroke-dasharray", "3 3")
        .attr("opacity", 0.8);
    for (const row of rows) {
      const cy = y(row.id) + y.bandwidth() / 2;
      const grp = svg.append("g").attr("cursor", onOpen ? "pointer" : "default");
      grp
        .append("text")
        .attr("x", labelW - 8)
        .attr("y", cy + 3.5)
        .attr("text-anchor", "end")
        .attr("fill", SEV_HEX[row.severity] || "#8b8b93")
        .attr("font-size", 11)
        .text(row.refId);
      for (const seg of row.segments) {
        const w = Math.max(2.5, x(seg.to) - x(seg.from));
        grp
          .append("rect")
          .attr("x", x(seg.from))
          .attr("y", cy - y.bandwidth() * 0.27)
          .attr("width", w)
          .attr("height", y.bandwidth() * 0.54)
          .attr("rx", 3)
          .attr("fill", STATUS_HEX[seg.status] || "#8b8b93")
          .attr("opacity", 0.9)
          .on("mouseenter", (e) =>
            tip.show(
              wrap,
              `<b>${esc(row.refId)} - ${esc(row.title)}</b><br>${esc(row.severity)} · <b>${esc(seg.status)}</b><br><span style="color:var(--mut)">${fmtDay(seg.from)} → ${fmtDay(seg.to)}<br>SLA due ${fmtDay(row.dueAt)} (${row.slaDays}d)${row.closed ? "<br>Closed" : ""}</span>`,
              e,
            ),
          )
          .on("mousemove", (e) =>
            tip.show(
              wrap,
              `<b>${esc(row.refId)} - ${esc(row.title)}</b><br>${esc(row.severity)} · <b>${esc(seg.status)}</b><br><span style="color:var(--mut)">${fmtDay(seg.from)} → ${fmtDay(seg.to)}<br>SLA due ${fmtDay(row.dueAt)} (${row.slaDays}d)</span>`,
              e,
            ),
          )
          .on("mouseleave", tip.hide);
      }

      const dx = x(row.dueAt);
      grp
        .append("path")
        .attr("d", `M${dx},${cy - 6} L${dx + 5},${cy} L${dx},${cy + 6} L${dx - 5},${cy} Z`)
        .attr("fill", "none")
        .attr("stroke", row.closed || row.dueAt >= nowMs ? "#a1a1aa" : "#f87171")
        .attr("stroke-width", row.closed || row.dueAt >= nowMs ? 1.2 : 2);
      if (onOpen) grp.on("click", () => onOpen(row.id));
    }
    return () => {
      wrap.innerHTML = "";
    };
  }, [key, rowH]);
  if (!rows.length) return <p className="m">No findings to draw yet.</p>;
  return (
    <div className="viz" ref={wrapRef}>
      <div className="viz-tip" ref={tip.ref} aria-hidden="true" />
    </div>
  );
}

export function ReportLifecycle({ report, rulesFor }) {
  const rows = useMemo(
    () => buildTimelineData([report], rulesFor),
    [report.id, report.status, report.closedAt],
  );
  return <TimelineChart rows={rows} rowH={30} />;
}

export function CumulativeChart({ reports, height = 250 }) {
  const wrapRef = useRef(null);
  const tip = useTip();
  const series = useMemo(
    () => cumulativeSeries(reports, { buckets: 36, windowDays: 180 }),
    [reports],
  );
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const W = wrap.clientWidth || 800,
      H = height;
    const m = { l: 36, r: 12, t: 12, b: 26 };
    const x = d3
      .scaleTime()
      .domain([series[0].t, series.at(-1).t])
      .range([m.l, W - m.r]);
    const yMax = Math.max(1, ...series.map((d) => d.reported));
    const y = d3
      .scaleLinear()
      .domain([0, yMax])
      .nice()
      .range([H - m.b, m.t]);
    const svg = d3
      .select(wrap)
      .html("")
      .append("svg")
      .attr("viewBox", `0 0 ${W} ${H}`)
      .attr("role", "img")
      .attr("aria-label", "Cumulative findings reported versus closed over the last 180 days");
    const area = d3
      .area()
      .x((d) => x(d.t))
      .y0(y(0))
      .y1((d) => y(d.reported));
    const line = (key) =>
      d3
        .line()
        .x((d) => x(d.t))
        .y((d) => y(d[key]));
    svg.append("path").attr("d", area(series)).attr("fill", "#d9f560").attr("opacity", 0.14);
    svg
      .append("path")
      .attr("d", line("reported")(series))
      .attr("fill", "none")
      .attr("stroke", "#d9f560")
      .attr("stroke-width", 2);
    svg
      .append("path")
      .attr("d", line("closed")(series))
      .attr("fill", "none")
      .attr("stroke", "#8b8b93")
      .attr("stroke-width", 2)
      .attr("stroke-dasharray", "5 4");
    const gx = svg
      .append("g")
      .attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(6).tickFormat(d3.timeFormat("%d %b")).tickSizeOuter(0));
    gx.select(".domain").attr("stroke", "#3a3a40");
    gx.selectAll("text").attr("fill", "#8b8b93").attr("font-size", 10);
    const gy = svg
      .append("g")
      .attr("transform", `translate(${m.l},0)`)
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickSizeInner(-(W - m.l - m.r))
          .tickSizeOuter(0),
      );
    gy.select(".domain").attr("stroke", "none");
    gy.selectAll(".tick line").attr("stroke", "#262629").attr("stroke-dasharray", "2 4");
    gy.selectAll("text").attr("fill", "#8b8b93").attr("font-size", 10);
    svg
      .append("rect")
      .attr("x", m.l)
      .attr("y", m.t)
      .attr("width", W - m.l - m.r)
      .attr("height", H - m.t - m.b)
      .attr("fill", "transparent")
      .on("mousemove", (e) => {
        const [mx] = d3.pointer(e);
        const t = x.invert(mx).getTime();
        let best = series[0];
        for (const d of series) if (Math.abs(d.t - t) < Math.abs(best.t - t)) best = d;
        tip.show(
          wrap,
          `<b>${fmtDay(best.t)}</b><br>Reported so far: ${best.reported}<br>Closed so far: ${best.closed}<br>Open: ${best.open}`,
          e,
        );
      })
      .on("mouseleave", tip.hide);
    return () => {
      wrap.innerHTML = "";
    };
  }, [series, height]);
  return (
    <div className="viz" ref={wrapRef}>
      <div className="viz-tip" ref={tip.ref} aria-hidden="true" />
    </div>
  );
}

const Legend = ({ items }) => (
  <div className="key" style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 8 }}>
    {items.map(([color, label]) => (
      <span
        key={label}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          fontSize: 12,
          color: "var(--mut)",
        }}
      >
        <i
          style={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: color,
            display: "inline-block",
          }}
        />
        {label}
      </span>
    ))}
  </div>
);

function useTrackerProject(param) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  return { ctx, pid, proj };
}

const trackerNav = (ctx, pid, here) => (
  <>
    <Btn onClick={() => ctx.nav("reports/" + pid)} kind={here === "table" ? "pri" : ""}>
      Table
    </Btn>
    <Btn onClick={() => ctx.nav("kanban/" + pid)} kind={here === "board" ? "pri" : ""}>
      Board
    </Btn>
    <Btn onClick={() => ctx.nav("graph/" + pid)} kind={here === "graph" ? "pri" : ""}>
      Graph
    </Btn>
    <Btn onClick={() => ctx.nav("timeline/" + pid)} kind={here === "timeline" ? "pri" : ""}>
      Timeline
    </Btn>
  </>
);

export function TrackerGraph({ param }) {
  const { ctx, pid, proj } = useTrackerProject(param);
  const [sev, setSev] = useState("All severities");
  const [status, setStatus] = useState("All statuses");
  const [showPeople, setShowPeople] = useState(true);
  const [showTypes, setShowTypes] = useState(true);
  const [showDrafts, setShowDrafts] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const cacheRef = useRef(null);
  if (!proj)
    return (
      <Empty
        title="No project yet"
        note="Graph view needs a project with findings."
        cta="Go to projects"
        go="projects"
      />
    );
  if (!ctx.can("view", pid))
    return (
      <Empty
        title="Access denied"
        note="Your role cannot open this tracker view."
        cta="Go to dashboard"
        go="dashboard"
      />
    );
  let rs = ctx.reportsIn(pid);
  if (!showDrafts) rs = rs.filter((r) => r.status !== "Draft");
  if (sev !== "All severities") rs = rs.filter((r) => r.severity === sev);
  if (status !== "All statuses") rs = rs.filter((r) => r.status === status);
  const data = (() => {
    const key = rs.map((r) => r.id).join(",") + "|" + showPeople + "|" + showTypes;
    if (cacheRef.current?.key === key) return cacheRef.current.data;
    const full = buildGraphData(rs, { assetName: ctx.assetName, userByName: ctx.userByName });
    const keepKind = (n) =>
      n.kind === "report" ||
      n.kind === "asset" ||
      (n.kind === "person" && showPeople) ||
      (n.kind === "type" && showTypes);
    const keep = new Set(full.nodes.filter(keepKind).map((n) => n.id));
    const data = {
      nodes: full.nodes.filter((n) => keep.has(n.id)),
      links: full.links.filter((l) => keep.has(l.source) && keep.has(l.target)),
    };
    cacheRef.current = { key, data };
    return data;
  })();
  const reportsById = useMemo(() => new Map(ctx.reports.map((r) => [r.id, r])), [ctx.reports]);
  return (
    <>
      <Head title="Finding graph" muted={proj.name} actions={trackerNav(ctx, pid, "graph")} />
      <Card className="wide">
        <Legend
          items={[
            ...SEVS.map((s) => [SEV_HEX[s], s]),
            ["#7c3aed", "Asset"],
            ["#d9f560", "Reporter"],
            ["#4ade80", "Assignee"],
            ["#8b8b93", "Type"],
          ]}
        />
        <div className="row" style={{ marginBottom: 10 }}>
          <Sel
            label="Severity"
            value={sev}
            onChange={setSev}
            options={["All severities", ...SEVS]}
          />
          <Sel
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              "All statuses",
              ...FLOW,
              "Reopened",
              "Risk Accepted",
              "Duplicate",
              "False Positive",
            ]}
          />
          <ChkOne label="People" checked={showPeople} onChange={setShowPeople} />
          <ChkOne label="Types" checked={showTypes} onChange={setShowTypes} />
          <ChkOne label="Include drafts" checked={showDrafts} onChange={setShowDrafts} />
          <Btn onClick={() => setResetKey((k) => k + 1)}>Reset layout</Btn>
        </div>
        <GraphChart
          data={data}
          reportsById={reportsById}
          onOpen={(id) => ctx.nav("report/" + id)}
          resetKey={resetKey}
        />
        <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
          Findings are linked to their asset, reporter, assignee and type - the busiest nodes are
          your risk hubs. Drag nodes to rearrange, scroll to zoom, hover to highlight a
          neighbourhood, click a finding to open it. Showing {rs.length} finding(s).
        </p>
      </Card>
    </>
  );
}

export function TrackerTimeline({ param }) {
  const { ctx, pid, proj } = useTrackerProject(param);
  const [mode, setMode] = useState("Lifecycle");
  const [sev, setSev] = useState("All severities");
  const [showClosed, setShowClosed] = useState(true);
  if (!proj)
    return (
      <Empty
        title="No project yet"
        note="Timeline view needs a project with findings."
        cta="Go to projects"
        go="projects"
      />
    );
  if (!ctx.can("view", pid))
    return (
      <Empty
        title="Access denied"
        note="Your role cannot open this tracker view."
        cta="Go to dashboard"
        go="dashboard"
      />
    );
  let rs = ctx.reportsIn(pid).filter((r) => r.status !== "Draft");
  if (sev !== "All severities") rs = rs.filter((r) => r.severity === sev);
  if (!showClosed) rs = rs.filter((r) => !r.closedAt);
  const allRows = buildTimelineData(rs, ctx.rulesFor);
  const rows = allRows.slice(-80);
  return (
    <>
      <Head title="Finding timeline" muted={proj.name} actions={trackerNav(ctx, pid, "timeline")} />
      <Card className="wide">
        <div className="row" style={{ marginBottom: 10 }}>
          <Sel label="View" value={mode} onChange={setMode} options={["Lifecycle", "Cumulative"]} />
          {mode === "Lifecycle" && (
            <Sel
              label="Severity"
              value={sev}
              onChange={setSev}
              options={["All severities", ...SEVS]}
            />
          )}
          {mode === "Lifecycle" && (
            <ChkOne label="Show closed findings" checked={showClosed} onChange={setShowClosed} />
          )}
        </div>
        {mode === "Lifecycle" ? (
          <>
            <Legend
              items={Object.entries(STATUS_HEX)
                .filter(([s]) => allRows.some((r) => r.segments.some((seg) => seg.status === s)))
                .map(([s, c]) => [c, s])}
            />
            <TimelineChart rows={rows} onOpen={(id) => ctx.nav("report/" + id)} />
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              One bar per finding, coloured by status over time. The diamond is the SLA due date
              (red when overdue and still open); the dashed line is today. Click a bar to open the
              finding.
              {allRows.length > rows.length
                ? ` Showing the latest ${rows.length} of ${allRows.length} - narrow the filters to see older ones.`
                : ` Showing ${rows.length} finding(s).`}
            </p>
          </>
        ) : (
          <>
            <Legend
              items={[
                ["#d9f560", "Reported (cumulative)"],
                ["#8b8b93", "Closed (cumulative)"],
              ]}
            />
            <CumulativeChart reports={rs} />
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              Cumulative findings reported vs closed over the last 180 days. The gap between the
              lines is the open backlog.
            </p>
          </>
        )}
      </Card>
    </>
  );
}
