import { describe, expect, it } from "vitest";
import { attentionQueues, dashboardMetrics } from "../mitigo/metrics.js";

const now = Date.parse("2026-12-29T12:00:00Z");
const daysAgo = (d: number) => new Date(now - d * 864e5).toISOString();
const report = (status: string, created: number, closed?: number) => ({
  status,
  severity: "High",
  createdAt: daysAgo(created),
  closedAt: closed === undefined ? null : daysAgo(closed),
});

describe("dashboard numbers", () => {
  it("ignores drafts and counts open, overdue, closed and time to fix", () => {
    const rules = () => ({ sla: { High: 7 } });
    const m = dashboardMetrics(
      [
        report("Draft", 1),
        report("Reported", 2),
        report("In Progress", 20),
        report("Closed", 10, 6),
        report("Duplicate", 50),
      ],
      rules,
      "Month",
      now,
    );
    expect([m.total, m.open, m.closed, m.closureRate, m.avgFix]).toEqual([4, 2, 1, 25, 4]);
  });
  it("has no time to fix before anything is closed", () => {
    expect(
      dashboardMetrics([report("Reported", 1)], () => ({ sla: { High: 7 } }), "Week", now).avgFix,
    ).toBeNull();
  });
});

// Attention queues use real-clock SLA math, so fixtures are relative to now.
const ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
const FINDING = (p: Record<string, unknown>) => ({
  id: "r?",
  projectId: "p1",
  title: "x",
  severity: "High",
  status: "Reported",
  createdAt: ago(1),
  closedAt: null,
  assigneeId: "other",
  history: [],
  ...p,
});

describe("dashboard attention queues", () => {
  const rules = () => ({
    sla: { Critical: 3, High: 7, Medium: 30, Low: 90, Info: 30 },
    slaWarnDays: 2,
    staleFixedWarnDays: 5,
  });
  const findings = [
    FINDING({ id: "overdue-mine", severity: "High", createdAt: ago(10), assigneeId: "me" }),
    FINDING({ id: "due", severity: "Critical", status: "Triaged", createdAt: ago(2) }),
    FINDING({ id: "unassigned", severity: "Medium", assigneeId: "" }),
    FINDING({ id: "retest", status: "Revalidation Requested", assigneeId: "me" }),
    FINDING({ id: "closure", status: "Closure Requested" }),
    FINDING({
      id: "stale",
      status: "Fixed",
      createdAt: ago(20),
      history: [{ status: "Fixed", who: "other", at: ago(10) }],
    }),
    FINDING({ id: "closed", status: "Closed", createdAt: ago(30), closedAt: ago(25) }),
    FINDING({
      id: "fresh-fix",
      status: "Fixed",
      createdAt: ago(20),
      history: [{ status: "Fixed", who: "other", at: ago(1) }],
    }),
  ];

  it("groups overdue / due-soon / mine / unassigned / retest / closure / stale correctly", () => {
    const { groups } = attentionQueues(findings as never[], rules as never, "me");
    const byKey = Object.fromEntries(
      groups.map((g) => [g.key, g.rows.map((r: { id: string }) => r.id)]),
    );
    expect(groups.map((g) => g.key)).toEqual([
      "overdue",
      "due",
      "mine",
      "unassigned",
      "retest",
      "closure",
      "stale",
    ]);
    // Both Fixed fixtures were created 20d ago on a 7d SLA: still open past
    // their deadline, so (like the KPI) they count as overdue too.
    expect(byKey.overdue).toEqual(expect.arrayContaining(["overdue-mine", "fresh-fix", "stale"]));
    expect(byKey.overdue).toHaveLength(3);
    expect(byKey.due).toEqual(["due"]);
    expect(byKey.mine).toEqual(expect.arrayContaining(["overdue-mine", "retest"]));
    expect(byKey.unassigned).toEqual(["unassigned"]);
    expect(byKey.retest).toEqual(["retest"]);
    expect(byKey.closure).toEqual(["closure"]);
    expect(byKey.stale).toEqual(["stale"]);
  });

  it("counts distinct findings once even when queues overlap", () => {
    const { groups, total } = attentionQueues(findings as never[], rules as never, "me");
    const summed = groups.reduce((n, g) => n + g.rows.length, 0);
    expect(total).toBeLessThan(summed); // overdue-mine sits in two queues
    expect(total).toBe(7);
  });

  it("is empty (all clear) when nothing needs attention", () => {
    const calm = [FINDING({ id: "ok", severity: "Low", createdAt: ago(1) })];
    const { total } = attentionQueues(calm as never[], rules as never, "me");
    expect(total).toBe(0);
  });
});
