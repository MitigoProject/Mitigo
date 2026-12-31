import React, { useState } from "react";
import { useApp, fmtDate, SEVS } from "./store.jsx";
import { Card, Btn, F, TA, Sel, ChkOne, List } from "./comps.jsx";
import { DownloadBar } from "./download.jsx";

const on = (prefs, key) => prefs?.[key] !== false;

export function AdvancedUserCard() {
  const ctx = useApp();
  const p = ctx.user.prefs || {};
  const [qh, setQh] = useState({
    enabled: !!p.quietHours?.enabled,
    start: p.quietHours?.start || "22:00",
    end: p.quietHours?.end || "07:00",
  });
  const set = (patch) => ctx.setPrefs(patch);
  return (
    <>
      <Card title="Notifications, advanced">
        <div style={{ display: "grid", gap: 6 }}>
          <ChkOne
            label="In-app notifications"
            checked={on(p, "inapp")}
            onChange={(v) => set({ inapp: v })}
          />
          <ChkOne
            label="Mentions (@you in a comment)"
            checked={on(p, "mentions")}
            onChange={(v) => set({ mentions: v })}
          />
          <ChkOne
            label="Assignments to you"
            checked={on(p, "assignments")}
            onChange={(v) => set({ assignments: v })}
          />
          <ChkOne
            label="Status changes on your findings"
            checked={on(p, "statusChanges")}
            onChange={(v) => set({ statusChanges: v })}
          />
          <ChkOne
            label="SLA warnings and breaches"
            checked={on(p, "sla")}
            onChange={(v) => set({ sla: v })}
          />
          <ChkOne
            label="Weekly digest (stored for the mailer you connect later)"
            checked={!!p.weeklyDigest}
            onChange={(v) => set({ weeklyDigest: v })}
          />
        </div>
        <hr className="sep" />
        <ChkOne
          label="Quiet hours - hold everything except SLA alerts"
          checked={qh.enabled}
          onChange={(v) => {
            const next = { ...qh, enabled: v };
            setQh(next);
            set({ quietHours: next });
          }}
        />
        <div className="row">
          <F
            label="From"
            type="time"
            value={qh.start}
            onChange={(v) => setQh((o) => ({ ...o, start: v }))}
          />
          <F
            label="To"
            type="time"
            value={qh.end}
            onChange={(v) => setQh((o) => ({ ...o, end: v }))}
          />
          <Btn onClick={() => set({ quietHours: qh })}>Save quiet hours</Btn>
        </div>
        <p className="m" style={{ fontSize: 12 }}>
          Notification preferences are enforced by the server - turned-off kinds are never created,
          quiet hours included.
        </p>
      </Card>
      <Card title="Appearance and defaults">
        <Sel
          label="Density"
          value={p.density === "compact" ? "compact" : "comfortable"}
          onChange={(v) => set({ density: v })}
          options={["comfortable|Comfortable", "compact|Compact"]}
        />
        <Sel
          label="Date format"
          value={p.dateFormat || "regional"}
          onChange={(v) => set({ dateFormat: v })}
          options={[
            "regional|Regional (31 Dec 2026)",
            "iso|ISO (2026-12-31)",
            "us|US (12/31/2026)",
          ]}
        />
        <Sel
          label="Open this page after sign-in"
          value={p.defaultPage || "dashboard"}
          onChange={(v) => set({ defaultPage: v })}
          options={["dashboard|Dashboard", "reports|Reports tracker", "projects|Projects"]}
        />
        <Sel
          label="Tracker default view"
          value={p.defaultView || "table"}
          onChange={(v) => set({ defaultView: v })}
          options={["table|Table", "board|Board (Kanban)", "graph|Graph (D3)", "timeline|Timeline"]}
        />
        <Sel
          label="Default severity for new reports"
          value={p.defaultSeverity || "Medium"}
          onChange={(v) => set({ defaultSeverity: v })}
          options={SEVS}
        />
        <p className="m" style={{ fontSize: 12 }}>
          Defaults apply on this device's next sign-in / page load and follow you across devices.
        </p>
      </Card>
    </>
  );
}

const CONN_TYPES = [
  ["https", "HTTPS endpoint - your VPS or any server"],
  ["s3", "S3-compatible storage - AWS / MinIO / R2 / Backblaze / Tigris"],
  ["webdav", "WebDAV folder - VPS, Nextcloud, rclone"],
];
const destSummary = (c) =>
  c.type === "s3"
    ? `${c.endpoint || "AWS S3"} / ${c.bucket}${c.prefix ? " / " + c.prefix : ""}`
    : `${c.url}${c.prefix ? " (" + c.prefix + ")" : ""}`;

export function BackupConnectionsCard() {
  const ctx = useApp();
  const conns = ctx.backupConnections || [];
  const blank = {
    name: "",
    type: "https",
    url: "",
    endpoint: "",
    bucket: "",
    region: "auto",
    prefix: "",
    username: "",
    accessKeyId: "",
    secret: "",
    passphrase: "",
    autoOnExport: false,
    includeFiles: true,
  };
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [clearPass, setClearPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((o) => ({ ...o, [k]: v }));
  const exportable = ctx.projects.filter((p) => ctx.can("export", p.id)).map((p) => p.id);

  const startEdit = (c) => {
    setEditingId(c.id);
    setClearPass(false);
    setForm({
      ...blank,
      name: c.name,
      type: c.type,
      url: c.url || "",
      endpoint: c.endpoint || "",
      bucket: c.bucket || "",
      region: c.region || "auto",
      prefix: c.prefix || "",
      username: c.username || "",
      accessKeyId: c.accessKeyId || "",
      secret: "",
      passphrase: "",
      autoOnExport: !!c.autoOnExport,
      includeFiles: c.includeFiles !== false,
    });
  };
  const save = async () => {
    const payload = { ...form };
    if (!payload.secret) delete payload.secret;
    if (!payload.passphrase) delete payload.passphrase;
    if (clearPass) payload.clearPassphrase = true;
    setBusy(true);
    const out = editingId
      ? await ctx.updateConnection(editingId, payload)
      : await ctx.createConnection(payload);
    setBusy(false);
    if (out) {
      setForm(blank);
      setEditingId(null);
      setClearPass(false);
    }
  };
  const test = async (c) => {
    const out = await ctx.testConnection(c.id);
    if (out) ctx.say(out.message || (out.ok ? "Connection works" : "Connection failed"), !out.ok);
  };
  const runNow = async (c) => {
    const out = await ctx.runBackup(c.id, exportable);
    if (out) ctx.say(out.message || "Backup finished", !out.ok);
  };
  const editing = conns.find((c) => c.id === editingId);

  return (
    <Card title="Backup destinations - VPS, S3, WebDAV" className="wide">
      <p className="m" style={{ marginBottom: 12, fontSize: 12.5 }}>
        Send a full backup (every project you can export: findings, comments, history, attachments,
        members, rules, invites, audit log and API-key/webhook metadata) straight to storage you
        control. Secrets are encrypted on the server and never shown again. Asset credential notes
        are excluded. CSV/JSON/XML reports can also be downloaded below under “Export everything”.
      </p>
      {conns.length === 0 && <p className="m">No backup destinations yet - add your VPS below.</p>}
      {conns.map((c) => (
        <div
          key={c.id}
          style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10, marginBottom: 10 }}
        >
          <p>
            <b>{c.name}</b>{" "}
            <span className="p">
              {CONN_TYPES.find(([v]) => v === c.type)?.[1].split(" - ")[0] || c.type}
            </span>
          </p>
          <p className="m" style={{ fontSize: 12.5 }}>
            {destSummary(c)}
          </p>
          <p className="m" style={{ fontSize: 12.5 }}>
            {c.lastRunAt
              ? `Last backup ${new Date(c.lastRunAt).toLocaleString("en-GB")} - ${c.lastStatus || "done"}`
              : "Never run yet"}
            {c.lastError ? ` · ${c.lastError}` : ""}
            {c.autoOnExport ? " · sends after every download" : ""}
            {c.hasPassphrase ? " · payload passphrase-encrypted" : ""}
          </p>
          <div className="row">
            <Btn onClick={() => test(c)}>Test connection</Btn>
            <Btn kind="pri" disabled={!exportable.length} onClick={() => runNow(c)}>
              Back up now
            </Btn>
            <Btn onClick={() => startEdit(c)}>Edit</Btn>
            <Btn
              className="danger"
              onClick={() => {
                if (confirm(`Remove backup destination ${c.name}?`)) ctx.deleteConnection(c.id);
              }}
            >
              Remove
            </Btn>
          </div>
        </div>
      ))}
      <hr className="sep" />
      <h2 style={{ marginBottom: 10 }}>{editingId ? "Edit destination" : "Add a destination"}</h2>
      <F label="Name" value={form.name} onChange={set("name")} placeholder="My VPS (Hetzner)" />
      <Sel
        label="Type"
        value={form.type}
        onChange={set("type")}
        options={CONN_TYPES.map(([v, l]) => `${v}|${l}`)}
      />
      {form.type === "https" && (
        <>
          <F
            label="Endpoint URL (receives a PUT with the backup JSON)"
            value={form.url}
            onChange={set("url")}
            placeholder="https://your-vps.example:8443/mitigo-backup"
          />
          <F
            label={
              editingId
                ? "Bearer token (leave blank to keep the saved one)"
                : "Bearer token (optional)"
            }
            type="password"
            value={form.secret}
            onChange={set("secret")}
          />
        </>
      )}
      {form.type === "s3" && (
        <>
          <F
            label="Endpoint (blank = AWS; MinIO example: http://minio:9000)"
            value={form.endpoint}
            onChange={set("endpoint")}
            placeholder="https://s3.eu-west-1.amazonaws.com"
          />
          <div className="row">
            <F
              label="Bucket"
              value={form.bucket}
              onChange={set("bucket")}
              placeholder="mitigo-backups"
            />
            <F
              label="Region (auto = us-east-1 signing)"
              value={form.region}
              onChange={set("region")}
            />
          </div>
          <F label="Access key ID" value={form.accessKeyId} onChange={set("accessKeyId")} />
          <F
            label={editingId ? "Secret access key (leave blank to keep)" : "Secret access key"}
            type="password"
            value={form.secret}
            onChange={set("secret")}
          />
        </>
      )}
      {form.type === "webdav" && (
        <>
          <F
            label="WebDAV folder URL"
            value={form.url}
            onChange={set("url")}
            placeholder="https://your-vps.example/backups/"
          />
          <F label="Username" value={form.username} onChange={set("username")} />
          <F
            label={editingId ? "Password (leave blank to keep)" : "Password"}
            type="password"
            value={form.secret}
            onChange={set("secret")}
          />
        </>
      )}
      {form.type !== "https" && (
        <F
          label="Folder / key prefix (optional)"
          value={form.prefix}
          onChange={set("prefix")}
          placeholder="mitigo"
        />
      )}
      <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
        <ChkOne
          label="Send a backup automatically after every download"
          checked={form.autoOnExport}
          onChange={set("autoOnExport")}
        />
        <ChkOne
          label="Include attachment files in the backup (base64, up to 20 MB total)"
          checked={form.includeFiles}
          onChange={set("includeFiles")}
        />
      </div>
      <F
        label={
          editing?.hasPassphrase
            ? "New payload passphrase (leave blank to keep)"
            : "Encrypt the backup payload with a passphrase (optional)"
        }
        type="password"
        value={form.passphrase}
        onChange={set("passphrase")}
      />
      {editing?.hasPassphrase && (
        <ChkOne label="Remove the payload passphrase" checked={clearPass} onChange={setClearPass} />
      )}
      <div className="row">
        <Btn kind="pri" disabled={busy} onClick={save}>
          {busy ? "Saving…" : editingId ? "Save changes" : "Add destination"}
        </Btn>
        {editingId && (
          <Btn
            onClick={() => {
              setEditingId(null);
              setForm(blank);
            }}
          >
            Cancel edit
          </Btn>
        )}
      </div>
      <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
        HTTPS: any server that accepts a PUT works - a tiny script on your VPS is enough (see the
        guide). S3: works with AWS, MinIO on your VPS, Cloudflare R2 and Backblaze B2. WebDAV:
        Nextcloud, rclone serve, Apache/Nginx WebDAV modules. With a payload passphrase the stored
        file is an encrypted envelope (scrypt + AES-256-GCM) - keep the passphrase with the backup.
      </p>
    </Card>
  );
}

export function DeveloperCard() {
  const ctx = useApp();
  const [showUserId, setShowUserId] = useState(false);
  const origin = typeof location !== "undefined" ? location.origin : "";
  const copy = (t) =>
    navigator.clipboard?.writeText(t).then(
      () => ctx.say("Copied"),
      () => ctx.say("Copy failed", true),
    );
  const snippet = [
    "# Create a draft finding with a project API key (mtg_… from Settings → API keys)",
    `curl -X POST ${origin}/api/projects/PROJECT_ID/reports \\`,
    '  -H "Authorization: Bearer mtg_YOUR_KEY" -H "Content-Type: application/json" \\',
    '  -d \'{"title":"Example finding","severity":"High","draft":true}\'',
    "",
    "# Full audit log for the key's project",
    `curl ${origin}/api/projects/PROJECT_ID/audit -H "Authorization: Bearer mtg_YOUR_KEY"`,
    "",
    "# Comment on a finding (key creator needs the comment permission)",
    `curl -X POST ${origin}/api/reports/MTG-0001/comments \\`,
    '  -H "Authorization: Bearer mtg_YOUR_KEY" -H "Content-Type: application/json" \\',
    '  -d \'{"text":"Looking into this now"}\'',
    "",
    "# Trigger a saved backup destination from cron on your VPS",
    `curl -X POST ${origin}/api/me/connections/DESTINATION_ID/run -H "Authorization: Bearer YOUR_SESSION_TOKEN" -H "Content-Type: application/json" -d '{}'`,
  ].join("\n");
  return (
    <Card title="Developer settings" className="wide">
      <div className="row" style={{ marginBottom: 10 }}>
        <Btn onClick={() => copy(ctx.user.id)}>Copy my user ID</Btn>
        <Btn onClick={() => copy(snippet)}>Copy curl examples</Btn>
        <Btn onClick={() => ctx.exportAuditLog(null, "json")}>Audit log (JSON)</Btn>
        <Btn onClick={() => ctx.exportAuditLog(null, "csv")}>Audit log (CSV)</Btn>
        <Btn go="api-center">API &amp; health page</Btn>
      </div>
      <List
        items={[
          `Signed in as ${ctx.user.name} <${ctx.user.email}> · member since ${fmtDate(ctx.user.createdAt)}`,
          `Projects: ${ctx.projects.length} · API keys (visible to you): ${ctx.apiKeys.length} · Webhooks: ${ctx.webhooks.length} · Backup destinations: ${(ctx.backupConnections || []).length}`,
          "API keys (mtg_…) act as their creator but only inside their own project; they cannot call /api/state or account endpoints.",
          "Every permission and workflow rule is also enforced for API-key calls.",
        ]}
      />
      <div className="row" style={{ margin: "10px 0" }}>
        <span className="m">User ID:</span>
        <span className="mono">
          {showUserId ? ctx.user.id : "••••••••" + ctx.user.id.slice(-4)}
        </span>
        <Btn onClick={() => setShowUserId((v) => !v)}>{showUserId ? "Hide" : "View"}</Btn>
      </div>
      <TA label="curl examples" value={snippet} onChange={() => {}} />
      <p className="m" style={{ fontSize: 12 }}>
        Endpoints: GET /api/state · /api/me · /api/audit · POST/PATCH /api/projects/:id (+
        /transfer, /rules, /roles, /reports, /assets, /keys, /invite) · /api/reports/:ref/*
        (comments, files, fix, closure, revalidation, approve, assign, severity, DELETE) ·
        /api/me/connections (+ /test, /run) · /api/webhooks (+ /test).
      </p>
    </Card>
  );
}

export function ExportEverythingCard() {
  const ctx = useApp();
  const exportable = ctx.projects.filter((p) => ctx.can("export", p.id)).map((p) => p.id);
  return (
    <Card title="Export everything - reports, attachments, logs" className="wide">
      <p className="m" style={{ marginBottom: 12, fontSize: 12.5 }}>
        The ZIP contains the report in every format (PDF, Excel, Word, CSV, JSON, XML, HTML,
        Markdown), all attachments, <b>logs/audit-log.json + .csv</b> (full audit, not just the last
        300),
        <b> backup/state.json</b> (complete redacted snapshot: projects, members, rules, roles,
        invites, notifications, API-key and webhook metadata) and a manifest.json. Asset credential
        notes and secrets are never included.
      </p>
      {exportable.length === 0 ? (
        <p className="m">
          Your roles do not include Export on any project - ask a Project Manager.
        </p>
      ) : (
        <div className="row" style={{ marginBottom: 10 }}>
          <DownloadBar projectIds={exportable} />
        </div>
      )}
      <div className="row">
        <Btn onClick={() => ctx.exportAuditLog(null, "csv")}>Full audit log (CSV)</Btn>
        <Btn onClick={() => ctx.exportAuditLog(null, "json")}>Full audit log (JSON)</Btn>
        <Btn onClick={() => ctx.nav("export")}>Report builder</Btn>
      </div>
      <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
        Prefer storage you control? Add a backup destination above (VPS HTTPS endpoint,
        S3-compatible bucket or WebDAV) and backups land there - manually, or automatically after
        every download.
      </p>
    </Card>
  );
}
