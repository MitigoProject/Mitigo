import { describe, expect, it } from "vitest";

import {
  adjacencyOf,
  buildGraphData,
  buildTimelineData,
  cumulativeSeries,
  workloadByAssignee,
} from "@/mitigo/tracker-data.js";

const DAY = 864e5;
const T0 = Date.parse("2026-12-01T09:00:00Z");
const iso = (t: number) => new Date(t).toISOString();
const report = (over: Record<string, unknown>) => ({
  id: "r1",
  refId: "MTG-0001",
  title: "SQLi",
  severity: "High",
  status: "In Progress",
  projectId: "p1",
  assetId: "a1",
  reporterId: "u1",
  assigneeId: "u2",
  type: "Injection",
  createdAt: iso(T0),
  closedAt: null,
  history: [],
  comments: [],
  files: [],
  ...over,
});
const ctxLike = {
  assetName: (id: string) => (id === "a1" ? "API" : ""),
  userByName: (id: string) => ({ name: id === "u1" ? "Asha" : "Ravi" }),
};
const rulesFor = () => ({ sla: { High: 7, Critical: 3 } });

describe("graph data", () => {
  it("links findings to assets, people and types, counting degrees", () => {
    const rs = [
      report({}),
      report({
        id: "r2",
        refId: "MTG-0002",
        title: "XSS",
        severity: "Low",
        reporterId: "u1",
        assigneeId: "u1",
        assetId: "a1",
      }),
    ];
    const { nodes, links } = buildGraphData(rs, ctxLike);
    const kinds = nodes.map((n) => n.kind);
    expect(kinds).toContain("asset");
    expect(kinds).toContain("person");
    expect(kinds).toContain("type");
    expect(kinds.filter((k) => k === "report")).toHaveLength(2);
    expect(new Set(links.map((l) => l.rel))).toEqual(
      new Set(["asset", "Reporter", "Assignee", "type"]),
    );
    const api = nodes.find((n) => n.kind === "asset");
    expect(api?.label).toBe("API");
    expect(api?.degree).toBe(2);
    const adj = adjacencyOf(links);
    expect(adj.get("report:r1")?.has("asset:a1")).toBe(true);
    expect(adj.get("asset:a1")?.has("report:r2")).toBe(true);
  });

  it("skips empty relations instead of inventing nodes", () => {
    const { nodes } = buildGraphData([report({ assetId: "", assigneeId: "", type: "" })], ctxLike);
    expect(nodes.map((n) => n.kind)).toEqual(["report", "person"]);
  });
});

describe("timeline data", () => {
  it("segments the bar by status history and stamps the SLA due date", () => {
    const r = report({
      history: [
        { status: "Reported", who: "u1", at: iso(T0) },
        { status: "In Progress", who: "u2", at: iso(T0 + 2 * DAY) },
      ],
    });
    const [row] = buildTimelineData([r], rulesFor, T0 + 5 * DAY);
    expect(row.dueAt).toBe(T0 + 7 * DAY);
    expect(row.segments.map((s) => s.status)).toEqual(["Reported", "In Progress"]);
    expect(row.segments[1].to).toBe(T0 + 5 * DAY);
    expect(row.closed).toBe(false);
  });

  it("sorts oldest first and ends closed findings at closure", () => {
    const rows = buildTimelineData(
      [
        report({
          id: "r2",
          createdAt: iso(T0 + 3 * DAY),
          closedAt: iso(T0 + 4 * DAY),
          status: "Closed",
          history: [],
        }),
        report({ id: "r1" }),
      ],
      rulesFor,
      T0 + 10 * DAY,
    );
    expect(rows.map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(rows[1].endAt).toBe(T0 + 4 * DAY);
    expect(rows[1].closed).toBe(true);
  });
});

describe("cumulative series", () => {
  it("is monotonic and excludes drafts", () => {
    const rs = [
      report({ status: "Reported", createdAt: iso(T0) }),
      report({ id: "r2", status: "Closed", createdAt: iso(T0 + DAY), closedAt: iso(T0 + 3 * DAY) }),
      report({ id: "r3", status: "Draft", createdAt: iso(T0) }),
    ];
    const s = cumulativeSeries(rs, { buckets: 8, endMs: T0 + 8 * DAY, windowDays: 8 });
    expect(s.at(-1)).toMatchObject({ reported: 2, closed: 1, open: 1 });
    for (let i = 1; i < s.length; i++) {
      expect(s[i].reported).toBeGreaterThanOrEqual(s[i - 1].reported);
      expect(s[i].closed).toBeGreaterThanOrEqual(s[i - 1].closed);
    }
  });
});

describe("workloadByAssignee", () => {
  const rows = [
    { assigneeId: "u1", severity: "Critical", status: "In Progress" },
    { assigneeId: "u1", severity: "Low", status: "Reported" },
    { assigneeId: "u2", severity: "High", status: "Fixed" },
    { assigneeId: "u2", severity: "Critical", status: "Closed" },
    { assigneeId: "", severity: "Medium", status: "Reported" },
    { assigneeId: "u1", severity: "High", status: "Draft" },
  ];

  it("counts only open work, weighted by severity, sorted desc", () => {
    const wl = workloadByAssignee(rows, ["Closed", "Risk Accepted", "Duplicate", "False Positive"]);
    expect(wl).toEqual([
      { assigneeId: "u1", open: 2, weighted: 7 },
      { assigneeId: "u2", open: 1, weighted: 4 },
      { assigneeId: "", open: 1, weighted: 3 },
    ]);
  });

  it("is empty for no open work", () => {
    expect(workloadByAssignee([], ["Closed"])).toEqual([]);
    expect(workloadByAssignee(null as any, ["Closed"])).toEqual([]);
  });
});
