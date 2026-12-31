import React, { useEffect, useState } from "react";
import { useApp } from "../store.jsx";
import { api } from "../api.js";
import { Card, Grid, Btn, F, Sel, Head, Table, TimeAgo } from "../comps.jsx";
import { RecentVulnsCard, CveLookup } from "../connectors.jsx";

const SERVICE_LABELS = { database: "Database", osv: "OSV CVE lookup", nvd: "NVD feed" };
const SERVICE_ORDER = ["database", "osv", "nvd"];

function HealthBars({ samples }) {
  if (!samples.length)
    return (
      <p className="m" style={{ fontSize: 12 }}>
        No probes yet. Press Probe now.
      </p>
    );
  const max = Math.max(...samples.map((s) => s.ms || 0), 60);
  return (
    <div className="health-bars" role="img" aria-label="Last 30 health probe results">
      {samples.map((s, i) => (
        <i
          key={i}
          title={`${s.ok ? "OK" : "Failed"} in ${s.ms} ms`}
          style={{
            height: s.ok ? Math.max(10, Math.round(((s.ms || 0) / max) * 100)) + "%" : "100%",
            background: s.ok ? "var(--lime)" : "var(--red)",
          }}
        />
      ))}
    </div>
  );
}

function StatusPill({ ok, okText, badText }) {
  return (
    <span
      className="p"
      style={{ color: ok ? "var(--lime)" : "var(--red)", borderColor: "currentColor" }}
    >
      {ok ? okText : badText}
    </span>
  );
}

export function ApiCenter() {
  const ctx = useApp();
  const origin = typeof location !== "undefined" ? location.origin : "";
  const [health, setHealth] = useState(null);
  const [healthErr, setHealthErr] = useState("");
  const [keyPid, setKeyPid] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyExpires, setKeyExpires] = useState("");
  const [keyScope, setKeyScope] = useState("full");
  const [keyIps, setKeyIps] = useState("");
  const [spec, setSpec] = useState(null);
  const [pgPath, setPgPath] = useState("/api/public/health");
  const [pgOut, setPgOut] = useState("");
  const [pgBusy, setPgBusy] = useState(false);
  const [newKey, setNewKey] = useState("");
  const copy = (t) =>
    navigator.clipboard?.writeText(t).then(
      () => ctx.say("Copied"),
      () => ctx.say("Copy failed", true),
    );

  const loadHealth = async () => {
    try {
      const h = await api.get("/api/health?probe=1");
      setHealth(h);
      setHealthErr("");
    } catch (e) {
      setHealthErr(e.message);
    }
  };
  useEffect(() => {
    ctx
      .openApiSpec()
      .then((s) => {
        if (s) setSpec(s);
      })
      .catch(() => {});
  }, []);
  const runPlayground = async () => {
    setPgBusy(true);
    setPgOut("");
    try {
      const out = await api.get(pgPath.startsWith("/api/") ? pgPath : "/api" + pgPath);
      setPgOut(JSON.stringify(out, null, 2).slice(0, 12000));
    } catch (e) {
      setPgOut("Error: " + e.message);
    }
    setPgBusy(false);
  };
  useEffect(() => {
    loadHealth();
    // Only poll while the tab is visible so a background tab costs no requests.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") loadHealth();
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") loadHealth();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const firstManageable = ctx.projects.find(
    (p) => ctx.can("manage_integrations", p.id) || ctx.can("manage_members", p.id),
  )?.id;
  const pid = keyPid || firstManageable || ctx.projects[0]?.id || "";
  const myKeys = ctx.apiKeys.filter((k) => !pid || k.project_id === pid);
  const conns = ctx.backupConnections || [];

  const publicEndpoints = [
    [
      "/api/public/health",
      "Service status, response times and uptime per check. Point your monitor here.",
      `curl ${origin}/api/public/health`,
    ],
    [
      "/api/public/stats",
      "Aggregate counts over public projects: totals by severity and status.",
      `curl ${origin}/api/public/stats`,
    ],
    [
      "/api/public/projects",
      "Projects shared publicly, with finding counts per project.",
      `curl ${origin}/api/public/projects`,
    ],
    [
      "/api/public/projects/:id",
      "One public project with sanitized findings, member roles and assets.",
      `curl ${origin}/api/public/projects/PROJECT_ID`,
    ],
    [
      "/api/public/cve/:id",
      "CVE lookup: OSV details, CVSS, CWE and the CISA KEV flag.",
      `curl ${origin}/api/public/cve/CVE-2024-3094`,
    ],
    [
      "/api/connectors/recent",
      "Recent vulnerabilities: newly published CVEs from NVD, searchable with ?q= and ?days=.",
      `curl ${origin}/api/connectors/recent?q=apache&days=7`,
    ],
  ];
  const authSnippet = [
    "# Full state for your session (browser sign-in token)",
    `curl ${origin}/api/state -H "Authorization: Bearer YOUR_SESSION_TOKEN"`,
    "",
    "# Create a draft finding with a project API key",
    `curl -X POST ${origin}/api/projects/PROJECT_ID/reports \\`,
    '  -H "Authorization: Bearer mtg_YOUR_KEY" -H "Content-Type: application/json" \\',
    '  -d \'{"title":"Example finding","severity":"High","draft":true}\'',
    "",
    "# Trigger a saved backup destination (cron on your VPS)",
    `curl -X POST ${origin}/api/me/connections/DESTINATION_ID/run -H "Authorization: Bearer YOUR_SESSION_TOKEN" -H "Content-Type: application/json" -d '{}'`,
  ].join("\n");

  return (
    <>
      <Head
        title="API & health"
        muted="keys, probes, public endpoints, backups"
        actions={
          <>
            <Btn onClick={loadHealth}>Probe now</Btn>
            <a className="btnlink" href="/docs">
              Guide
            </a>
          </>
        }
      />
      {healthErr && (
        <p role="alert" style={{ color: "var(--red)", marginBottom: 12 }}>
          {healthErr}
        </p>
      )}

      <Grid>
        <Card
          title="Service health"
          wide
          sub={
            health?.at ? `last probe ${new Date(health.at).toLocaleString("en-GB")}` : "probing…"
          }
        >
          {health ? (
            <>
              <div className="row" style={{ marginBottom: 12 }}>
                <StatusPill
                  ok={health.status === "operational"}
                  okText="All systems operational"
                  badText="Some services degraded"
                />
                {health.guest && (
                  <span className="m" style={{ fontSize: 12 }}>
                    Guest mode: probes run locally in this browser (storage write test + CVE feeds).
                  </span>
                )}
              </div>
              {SERVICE_ORDER.map((name) => {
                const s = health.services[name];
                if (!s) return null;
                return (
                  <div key={name} style={{ marginBottom: 14 }}>
                    <div
                      className="row"
                      style={{ justifyContent: "space-between", marginBottom: 4 }}
                    >
                      <span>
                        <b>{SERVICE_LABELS[name] || name}</b>{" "}
                        <StatusPill ok={s.ok} okText="Operational" badText="Unreachable" />
                      </span>
                      <span className="m" style={{ fontSize: 12 }}>
                        last {s.ms} ms
                        {s.uptimePct !== null ? ` · ${s.uptimePct}% of checks OK` : ""}
                      </span>
                    </div>
                    <HealthBars samples={s.samples} />
                  </div>
                );
              })}
              <p className="m" style={{ fontSize: 12 }}>
                Bars show the last 30 probes: taller means slower, red means the probe failed.
                Probes run when this page opens and every 30 seconds while it stays open. External
                monitors can use the public endpoint <code>GET /api/public/health</code> without any
                key.
              </p>
            </>
          ) : (
            <p className="m">Probing services…</p>
          )}
        </Card>
      </Grid>

      <Grid>
        <RecentVulnsCard />
      </Grid>

      <Grid>
        <Card
          title="API keys"
          wide
          sub="mtg_ keys act as their creator, only inside their own project"
        >
          {ctx.projects.length === 0 ? (
            <p className="m">Create a project first, then mint keys for it here.</p>
          ) : (
            <>
              <div className="row" style={{ alignItems: "flex-end", marginBottom: 12 }}>
                <Sel
                  label="Project"
                  value={pid}
                  onChange={setKeyPid}
                  options={ctx.projects.map((p) => p.id + "|" + p.name)}
                />
                <F
                  label="Key name"
                  value={keyName}
                  onChange={setKeyName}
                  placeholder="CI pipeline"
                />
                <F
                  label="Expires (optional)"
                  type="date"
                  value={keyExpires}
                  onChange={setKeyExpires}
                />
                <Sel
                  label="Scope"
                  value={keyScope}
                  onChange={setKeyScope}
                  options={["full|Full", "read|Read only", "comment|Read + comment"]}
                />
                <F
                  label="Allowed IPs (comma separated)"
                  value={keyIps}
                  onChange={setKeyIps}
                  placeholder="203.0.113.10"
                />
                <Btn
                  kind="pri"
                  disabled={!pid}
                  onClick={async () => {
                    const t = await ctx.createApiKey(pid, keyName, {
                      expiresAt: keyExpires ? new Date(keyExpires + "T23:59:59").toISOString() : "",
                      scopes: keyScope,
                      allowedIps: keyIps,
                    });
                    if (t) {
                      setNewKey(t);
                      setKeyName("");
                    }
                  }}
                >
                  Create key
                </Btn>
              </div>
              {newKey && (
                <p
                  style={{
                    color: "var(--lime)",
                    fontSize: 13,
                    marginBottom: 10,
                    wordBreak: "break-all",
                  }}
                >
                  Copy now, shown once: <code>{newKey}</code>{" "}
                  <Btn onClick={() => copy(newKey)}>Copy key</Btn>
                </p>
              )}
              <p className="m" style={{ fontSize: 12, marginBottom: 10 }}>
                Keys can expire, carry a scope (full / read-only / read + comment) and an IP
                allowlist. The server allows each scope a fixed list of routes: read serves the
                project data reads, comment adds the two comment routes, and full covers the report,
                asset and file routes. No key can manage keys, members, roles, invitations,
                transfers, share links, webhooks or project rules. Expired or out-of-scope calls get
                a 403. Only managers of the selected project can create or revoke its keys, and only
                while the project allows API keys (Project settings). Keys cannot call account
                endpoints such as /api/state. Every normal permission and workflow rule still
                applies to key calls.
              </p>
              {myKeys.length ? (
                <Table
                  cols={[
                    "Name",
                    "Key",
                    "Project",
                    "Scope",
                    "Expires",
                    "Created by",
                    "Created",
                    "Last used",
                    "",
                  ]}
                  rows={myKeys.map((k) => [
                    k.name,
                    <code key="c">{k.prefix}…</code>,
                    ctx.projectOf(k.project_id)?.name || "",
                    k.scopes || "full",
                    k.expiresAt ? new Date(k.expiresAt).toLocaleDateString("en-GB") : "Never",
                    ctx.userByName(k.createdBy || k.created_by || "").name,
                    new Date(k.createdAt).toLocaleDateString("en-GB"),
                    k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString("en-GB") : "Never",
                    <Btn
                      key="b"
                      className="danger"
                      onClick={() => {
                        if (
                          window.confirm(
                            "Revoke this key? Integrations using it will stop working.",
                          )
                        )
                          ctx.revokeApiKey(k.id);
                      }}
                    >
                      Revoke
                    </Btn>,
                  ])}
                />
              ) : (
                <p className="m">No keys for this project yet.</p>
              )}
            </>
          )}
        </Card>
      </Grid>

      <Grid>
        <Card title="Backup destinations" wide sub="delivery status of every saved destination">
          {conns.length === 0 ? (
            <p className="m">
              No backup destinations saved yet. Add a VPS HTTPS endpoint, S3-compatible bucket or
              WebDAV folder in <Btn go="settings">Settings</Btn> and backups will land there.
            </p>
          ) : (
            <Table
              cols={["Destination", "Type", "Status", "Last run", ""]}
              rows={conns.map((c) => [
                c.name || c.type,
                { s3: "S3 bucket", https: "HTTPS endpoint", webdav: "WebDAV" }[c.type] || c.type,
                c.lastStatus === "OK" ? (
                  <span
                    key="s"
                    className="p"
                    style={{ color: "var(--lime)", borderColor: "currentColor" }}
                  >
                    OK
                  </span>
                ) : c.lastStatus === "Failed" ? (
                  <span
                    key="s"
                    className="p"
                    style={{ color: "var(--red)", borderColor: "currentColor" }}
                  >
                    Failed
                  </span>
                ) : (
                  <span key="s" className="p">
                    Never run
                  </span>
                ),
                c.lastRunAt ? (
                  <span key="t">
                    <TimeAgo iso={c.lastRunAt} />
                    <br />
                    <span className="m">{new Date(c.lastRunAt).toLocaleString("en-GB")}</span>
                  </span>
                ) : (
                  "Never"
                ),
                c.lastError ? (
                  <span key="e" style={{ color: "var(--red)", fontSize: 12 }}>
                    {c.lastError}
                  </span>
                ) : (
                  ""
                ),
              ])}
            />
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <Btn go="settings">Manage destinations</Btn>
            <Btn go="export">Export everything</Btn>
          </div>
        </Card>
      </Grid>

      <Grid>
        <Card title="Public API" wide sub="no key required, rate limited per IP">
          <Table
            cols={["Endpoint", "What it gives", ""]}
            rows={publicEndpoints.map(([path, desc, curl]) => [
              <code key="p">{path}</code>,
              desc,
              <Btn key="b" onClick={() => copy(curl)}>
                Copy curl
              </Btn>,
            ])}
          />
          <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
            Public endpoints only ever expose projects whose access allows public viewing, and only
            the sanitized fields: titles, severities, statuses, types, CVE ids, dates, member names
            and roles. Finding bodies, comments, files, asset URLs and credentials are never
            included.
          </p>
        </Card>
      </Grid>

      <Grid>
        <Card
          title="API playground (OpenAPI)"
          wide
          sub={
            spec
              ? `${spec.info?.title || "Mitigo API"} v${spec.info?.version || ""}`
              : "loading spec…"
          }
        >
          {spec ? (
            <>
              <div className="row" style={{ alignItems: "flex-end" }}>
                <Sel
                  label="GET endpoint"
                  value={pgPath}
                  onChange={setPgPath}
                  options={Object.entries(spec.paths || {})
                    .filter(([, v]) => v.get)
                    .map(([pp]) => pp)}
                />
                <F
                  label="…or type a path"
                  value={pgPath}
                  onChange={setPgPath}
                  placeholder="/api/public/health"
                />
                <Btn kind="pri" disabled={pgBusy} onClick={runPlayground}>
                  {pgBusy ? "Running…" : "Run with my session"}
                </Btn>
                <a className="btnlink" href="/api/openapi.json" target="_blank" rel="noreferrer">
                  OpenAPI JSON
                </a>
              </div>
              <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                Playground calls run with your signed-in session (browser token). For automation use
                a project API key instead. Replace path parameters (like :id) with real values
                before running.
              </p>
              {pgOut && (
                <pre
                  className="snippet"
                  style={{ marginTop: 10, maxHeight: 360, overflow: "auto" }}
                >
                  {pgOut}
                </pre>
              )}
            </>
          ) : (
            <p className="m">Loading the OpenAPI document from /api/openapi.json…</p>
          )}
        </Card>
      </Grid>

      <Grid>
        <Card title="Authenticated API examples" wide>
          <div className="row" style={{ marginBottom: 10 }}>
            <Btn onClick={() => copy(authSnippet)}>Copy curl examples</Btn>
            <a className="btnlink" href="/docs">
              Open the guide
            </a>
          </div>
          <pre className="snippet">{authSnippet}</pre>
          <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
            Endpoints: GET /api/state · /api/me · /api/audit · /api/health · POST/PATCH
            /api/projects/:id (+ /transfer, /rules, /roles, /reports, /assets, /keys, /invite) ·
            /api/reports/:ref/* (comments, files, fix, closure, revalidation, approve, assign,
            severity, DELETE) · /api/me/connections (+ /test, /run) · /api/webhooks (+ /test) ·
            /api/connectors/cve/:id · /api/connectors/latest.
          </p>
        </Card>
      </Grid>
    </>
  );
}
