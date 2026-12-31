import React, { useState } from "react";
import { useApp } from "./store.jsx";
import { api, fetchFile } from "./api.js";
import { download } from "./comps.jsx";

const FORMATS = [
  ["pdf", "PDF"],
  ["xlsx", "Excel (.xlsx)"],
  ["docx", "Word (.docx)"],
  ["csv", "CSV"],
  ["json", "JSON"],
  ["xml", "XML"],
  ["html", "Web page (.html)"],
  ["md", "Markdown (.md)"],
  ["zip", "Everything (.zip) + files"],
];

export function DownloadBar({ projectIds, reportId, filter, texts }) {
  const ctx = useApp();
  const [format, setFormat] = useState("pdf");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const ex = await import("./export.js");
      const audit = {};
      if (!reportId)
        for (const pid of projectIds)
          audit[pid] = (await api.get(`/api/projects/${pid}/audit`)).audit;
      const bundle = ex.buildBundle(ctx, { projectIds, reportId, filter, texts, audit });
      download(
        ex.fileName(bundle, format),
        await ex.buildFile(format, bundle, fetchFile),
        ex.mimeOf(format),
      );
      ctx.say("Download ready");

      for (const conn of (ctx.backupConnections || []).filter((c) => c.autoOnExport)) {
        try {
          const out = await api.post(`/api/me/connections/${conn.id}/run`, { projectIds });
          if (out?.ok) ctx.say(`Backup sent to ${conn.name}`);
          else
            ctx.say(`Auto-backup to ${conn.name} failed: ${out?.message || "unknown error"}`, true);
        } catch (e) {
          ctx.say(`Auto-backup to ${conn.name} failed: ${e.message}`, true);
        }
      }
    } catch (e) {
      ctx.say(e.message || "Download failed", true);
    }
    setBusy(false);
  };
  return (
    <div className="row">
      <select
        aria-label="File format"
        value={format}
        onChange={(e) => setFormat(e.target.value)}
        style={{ width: "auto" }}
      >
        {FORMATS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <button className="pri" disabled={busy} onClick={run}>
        {busy ? "Preparing…" : "Download"}
      </button>
    </div>
  );
}
