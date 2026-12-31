import { SEVS, FLOW, slaDaysLeft } from "./store.jsx";

const DAY = 864e5;
export const PERIOD_DAYS = { Day: 1, Week: 7, Month: 30, Year: 365 };
const DONE = ["Closed", "Risk Accepted", "Duplicate", "False Positive"];
export const isOpen = (r) => r.status !== "Draft" && !DONE.includes(r.status);

const countBy = (list, key) =>
  list.reduce((acc, x) => {
    const k = key(x);
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});

export function dashboardMetrics(reports, rulesFor, period, now = Date.now()) {
  const win = (PERIOD_DAYS[period] || 30) * DAY;
  const age = (r) => now - new Date(r.createdAt).getTime();
  const filed = reports.filter((r) => r.status !== "Draft");
  const open = filed.filter(isOpen);
  const closed = filed.filter((r) => r.status === "Closed");
  const overdue = open.filter((r) => slaDaysLeft(r, rulesFor(r.projectId)).overdue);

  const inWindow = filed.filter((r) => age(r) <= win).length;
  const before = filed.filter((r) => age(r) > win && age(r) <= 2 * win).length;
  const change = before ? Math.round(((inWindow - before) / before) * 100) : inWindow ? 100 : 0;

  const fixDays = closed
    .filter((r) => r.closedAt)
    .map((r) => (new Date(r.closedAt) - new Date(r.createdAt)) / DAY);
  const avgFix = fixDays.length
    ? Math.round(fixDays.reduce((a, b) => a + b, 0) / fixDays.length)
    : null;

  const sev = countBy(open, (r) => r.severity);
  const status = countBy(filed, (r) => r.status);
  const types = countBy(filed, (r) => r.type || r.owasp || "Not set");
  const ageDays = open.map((r) => age(r) / DAY);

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
    bySeverity: SEVS.map((s) => ({ label: s, value: sev[s] || 0 })),
    byStatus: [...FLOW.slice(1), "Reopened", "Risk Accepted", "Duplicate", "False Positive"]
      .filter((s) => status[s])
      .map((s) => ({ label: s, value: status[s] })),
    byType: Object.entries(types)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value]) => ({ label, value })),
    ageing: [
      { label: "0-7 days", value: ageDays.filter((d) => d <= 7).length },
      { label: "8-30", value: ageDays.filter((d) => d > 7 && d <= 30).length },
      { label: "31-90", value: ageDays.filter((d) => d > 30 && d <= 90).length },
      { label: "90+", value: ageDays.filter((d) => d > 90).length },
    ],
  };
}

export function attentionQueues(reports, rulesFor, userId) {
  const slaOf = (r) => slaDaysLeft(r, rulesFor(r.projectId));
  const sevRank = { Critical: 0, High: 1, Medium: 2, Low: 3, Info: 4 };
  const bySeverity = (a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9);
  const bySla = (a, b) => slaOf(a).left - slaOf(b).left || bySeverity(a, b);
  const open = reports.filter(isOpen);
  const groups = [
    {
      key: "overdue",
      label: "Overdue SLA",
      bad: true,
      rows: open.filter((r) => slaOf(r).overdue).sort(bySla),
    },
    {
      key: "due",
      label: "Due soon",
      rows: open
        .filter((r) => {
          const s = slaOf(r);
          const w = rulesFor(r.projectId).slaWarnDays ?? 2;
          return !s.overdue && s.left >= 0 && s.left <= Math.max(0, w);
        })
        .sort(bySla),
    },
    {
      key: "mine",
      label: "Assigned to me",
      rows: open.filter((r) => r.assigneeId === userId).sort(bySeverity),
    },
    {
      key: "unassigned",
      label: "Unassigned",
      rows: open.filter((r) => !r.assigneeId).sort(bySeverity),
    },
    {
      key: "retest",
      label: "Awaiting revalidation",
      rows: reports.filter((r) => r.status === "Revalidation Requested").sort(bySeverity),
    },
    {
      key: "closure",
      label: "Awaiting closure approval",
      rows: reports.filter((r) => r.status === "Closure Requested").sort(bySeverity),
    },
    {
      key: "stale",
      label: "Fixed, going stale",
      rows: reports
        .filter((r) => {
          if (r.status !== "Fixed") return false;
          const w = rulesFor(r.projectId).staleFixedWarnDays || 0;
          if (!w) return false;
          const at = r.history?.length
            ? r.history[r.history.length - 1].at
            : r.updatedAt || r.createdAt;
          return Date.now() - new Date(at).getTime() > w * DAY;
        })
        .sort(bySeverity),
    },
  ];
  return { groups, total: new Set(groups.flatMap((g) => g.rows.map((r) => r.id))).size };
}

export function executiveSummary(reports, rulesFor, now = Date.now()) {
  const list = (reports || []).filter((r) => r && r.status !== "Draft");
  const open = list.filter(isOpen);
  const closedWithDates = list.filter((r) => DONE.includes(r.status) && r.closedAt);
  const mttrDays = closedWithDates.length
    ? Math.round(
        (closedWithDates.reduce(
          (a, r) => a + (new Date(r.closedAt).getTime() - new Date(r.createdAt).getTime()),
          0,
        ) /
          closedWithDates.length /
          DAY) *
          10,
      ) / 10
    : null;
  const since30 = now - 30 * DAY;
  const bySeverity = {};
  for (const s of SEVS) bySeverity[s] = 0;
  for (const r of open) bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1;
  const overdue = rulesFor
    ? open.filter((r) => slaDaysLeft(r, rulesFor(r.projectId), now).overdue).length
    : 0;
  const assetCounts = {};
  for (const r of open) if (r.assetId) assetCounts[r.assetId] = (assetCounts[r.assetId] || 0) + 1;
  return {
    open: open.length,
    closedTotal: list.filter((r) => DONE.includes(r.status)).length,
    bySeverity,
    mttrDays,
    closedLast30: closedWithDates.filter((r) => new Date(r.closedAt).getTime() >= since30).length,
    newLast30: list.filter((r) => new Date(r.createdAt).getTime() >= since30).length,
    overdue,
    topAssets: Object.entries(assetCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([assetId, count]) => ({ assetId, count })),
  };
}

export function mttrTrends(reports, { months = 12, now = Date.now() } = {}) {
  const buckets = [];
  const start = new Date(now);
  start.setDate(1);
  start.setMonth(start.getMonth() - (months - 1));
  for (let i = 0; i < months; i++) {
    const d = new Date(start);
    d.setMonth(start.getMonth() + i);
    buckets.push({
      month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      by: {},
    });
  }
  const keyOf = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const sums = {};
  for (const r of reports || []) {
    if (r.status !== "Closed" || !r.closedAt || !r.createdAt) continue;
    const k = keyOf(r.closedAt);
    if (!buckets.some((b) => b.month === k)) continue;
    const sk = `${k}|${r.severity}`;
    sums[sk] = sums[sk] || { total: 0, n: 0 };
    sums[sk].total += (new Date(r.closedAt) - new Date(r.createdAt)) / DAY;
    sums[sk].n++;
  }
  for (const b of buckets)
    for (const s of SEVS) {
      const v = sums[`${b.month}|${s}`];
      b.by[s] = v && v.n ? Math.round((v.total / v.n) * 10) / 10 : null;
    }
  return buckets;
}

export function slaBurndown(reports, rulesFor, { days = 30, now = Date.now() } = {}) {
  const out = [];
  const dueOf = (r) => {
    const rl = rulesFor(r.projectId) || {};
    const sla = rl.sla?.[r.severity] ?? 30;
    return new Date(r.createdAt).getTime() + sla * DAY;
  };
  for (let i = days - 1; i >= 0; i--) {
    const dayEnd = now - i * DAY;
    let n = 0;
    for (const r of reports || []) {
      if (r.status === "Draft") continue;
      const created = new Date(r.createdAt).getTime();
      if (created > dayEnd) continue;
      if (r.closedAt && new Date(r.closedAt).getTime() <= dayEnd) continue;
      if (DONE.includes(r.status) && !r.closedAt) continue;
      if (dueOf(r) < dayEnd) n++;
    }
    const d = new Date(dayEnd);
    out.push({
      day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      overdue: n,
    });
  }
  return out;
}

export function assetHeatmap(reports, nameOf = (r) => r.endpoint || r.assetId || "Unassigned") {
  const rows = new Map();
  for (const r of reports || []) {
    if (!isOpen(r)) continue;
    const key = nameOf(r);
    const row = rows.get(key) || { asset: key, total: 0, bySeverity: {} };
    row.total++;
    row.bySeverity[r.severity] = (row.bySeverity[r.severity] || 0) + 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.total - a.total).slice(0, 12);
}

export function cweCoverage(reports) {
  const counts = {};
  const bump = (k) => {
    if (k) counts[k] = (counts[k] || 0) + 1;
  };
  for (const r of reports || []) {
    if (r.status === "Draft") continue;
    for (const part of String(r.cwe || "").split(/[,;]/)) bump(part.trim().toUpperCase());
    bump(String(r.owasp || "").trim());
  }
  return Object.entries(counts)
    .map(([key, count]) => ({ key, count }))
    .filter((x) => x.key)
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
}

export function dormantFindings(reports, { days = 180, now = Date.now() } = {}) {
  const out = [];
  for (const r of reports || []) {
    if (!isOpen(r)) continue;
    const touches = (r.history || []).map((h) => new Date(h.at).getTime()).filter(Boolean);
    const lastTouch = touches.length ? Math.max(...touches) : new Date(r.createdAt).getTime();
    const idleDays = Math.floor((now - lastTouch) / DAY);
    if (idleDays >= days) out.push({ ...r, idleDays });
  }
  return out.sort((a, b) => b.idleDays - a.idleDays).slice(0, 25);
}

export function retestPassRate(reports) {
  const by = new Map();
  for (const r of reports || []) {
    if (!r.reval?.status) continue;
    const key = r.assigneeId || "Unassigned";
    const row = by.get(key) || {
      assigneeId: r.assigneeId || "",
      requested: 0,
      passed: 0,
      failed: 0,
    };
    row.requested++;
    if (r.reval.status === "passed") row.passed++;
    else if (r.reval.status === "failed") row.failed++;
    by.set(key, row);
  }
  return [...by.values()]
    .map((row) => ({
      ...row,
      rate: row.requested ? Math.round((row.passed / row.requested) * 100) : 0,
    }))
    .sort((a, b) => b.requested - a.requested);
}

export function periodCompare(reports, { days = 30, now = Date.now() } = {}) {
  const win = days * DAY;
  const inWin = (t) => t && now - new Date(t).getTime() < win;
  const inPrev = (t) =>
    t && now - new Date(t).getTime() >= win && now - new Date(t).getTime() < 2 * win;
  const filed = (reports || []).filter((r) => r.status !== "Draft");
  return {
    newCur: filed.filter((r) => inWin(r.createdAt)).length,
    newPrev: filed.filter((r) => inPrev(r.createdAt)).length,
    closedCur: filed.filter((r) => r.status === "Closed" && inWin(r.closedAt)).length,
    closedPrev: filed.filter((r) => r.status === "Closed" && inPrev(r.closedAt)).length,
  };
}

const DUP_STOP = new Set([
  "the",
  "a",
  "an",
  "in",
  "on",
  "of",
  "to",
  "and",
  "for",
  "via",
  "with",
  "without",
  "issue",
  "vulnerability",
  "finding",
]);
const dupTokens = (s) =>
  new Set(
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !DUP_STOP.has(w)),
  );

export function duplicateSuggestions(reports, target, { threshold = 0.4, limit = 3 } = {}) {
  if (!target?.title) return [];
  const tt = dupTokens(target.title);
  if (!tt.size) return [];
  const out = [];
  for (const r of reports || []) {
    if (target.id && r.id === target.id) continue;
    if (r.status === "Draft") continue;
    const rt = dupTokens(r.title);
    if (!rt.size) continue;
    let inter = 0;
    for (const w of tt) if (rt.has(w)) inter++;
    const union = tt.size + rt.size - inter;
    let score = union ? inter / union : 0;
    if (
      (target.assetId && target.assetId === r.assetId) ||
      (target.endpoint && target.endpoint === r.endpoint)
    )
      score += 0.15;
    if (score >= threshold)
      out.push({
        id: r.id,
        refId: r.refId,
        title: r.title,
        status: r.status,
        severity: r.severity,
        score: Math.round(Math.min(1, score) * 100) / 100,
      });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
