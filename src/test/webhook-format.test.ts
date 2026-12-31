import { describe, expect, it } from "vitest";

import {
  buildWebhookPayload,
  normalizeWebhookFormat,
  webhookSummary,
} from "@/mitigo/webhook-format.js";

const AT = "2026-12-30T10:00:00.000Z";
const meta = { at: AT, projectId: "p1" };

describe("webhook payload formats", () => {
  it("generic keeps the legacy {tool,event,at,projectId,data} shape", () => {
    const p = buildWebhookPayload("generic", "status change", { refId: "MTG-0001" }, meta);
    expect(p).toEqual({
      tool: "mitigo",
      event: "status change",
      at: AT,
      projectId: "p1",
      data: { refId: "MTG-0001" },
    });
  });

  it("unknown formats fall back to generic", () => {
    expect(normalizeWebhookFormat("carrier-pigeon")).toBe("generic");
    expect(normalizeWebhookFormat(undefined)).toBe("generic");
    expect(normalizeWebhookFormat("slack")).toBe("slack");
    const p = buildWebhookPayload("carrier-pigeon", "ping", {}, meta);
    expect(p).toMatchObject({ tool: "mitigo", event: "ping" });
  });

  it("slack payload has text and blocks", () => {
    const p = buildWebhookPayload(
      "slack",
      "closure",
      { refId: "MTG-0007", severity: "High" },
      meta,
    );
    expect(p.text).toContain("MTG-0007");
    expect(p.text).toContain("High");
    expect(p.blocks[0].type).toBe("section");
    expect(p.blocks[1].elements[0].text).toContain("closure");
  });

  it("teams payload is a MessageCard with the summary", () => {
    const p = buildWebhookPayload(
      "teams",
      "sla breach",
      { findings: [{ refId: "MTG-0002" }] },
      meta,
    );
    expect(p["@type"]).toBe("MessageCard");
    expect(p.summary).toContain("sla breach");
    expect(p.sections[0].text).toContain("sla breach");
  });

  it("discord payload has content and an embed", () => {
    const p = buildWebhookPayload("discord", "report created", { title: "SQLi in login" }, meta);
    expect(p.content).toContain("SQLi in login");
    expect(p.embeds).toHaveLength(1);
    expect(p.embeds[0].timestamp).toBe(AT);
  });

  it("summary includes ref, severity and message without leaking huge bodies", () => {
    const s = webhookSummary("comment", {
      refId: "MTG-0003",
      severity: "Low",
      message: "x".repeat(500),
    });
    expect(s).toContain("MTG-0003 (Low)");
    expect(s.length).toBeLessThan(260);
  });
});
