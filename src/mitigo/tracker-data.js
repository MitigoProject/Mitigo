export const SEV_HEX = {
  Critical: "#f87171",
  High: "#fb923c",
  Medium: "#d9f560",
  Low: "#a78bfa",
  Info: "#8b8b93",
};
export const STATUS_HEX = {
  Draft: "#8b8b93",
  Reported: "#f4f4f5",
  Triaged: "#a78bfa",
  Assigned: "#a78bfa",
  "In Progress": "#fb923c",
  Fixed: "#d9f560",
  "Revalidation Requested": "#a78bfa",
  "Closure Requested": "#fb923c",
  Closed: "#4ade80",
  Reopened: "#f87171",
  "Risk Accepted": "#a78bfa",
  Duplicate: "#8b8b93",
  "False Positive": "#8b8b93",
};
export const SEV_WEIGHT = { Critical: 5, High: 4, Medium: 3, Low: 2, Info: 1 };
const DAY = 864e5;

export function buildGraphData(
  reports,
  { assetName = () => "", userByName = () => ({ name: "" }) } = {},
) {
  const nodes = new Map();
  const links = [];
  const personName = (id) => (id ? userByName(id)?.name || "Unknown" : "");
  const addPerson = (id, role) => {
    if (!id) return null;
    const nid = `person:${id}:${role}`;
    if (!nodes.has(nid))
      nodes.set(nid, { id: nid, kind: "person", role, userId: id, label: personName(id), r: 9 });
    return nid;
  };
  for (const r of reports) {
    const rid = `report:${r.id}`;
    nodes.set(rid, {
      id: rid,
      kind: "report",
      reportId: r.id,
      refId: r.refId,
      label: r.refId,
      title: r.title,
      severity: r.severity,
      status: r.status,
      projectId: r.projectId,
      r: 7 + (SEV_WEIGHT[r.severity] || 2) * 1.6,
    });
    const asset = r.assetId ? assetName(r.assetId) : "";
    if (asset) {
      const aid = `asset:${r.assetId}`;
      if (!nodes.has(aid)) nodes.set(aid, { id: aid, kind: "asset", label: asset, r: 11 });
      links.push({ source: rid, target: aid, rel: "asset" });
    }
    const reporter = addPerson(r.reporterId, "Reporter");
    if (reporter) links.push({ source: rid, target: reporter, rel: "Reporter" });
    const assignee = addPerson(r.assigneeId, "Assignee");
    if (assignee) links.push({ source: rid, target: assignee, rel: "Assignee" });
    const type = r.type || r.owasp || "";
    if (type) {
      const tid = `type:${type}`;
      if (!nodes.has(tid)) nodes.set(tid, { id: tid, kind: "type", label: type, r: 10 });
      links.push({ source: rid, target: tid, rel: "type" });
    }
  }
  const degree = {};
  for (const l of links) {
    degree[l.source] = (degree[l.source] || 0) + 1;
    degree[l.target] = (degree[l.target] || 0) + 1;
  }
  for (const n of nodes.values()) n.degree = degree[n.id] || 0;
  return { nodes: [...nodes.values()], links };
}

export function adjacencyOf(links) {
  const adj = new Map();
  const touch = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a).add(b);
  };
  for (const l of links) {
    const s = typeof l.source === "object" ? l.source.id : l.source;
    const t = typeof l.target === "object" ? l.target.id : l.target;
    touch(s, t);
    touch(t, s);
  }
  return adj;
}

const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const isBusinessDay = (t, holidays) => {
  const dow = new Date(t).getDay();
  if (dow === 0 || dow === 6) return false;
  if (holidays && holidays.length && holidays.includes(dayKey(t))) return false;
  return true;
};

export function addBusinessDays(ms, n, holidays = []) {
  let t = ms;
  let added = 0;
  while (added < n) {
    t += DAY;
    if (isBusinessDay(t, holidays)) added++;
  }
  return t;
}
export function businessDaysBetween(fromMs, toMs, holidays = []) {
  const dayStart = (t) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const a = dayStart(fromMs),
    b = dayStart(toMs);
  if (a === b) return 0;
  const step = b > a ? DAY : -DAY;
  let count = 0;
  for (let t = a + step; step > 0 ? t <= b : t >= b; t += step) {
    if (isBusinessDay(t, holidays)) count += step > 0 ? 1 : -1;
  }
  return count;
}

const slaFor = (r, rulesFor) => {
  try {
    const rules = rulesFor ? rulesFor(r.projectId) : null;
    return { days: rules?.sla?.[r.severity] ?? 30, business: !!rules?.businessDaysSla };
  } catch {
    return { days: 30, business: false };
  }
};

export function buildTimelineData(reports, rulesFor = null, nowMs = Date.now()) {
  return [...reports]
    .filter((r) => r.createdAt)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map((r) => {
      const created = new Date(r.createdAt).getTime();
      const end = r.closedAt ? new Date(r.closedAt).getTime() : nowMs;
      const hist = [...(r.history || [])]
        .filter((h) => h.at)
        .sort((a, b) => new Date(a.at) - new Date(b.at));
      const segments = [];
      const points = [
        ...new Set([created, ...hist.map((h) => new Date(h.at).getTime()), end]),
      ].sort((a, b) => a - b);
      for (let i = 0; i < points.length - 1; i++) {
        const t = points[i];
        const current = [...hist].reverse().find((h) => new Date(h.at).getTime() <= t);
        segments.push({ status: current?.status || r.status, from: t, to: points[i + 1] });
      }
      if (!segments.length) segments.push({ status: r.status, from: created, to: end });
      const { days: sla, business } = slaFor(r, rulesFor);
      return {
        id: r.id,
        refId: r.refId,
        title: r.title,
        severity: r.severity,
        status: r.status,
        createdAt: created,
        endAt: end,
        dueAt: business ? addBusinessDays(created, sla) : created + sla * DAY,
        slaDays: sla,
        closed: !!r.closedAt,
        segments,
      };
    });
}

export function cumulativeSeries(
  reports,
  { buckets = 24, endMs = Date.now(), windowDays = 180 } = {},
) {
  const filed = reports.filter((r) => r.status !== "Draft" && r.createdAt);
  const span = windowDays * DAY;
  const start = endMs - span;
  const step = span / buckets;
  const out = [];
  for (let i = 0; i < buckets; i++) {
    const t = start + step * (i + 1);
    const reported = filed.filter((r) => new Date(r.createdAt).getTime() <= t).length;
    const closed = filed.filter((r) => r.closedAt && new Date(r.closedAt).getTime() <= t).length;
    out.push({ t, reported, closed, open: reported - closed });
  }
  return out;
}

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function workloadByAssignee(reports, closedStatuses = []) {
  const closed = new Set(closedStatuses);
  const by = new Map();
  for (const r of reports || []) {
    if (!r || closed.has(r.status) || r.status === "Draft") continue;
    const key = r.assigneeId || "";
    const cur = by.get(key) || { assigneeId: key, open: 0, weighted: 0 };
    cur.open++;
    cur.weighted += SEV_WEIGHT[r.severity] ?? 3;
    by.set(key, cur);
  }
  return [...by.values()].sort((a, b) => b.weighted - a.weighted);
}
