import { describe, expect, it } from "vitest";
import { dashboardMetrics } from "../mitigo/metrics.js";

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
      [report("Draft", 1), report("Reported", 2), report("In Progress", 20), report("Closed", 10, 6), report("Duplicate", 50)],
      rules,
      "Month",
      now,
    );
    expect([m.total, m.open, m.closed, m.closureRate, m.avgFix]).toEqual([4, 2, 1, 25, 4]);
  });
  it("has no time to fix before anything is closed", () => {
    expect(dashboardMetrics([report("Reported", 1)], () => ({ sla: { High: 7 } }), "Week", now).avgFix).toBeNull();
  });
});
