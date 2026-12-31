// Pure digest builders (user digest + project executive digest).
// No imports on purpose: safe for server, browser and guest contexts.

const DAY = 864e5;
const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const DONE = ["Closed", "Risk Accepted", "Duplicate", "False Positive"];

export function digestCounts(reports, now = Date.now()) {
  const filed = (reports || []).filter((r) => r.status !== "Draft");
  const open = filed.filter((r) => !DONE.includes(r.status));
  const bySeverity = {};
  for (const r of open) bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1;
  return {
    open: open.length,
    closed: filed.filter((r) => r.status === "Closed").length,
    newLast24h: filed.filter((r) => now - new Date(r.createdAt).getTime() < DAY).length,
    closedLast24h: filed.filter((r) => r.closedAt && now - new Date(r.closedAt).getTime() < DAY)
      .length,
    bySeverity,
  };
}

export function buildUserDigest({
  userName = "there",
  reports = [],
  notifications = [],
  watchedIds = [],
  now = Date.now(),
}) {
  const c = digestCounts(reports, now);
  const mine = (reports || []).filter((r) => r.assigneeId === undefined);
  const recent = (notifications || [])
    .filter((n) => !n.read && now - new Date(n.at).getTime() < 7 * DAY)
    .slice(0, 20);
  const watched = (reports || []).filter((r) => (watchedIds || []).includes(r.id));
  const lines = [
    `Hi ${userName},`,
    "",
    `Open findings: ${c.open} (Critical ${c.bySeverity.Critical || 0}, High ${c.bySeverity.High || 0}, Medium ${c.bySeverity.Medium || 0}, Low ${c.bySeverity.Low || 0}, Info ${c.bySeverity.Info || 0})`,
    `New in the last 24 hours: ${c.newLast24h} · Closed in the last 24 hours: ${c.closedLast24h}`,
    watched.length
      ? `Findings you watch: ${watched.length} open of ${watched.length} watched shown in your watchlist`
      : null,
    recent.length ? "" : null,
    recent.length ? `Unread notifications (${recent.length}):` : null,
    ...recent.map((n) => `- ${n.text}`),
    "",
    "Open Mitigo to triage.",
  ].filter((x) => x !== null);
  const html =
    '<div style="font-family:system-ui,sans-serif">' +
    lines.map((l) => (l.startsWith("- ") ? `<div>${esc(l)}</div>` : `<p>${esc(l)}</p>`)).join("") +
    "</div>";
  return {
    subject: `Mitigo digest: ${c.open} open findings`,
    text: lines.join("\n"),
    html,
    counts: c,
  };
}

export function buildProjectDigest({
  projectName = "Project",
  summary,
  branding = {},
  baseUrl = "",
}) {
  const name = branding.name || projectName;
  const s = summary || {};
  const lines = [
    `${name}: weekly executive digest`,
    "",
    `Open findings: ${s.open ?? 0}`,
    `Overdue SLA: ${s.overdue ?? 0}`,
    `Mean time to close: ${s.mttrDays == null ? "n/a" : s.mttrDays + " days"}`,
    `New (30 days): ${s.newLast30 ?? 0} · Closed (30 days): ${s.closedLast30 ?? 0}`,
    "",
    "Open by severity:",
    ...["Critical", "High", "Medium", "Low", "Info"].map(
      (k) => `- ${k}: ${s.bySeverity?.[k] || 0}`,
    ),
    baseUrl ? "" : null,
    baseUrl ? `View in Mitigo: ${baseUrl}` : null,
    branding.footer ? "" : null,
    branding.footer || null,
  ].filter((x) => x !== null);
  const html =
    '<div style="font-family:system-ui,sans-serif">' +
    (branding.color ? `<div style="height:6px;background:${esc(branding.color)}"></div>` : "") +
    lines.map((l) => (l.startsWith("- ") ? `<div>${esc(l)}</div>` : `<p>${esc(l)}</p>`)).join("") +
    "</div>";
  return { subject: `${name} digest: ${s.open ?? 0} open findings`, text: lines.join("\n"), html };
}
