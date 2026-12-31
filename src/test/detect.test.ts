import { describe, expect, it } from "vitest";
import { detectAnomalies } from "@/mitigo/detect.js";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const MIN = 60_000;
const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

describe("fast security signal detection", () => {
  it("reports a clean account with no signals", () => {
    const out = detectAnomalies({
      logins: [
        { kind: "sign-in", device_name: "MacBook Chrome", ip_hash: "aaa", at: iso(20 * DAY) },
        { kind: "sign-in", device_name: "MacBook Chrome", ip_hash: "aaa", at: iso(2 * MIN) },
      ],
      now: NOW,
    });
    expect(out.score).toBe(0);
    expect(out.level).toBe("clear");
    expect(out.signals).toHaveLength(0);
    expect(out.summary.knownDevices).toBe(1);
  });

  it("flags a sign-in from a device not seen before", () => {
    const out = detectAnomalies({
      logins: [
        { kind: "sign-in", device_name: "MacBook Chrome", ip_hash: "aaa", at: iso(20 * DAY) },
        { kind: "sign-in", device_name: "Windows Edge", ip_hash: "aaa", at: iso(2 * 60 * MIN) },
      ],
      now: NOW,
    });
    expect(out.signals.some((s: any) => s.id === "new-device:Windows Edge")).toBe(true);
    expect(out.level).not.toBe("clear");
  });

  it("flags two networks active within half an hour, and same-device replay", () => {
    const out = detectAnomalies({
      logins: [
        { kind: "sign-in", device_name: "MacBook Chrome", ip_hash: "aaa", at: iso(20 * DAY) },
        { kind: "sign-in", device_name: "MacBook Chrome", ip_hash: "aaa", at: iso(10 * MIN) },
        { kind: "sign-in", device_name: "MacBook Chrome", ip_hash: "zzz", at: iso(5 * MIN) },
      ],
      now: NOW,
    });
    expect(out.signals.some((s: any) => s.id.startsWith("ip-velocity:"))).toBe(true);
    expect(out.signals.some((s: any) => s.id.startsWith("replay:"))).toBe(true);
    expect(out.score).toBeGreaterThanOrEqual(30);
  });

  it("flags a burst of actions inside one minute", () => {
    const actions = Array.from({ length: 25 }, (_, i) => ({
      kind: "report.update",
      detail: "x",
      at: iso(1_000 + i * 500),
    }));
    const out = detectAnomalies({ actions, now: NOW });
    const burst = out.signals.find((s: any) => s.id.startsWith("burst:"));
    expect(burst).toBeTruthy();
    expect(burst.evidence.count).toBeGreaterThanOrEqual(20);
  });

  it("flags recent permission or membership changes from the audit trail", () => {
    const out = detectAnomalies({
      audit: [
        { action: "Changed role", detail: "bob -> Owner", created_at: iso(2 * DAY) },
        { action: "Updated project settings", detail: "name", created_at: iso(2 * DAY) },
      ],
      now: NOW,
    });
    expect(out.signals.some((s: any) => s.id === "privilege")).toBe(true);
  });

  it("ignores stale audit rows outside the seven-day window", () => {
    const out = detectAnomalies({
      audit: [{ action: "Changed role", detail: "x", created_at: iso(30 * DAY) }],
      now: NOW,
    });
    expect(out.signals.some((s: any) => s.id === "privilege")).toBe(false);
  });

  it("is bounded: never returns more than 20 signals", () => {
    const logins = Array.from({ length: 60 }, (_, i) => ({
      kind: "sign-in",
      device_name: "Dev " + i,
      ip_hash: "ip" + (i % 7),
      at: iso(10 * MIN + i * 1000),
    }));
    const out = detectAnomalies({ logins, now: NOW });
    expect(out.signals.length).toBeLessThanOrEqual(20);
  });
});
