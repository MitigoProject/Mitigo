export const WEBHOOK_FORMATS = ["generic", "slack", "teams", "discord"];
export const WEBHOOK_FORMAT_LABELS = {
  generic: "Generic JSON",
  slack: "Slack incoming webhook",
  teams: "Microsoft Teams (Office 365 webhook)",
  discord: "Discord webhook",
};

export function normalizeWebhookFormat(f) {
  return WEBHOOK_FORMATS.includes(f) ? f : "generic";
}

export function webhookSummary(event, data) {
  const d = data && typeof data === "object" ? data : {};
  const ref = d.refId || d.ref_id || d.title || "";
  const sev = d.severity ? ` (${d.severity})` : "";
  const extra = d.message ? ` - ${String(d.message).slice(0, 200)}` : "";
  return `Mitigo ${event}${ref ? ": " + ref : ""}${sev}${extra}`.trim();
}

export function buildWebhookPayload(format, event, data, meta = {}) {
  const at = meta.at || new Date().toISOString();
  const fmt = normalizeWebhookFormat(format);
  const text = webhookSummary(event, data);
  if (fmt === "slack") {
    return {
      text,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*${text}*` } },
        { type: "context", elements: [{ type: "mrkdwn", text: `Event: \`${event}\` · ${at}` }] },
      ],
    };
  }
  if (fmt === "teams") {
    return {
      "@type": "MessageCard",
      "@context": "https://schema.org/extensions",
      themeColor: "7C3AED",
      summary: text,
      sections: [
        {
          activityTitle: "Mitigo",
          activitySubtitle: `${event} · ${at}`,
          text,
        },
      ],
    };
  }
  if (fmt === "discord") {
    return {
      content: text,
      embeds: [
        {
          title: `Mitigo - ${event}`,
          description: text.slice(0, 4000),
          color: 8123629,
          timestamp: at,
        },
      ],
    };
  }
  return { tool: "mitigo", event, at, projectId: meta.projectId || null, data: data ?? null };
}
