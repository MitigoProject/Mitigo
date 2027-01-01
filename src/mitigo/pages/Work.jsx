import { downloadFile, api } from "../api.js";
import { parseImportFile } from "../importers.js";
import { reactionSummary, REACTION_EMOJIS } from "../reactions.js";
import { DownloadBar } from "../download.jsx";
import { CvssCalculator } from "../cvss-calculator.jsx";
import React, { useMemo, useState } from "react";
import { useApp, slaDaysLeft, SEVS, FLOW } from "../store.jsx";
import { Icon } from "../icons.jsx";
import {
  Card,
  Grid,
  Btn,
  Head,
  F,
  TA,
  Sel,
  Table,
  SevPill,
  StPill,
  List,
  download,
  Empty,
  refCell,
  NoProject,
  Modal,
} from "../comps.jsx";
import { ReportLifecycle } from "../tracker-viz.jsx";
import { workloadByAssignee } from "../tracker-data.js";
import { Markdown, MarkdownField } from "../markdown.jsx";
import { CveLookup } from "../connectors.jsx";
import { CONFIDENTIALITY_LABELS, VISIBILITY_LABELS, accessOf } from "../access.js";
import { duplicateSuggestions } from "../metrics.js";
import { POC_LINK_HELP, pocLinkList } from "../poc-links.js";
import { PROJECT_FILE_DEFAULTS } from "../storage-caps.js";
import { AiAssist, AiDraftCard } from "../ai-cards.jsx";

export const REPORT_TEMPLATES = {
  Blank: {},
  "SQL injection": {
    type: "Injection",
    cwe: "CWE-89",
    owasp: "A03:2021 Injection",
    description: "User input is concatenated into a SQL query.",
    impact: "Authentication bypass and data extraction.",
    steps: "1. \n2. \n3. ",
    poc: "POST /x HTTP/1.1\nparam=' OR 1=1--",
    remediation: "Use parameterised queries.",
  },
  XSS: {
    type: "Cross-site scripting",
    cwe: "CWE-79",
    owasp: "A03:2021 Injection",
    description: "Reflected input is rendered without encoding.",
    impact: "Session theft in victim browser.",
    steps: "1. \n2. ",
    poc: "<img src=x onerror=alert(1)>",
    remediation: "Contextual output encoding + CSP.",
  },
  IDOR: {
    type: "Broken access control",
    cwe: "CWE-639",
    owasp: "A01:2021 Broken Access Control",
    description: "Object references are not ownership-checked.",
    impact: "Cross-tenant data access.",
    steps: "1. \n2. ",
    poc: "GET /resource/{id} returns other tenant data",
    remediation: "Enforce per-user authorization on every object read.",
  },
};

function FileLink({ file }) {
  const ctx = useApp();
  return (
    <a
      href="#"
      onClick={(e) => {
        e.preventDefault();
        downloadFile(file).catch((err) => ctx.say(err.message, true));
      }}
    >
      {file.name}
    </a>
  );
}

export function Projects() {
  const ctx = useApp();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [orgId, setOrgId] = useState("");
  const [busy, setBusy] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [trash, setTrash] = useState(false);
  const exportable = ctx.projects
    .filter((p) => !p.deletedAt && ctx.can("export", p.id))
    .map((p) => p.id);
  const live = ctx.projects;
  const trashed = ctx.trashedProjects || [];
  const shown = trash ? trashed : live;
  const create = async () => {
    if (!name.trim()) return ctx.say("Give the project a name first", true);
    setBusy(true);
    await ctx.createProject({ name, description: desc, orgId });
    setBusy(false);
    setName("");
    setDesc("");
    setOrgId("");
    setShowNew(false);
  };
  const remove = (p) => {
    if (
      !confirm(
        `Move "${p.name}" to the trash? Findings, assets and members stay attached and only the Owner can restore it.`,
      )
    )
      return;
    ctx.deleteProject(p.id);
  };
  return (
    <>
      <Head
        title="Projects"
        muted={trash ? `${trashed.length} in trash` : `${live.length} active`}
        actions={
          <>
            {trashed.length > 0 && (
              <Btn kind={trash ? "pri" : ""} onClick={() => setTrash((v) => !v)}>
                <Icon name="trash" size={15} />
                {trash ? "Back to projects" : `Trash (${trashed.length})`}
              </Btn>
            )}
            <Btn kind="pri" onClick={() => setShowNew(true)}>
              <Icon name="plus" size={15} />
              New project
            </Btn>
            {!trash && exportable.length > 0 && <DownloadBar projectIds={exportable} />}
          </>
        }
      />
      {shown.length === 0 ? (
        <Empty
          title={trash ? "Nothing in the trash" : "No projects yet"}
          note={
            trash
              ? "Projects you delete land here and stay restorable until you restore them."
              : "Create your first project - you become its Project Manager. Or open an invite link you received."
          }
        />
      ) : (
        <ul className="rowlist proj-list">
          {shown.map((p) => {
            const open = ctx
              .reportsIn(p.id)
              .filter(
                (r) =>
                  !r.deletedAt &&
                  !["Closed", "Risk Accepted", "Duplicate", "False Positive", "Draft"].includes(
                    r.status,
                  ),
              ).length;
            const members = ctx.projectMembers(p.id).length;
            const acc = accessOf(ctx.rulesFor(p.id));
            const isOwner = p.ownerId === ctx.user?.id;
            return (
              <li className="rowitem proj-row" key={p.id}>
                <span className="proj-tile" aria-hidden="true">
                  {(p.name || "?")
                    .split(/\s+/)
                    .map((w) => w[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <div className="proj-row-main">
                  <button
                    type="button"
                    className="rowtitle"
                    onClick={() => ctx.openProject(p.id)}
                    title={p.name}
                  >
                    {p.name}
                  </button>
                  <p className="m rowmeta">
                    {members} member{members === 1 ? "" : "s"} · {open} open finding
                    {open === 1 ? "" : "s"} · {VISIBILITY_LABELS[acc.visibility]} ·{" "}
                    {CONFIDENTIALITY_LABELS[acc.confidentiality]}
                    {p.orgId
                      ? " · " +
                        ((ctx.organizations || []).find((o) => o.id === p.orgId)?.name ||
                          "Organisation")
                      : ""}
                  </p>
                  {p.description ? <p className="m rowsay">{p.description}</p> : null}
                </div>
                <div className="rowacts">
                  {trash ? (
                    isOwner && (
                      <Btn kind="pri" onClick={() => ctx.restoreProject(p.id)}>
                        <Icon name="history" size={15} />
                        Restore
                      </Btn>
                    )
                  ) : (
                    <>
                      <Btn onClick={() => ctx.openProject(p.id)}>
                        Open
                        <Icon
                          name="arrowRight"
                          size={15}
                          style={{ marginLeft: 6, marginRight: 0 }}
                        />
                      </Btn>
                      {isOwner && (
                        <Btn className="danger" onClick={() => remove(p)} title="Move to trash">
                          <Icon name="trash" size={15} />
                          Delete
                        </Btn>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {showNew && (
        <Modal title="New project" onClose={() => setShowNew(false)}>
          <F label="Name" value={name} onChange={setName} placeholder="Acme web app" />
          <TA
            label="Description"
            value={desc}
            onChange={setDesc}
            placeholder="What are we testing?"
          />
          {(ctx.organizations || []).length > 0 && (
            <Sel
              label="Organisation"
              value={orgId}
              onChange={setOrgId}
              options={[
                "|No organisation",
                ...(ctx.organizations || [])
                  .filter((o) => !o.archived)
                  .map((o) => o.id + "|" + o.name),
              ]}
            />
          )}
          <div className="onb-info" style={{ marginTop: 14 }}>
            <div className="onb-info-row">
              <span className="onb-info-ic">
                <Icon name="cloud" size={17} />
              </span>
              <div>
                <b>Attachments go to shared cloud storage</b>
                <p className="m" style={{ fontSize: 12.5 }}>
                  Uploads are kept in object storage on this deployment, with a cap per project. A
                  report can also point at a Google Drive or OneDrive link instead - the file then
                  stays in your own drive and costs no space here.
                </p>
              </div>
            </div>
          </div>
          <div className="row">
            <Btn kind="pri" disabled={busy} onClick={create}>
              {busy ? "Creating…" : "Create project"}
            </Btn>
            <Btn onClick={() => setShowNew(false)}>Cancel</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Overview({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  if (!proj) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("view", pid)) return <Denied />;
  const reports = ctx.reportsIn(pid);
  const open = reports.filter(
    (r) =>
      !r.deletedAt &&
      !["Closed", "Risk Accepted", "Duplicate", "False Positive"].includes(r.status),
  );
  const onSla = open.filter((r) => !slaDaysLeft(r, ctx.rulesFor(pid)).overdue).length;
  const health = open.length ? Math.round((onSla / open.length) * 100) : 100;
  const members = ctx.projectMembers(pid);
  return (
    <>
      <Head
        title={proj.name}
        actions={
          <>
            <Btn onClick={() => ctx.nav("assets/" + pid)}>Assets</Btn>
            <Btn onClick={() => ctx.nav("members/" + pid)}>Members</Btn>
            <Btn onClick={() => ctx.nav("project-settings/" + pid)}>Project settings</Btn>
            <Btn onClick={() => ctx.nav("audit/" + pid)}>Audit log</Btn>
            <Btn onClick={() => ctx.nav("reports/" + pid)}>Reports</Btn>
            <Btn onClick={() => ctx.nav("graph/" + pid)}>Graph</Btn>
            <Btn onClick={() => ctx.nav("timeline/" + pid)}>Timeline</Btn>
            <Btn
              kind={ctx.watchedProjectIds.includes(pid) ? "pri" : ""}
              onClick={() => ctx.watchProject(pid, !ctx.watchedProjectIds.includes(pid))}
            >
              {ctx.watchedProjectIds.includes(pid) ? "Watching project" : "Watch project"}
            </Btn>
            {ctx.can("manage_settings", pid) && (
              <Btn
                onClick={() => {
                  if (
                    confirm(
                      "Clone this project? Assets and settings copy; findings stay in the original.",
                    )
                  )
                    ctx.cloneProject(pid);
                }}
              >
                Clone
              </Btn>
            )}
            {ctx.can("manage_settings", pid) && (
              <Btn onClick={() => ctx.archiveProject(pid, !ctx.rulesFor(pid).admin?.archived)}>
                {ctx.rulesFor(pid).admin?.archived ? "Unarchive" : "Archive"}
              </Btn>
            )}
          </>
        }
      />
      {proj.orgId && (
        <p className="m" style={{ marginBottom: 8 }}>
          Organisation:{" "}
          {(ctx.organizations || []).find((o) => o.id === proj.orgId)?.name || proj.orgId}
          {ctx.watchedProjectIds.includes(pid) ? " · you watch this project" : ""}
        </p>
      )}
      {ctx.rulesFor(pid).admin?.archived && (
        <Card className="wide" title="This project is archived">
          <p className="m">
            Read-only: findings and assets cannot change until a manager unarchives it in Project
            settings. Members, exports and backups still work.
          </p>
        </Card>
      )}
      <Grid>
        <Card title="Open findings">
          <div className="big">{open.length}</div>
        </Card>
        <Card title="SLA health">
          <div className="big">{health}%</div>
          <p className="m">{open.length - onSla} overdue</p>
        </Card>
        <Card title="Workload by assignee">
          {(() => {
            const wl = workloadByAssignee(reports, [
              "Closed",
              "Risk Accepted",
              "Duplicate",
              "False Positive",
            ]);
            if (!wl.length) return <p className="m">Nothing open right now.</p>;
            const max = Math.max(...wl.map((w) => w.weighted), 1);
            return wl.slice(0, 8).map((w) => (
              <div
                key={w.assigneeId || "none"}
                style={{ display: "flex", gap: 10, alignItems: "center", padding: "4px 0" }}
              >
                <span style={{ minWidth: 140 }}>
                  {w.assigneeId ? ctx.userByName(w.assigneeId).name : "Unassigned"}
                </span>
                <span
                  style={{
                    flex: 1,
                    height: 8,
                    background: "var(--line)",
                    borderRadius: 99,
                    overflow: "hidden",
                  }}
                >
                  <span
                    style={{
                      display: "block",
                      height: "100%",
                      width: `${Math.round((w.weighted / max) * 100)}%`,
                      background: "var(--pur)",
                    }}
                  />
                </span>
                <span className="m">
                  {w.open} open (w {w.weighted})
                </span>
              </div>
            ));
          })()}
          <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
            Weighted by severity (Critical 5 … Info 1), open findings only.
          </p>
        </Card>
        <Card title="Members and assets">
          <p>
            {members.length} members, {ctx.assetsIn(pid).length} assets
          </p>
        </Card>
        <Card title="Latest findings" className="wide">
          {reports.length === 0 ? (
            <p className="m">No findings yet - file the first report.</p>
          ) : (
            <Table
              cols={["ID", "Title", "Severity", "Status", "Assignee", "SLA"]}
              rows={[...reports]
                .filter((r) => !r.deletedAt)
                .sort((a, b) => b.seq - a.seq)
                .slice(0, 8)
                .map((r) => [
                  refCell(r),
                  r.title,
                  <SevPill key="s" sev={r.severity} />,
                  <StPill key="st" status={r.status} />,
                  ctx.userByName(r.assigneeId || "u0").name,
                  slaDaysLeft(r, ctx.rulesFor(pid)).overdue ? (
                    <span key="o" style={{ color: "var(--red)" }}>
                      Overdue
                    </span>
                  ) : (
                    slaDaysLeft(r, ctx.rulesFor(pid)).left + " days"
                  ),
                ])}
              onRow={(row) => ctx.nav("report/" + row[0].props["data-id"])}
            />
          )}
        </Card>
      </Grid>
    </>
  );
}

export function Assets({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  if (!proj) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("view", pid)) return <Denied />;
  return <AssetsView key={param || ""} param={param} />;
}

function AssetTile({ a, parent, selected, onClick }) {
  const initials = (a.name || "?")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <button type="button" className={"asset-tile" + (selected ? " on" : "")} onClick={onClick}>
      <span className="asset-tile-badge" aria-hidden="true">
        {initials}
      </span>
      <span className="asset-tile-body">
        <b title={a.name}>{a.name}</b>
        <span className="m">
          {a.type}
          {parent ? ` · in ${parent.name}` : ""}
        </span>
        <span className="p">{a.criticality}</span>
      </span>
    </button>
  );
}

function AssetsView({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  const assets = ctx.assetsIn(pid);
  const [selId, setSelId] = useState(null);
  const [form, setForm] = useState(null);
  const [showEditor, setShowEditor] = useState(false);

  const sel = assets.find((a) => a.id === selId) || null;
  const blankForm = {
    id: null,
    name: "New folder",
    type: "Other",
    parentId: null,
    env: "Production",
    criticality: "Medium",
    url: "",
    ownerId: "",
    stack: "",
    scope: "",
    creds: "",
  };
  React.useEffect(() => {
    setForm(
      sel
        ? {
            id: sel.id,
            name: sel.name,
            type: sel.type,
            parentId: sel.parentId,
            env: sel.env,
            criticality: sel.criticality,
            url: sel.url,
            ownerId: sel.ownerId || "",
            stack: sel.stack || "",
            scope: sel.scope || "",
            creds: sel.creds || "",
          }
        : null,
    );
  }, [selId]);

  const top = assets.filter((a) => !a.parentId);
  const childrenOf = (id) => assets.filter((a) => a.parentId === id);
  const reportsFor = sel ? ctx.reports.filter((r) => r.assetId === sel.id) : [];
  const counts = sel
    ? SEVS.map((s) => reportsFor.filter((r) => r.severity === s && r.status !== "Closed").length)
    : [];
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const canManage = ctx.can("manage_assets", pid);

  const openNew = () => {
    setSelId("new");
    setForm({ ...blankForm });
    setShowEditor(true);
  };
  const openAsset = (a) => {
    setSelId(a.id);
    setShowEditor(true);
  };

  return (
    <>
      <Head
        title={proj.name + " assets"}
        muted={`${assets.length} asset${assets.length === 1 ? "" : "s"}`}
        actions={
          <>
            <Btn kind="pri" disabled={!canManage} onClick={openNew}>
              <Icon name="plus" size={15} />
              New folder
            </Btn>
            <Btn onClick={() => ctx.nav("members/" + pid)}>Members</Btn>
            <Btn onClick={() => ctx.nav("rules/" + pid)}>Project rules</Btn>
          </>
        }
      />
      {assets.length === 0 ? (
        <Empty
          title="No assets yet"
          note="Use New folder to add the first one, then put an asset inside it - an API, a web app, a host - so findings have somewhere to live."
        />
      ) : (
        <div className="asset-grid">
          {top.map((t) => (
            <div key={t.id} className="asset-group">
              <div className="asset-group-head">
                <button type="button" className="asset-folder" onClick={() => openAsset(t)}>
                  <span className="asset-folder-icon" aria-hidden="true">
                    ▸
                  </span>
                  <b>{t.name}</b>
                  <span className="m">
                    {childrenOf(t.id).length} asset{childrenOf(t.id).length === 1 ? "" : "s"}
                  </span>
                </button>
                <Btn onClick={() => openAsset(t)}>Edit</Btn>
              </div>
              {childrenOf(t.id).length > 0 && (
                <div className="asset-tiles">
                  {childrenOf(t.id).map((c) => (
                    <AssetTile
                      key={c.id}
                      a={c}
                      parent={t}
                      selected={selId === c.id}
                      onClick={() => openAsset(c)}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {sel && (
        <Card
          title={sel.name}
          sub={
            reportsFor.length
              ? `Open by severity: ${SEVS.map((s, i) => `${s} ${counts[i]}`).join(" · ")}`
              : "No findings yet"
          }
          className="wide"
        >
          {reportsFor.length === 0 ? (
            <p className="m">No reports for this asset yet.</p>
          ) : (
            <Table
              cols={["ID", "Title", "Severity", "Status", "Assignee"]}
              rows={reportsFor.map((r) => [
                refCell(r),
                r.title,
                <SevPill key="s" sev={r.severity} />,
                <StPill key="st" status={r.status} />,
                ctx.userByName(r.assigneeId || "u0").name,
              ])}
              onRow={(row) => ctx.nav("report/" + row[0].props["data-id"])}
            />
          )}
        </Card>
      )}
      {showEditor && form && (
        <Modal
          title={selId === "new" ? "New asset folder" : "Asset: " + form.name}
          onClose={() => {
            setShowEditor(false);
            if (selId === "new") setSelId(null);
          }}
        >
          <F label="Name" value={form.name} onChange={set("name")} />
          <Sel
            label="Type"
            value={form.type}
            onChange={set("type")}
            options={["API", "Web app", "Mobile", "Network", "Cloud", "Other"]}
          />
          <F label="URL or IP" value={form.url || ""} onChange={set("url")} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Sel
              label="Environment"
              value={form.env}
              onChange={set("env")}
              options={["Production", "Staging"]}
            />
            <Sel
              label="Criticality"
              value={form.criticality}
              onChange={set("criticality")}
              options={["Critical", "High", "Medium", "Low"]}
            />
          </div>
          <Sel
            label="Owner"
            value={form.ownerId || ""}
            onChange={set("ownerId")}
            options={[
              "",
              ...ctx.projectMembers(pid).map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
            ]}
          />
          <F label="Tech stack" value={form.stack || ""} onChange={set("stack")} />
          <TA label="Scope notes" value={form.scope || ""} onChange={set("scope")} />
          <TA
            label="Credentials notes (encrypted at rest with AES-256-GCM)"
            value={form.creds || ""}
            onChange={set("creds")}
          />
          <div className="row" style={{ marginTop: 12 }}>
            <Btn
              kind="pri"
              disabled={!canManage}
              onClick={async () => {
                await ctx.saveAsset(pid, form);
                setShowEditor(false);
                setSelId(null);
              }}
            >
              Save asset
            </Btn>
            <Btn onClick={() => setShowEditor(false)}>Cancel</Btn>
            {sel && (
              <Btn
                className="danger"
                disabled={!canManage}
                onClick={() => {
                  if (confirm("Delete folder and its children?")) {
                    ctx.deleteAsset(pid, sel.id);
                    setShowEditor(false);
                    setSelId(null);
                  }
                }}
              >
                Delete
              </Btn>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

export function Reports({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  if (!proj) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("view", pid)) return <Denied />;
  return <ReportsView key={param || ""} param={param} />;
}

function ReportsView({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  const [sev, setSev] = useState("All severities");
  const [status, setStatus] = useState("All statuses");
  const [asset, setAsset] = useState("All assets");
  const [who, setWho] = useState("");
  const [selected, setSelected] = useState([]);
  const [bulkAssign, setBulkAssign] = useState("");
  const [bulkSev, setBulkSev] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [importing, setImporting] = useState(false);
  const onImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !pid) return;
    setImporting(true);
    try {
      const text = await file.text();
      const findings = parseImportFile(file.name, text);
      let done = 0;
      for (const f of findings) {
        await api.post(`/api/projects/${pid}/reports`, {
          title: f.title,
          severity: f.severity,
          impact: f.description || f.title,
          description: f.description || "",
          cve: f.cve || "",
          cwe: f.cwe || "",
          type: f.type || "",
          endpoint: f.assetName || "",
          draft: true,
        });
        done++;
      }
      ctx.say(`Imported ${done} finding${done === 1 ? "" : "s"} as drafts`);
    } catch (err) {
      ctx.say("Import failed: " + err.message, true);
    } finally {
      setImporting(false);
    }
  };

  React.useEffect(() => {
    const dv = ctx.user?.prefs?.defaultView;
    const key = "mitigo-view-" + pid;
    try {
      if (dv && dv !== "table" && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, dv);
        if (dv === "board") ctx.nav("kanban/" + pid);
        else if (dv === "graph") ctx.nav("graph/" + pid);
        else if (dv === "timeline") ctx.nav("timeline/" + pid);
      }
    } catch {}
  }, [pid]);
  // Filter + sort once per (data, filter) change instead of on every keystroke
  // in the surrounding form - this list can be hundreds of findings.
  const rs = useMemo(() => {
    const wantAsset = asset !== "All assets" ? asset : "";
    const out = [];
    for (const r of ctx.reportsIn(pid)) {
      if (showTrash ? !r.deletedAt : !!r.deletedAt) continue;
      if (who === "mine-assigned" && r.assigneeId !== ctx.user?.id) continue;
      if (who === "mine-reported" && r.reporterId !== ctx.user?.id) continue;
      if (who && who !== "mine-assigned" && who !== "mine-reported" && r.assigneeId !== who)
        continue;
      if (sev !== "All severities" && r.severity !== sev) continue;
      if (status !== "All statuses" && r.status !== status) continue;
      if (wantAsset && ctx.assetName(r.assetId) !== wantAsset) continue;
      out.push(r);
    }
    out.sort((a, b) => b.seq - a.seq);
    return out;
  }, [ctx.reports, pid, showTrash, who, sev, status, asset, ctx.user?.id]);
  const toggleSel = (id) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const applyBulk = async () => {
    if (!selected.length || bulkBusy) return;
    if (!bulkAssign && !bulkSev) return ctx.say("Pick an assignee and/or severity first", true);
    setBulkBusy(true);
    let ok = 0,
      bad = 0;
    for (const id of selected) {
      try {
        if (bulkAssign) await api.post(`/api/reports/${id}/assign`, { userId: bulkAssign });
        if (bulkSev) await api.post(`/api/reports/${id}/severity`, { severity: bulkSev });
        ok++;
      } catch {
        bad++;
      }
    }
    setBulkBusy(false);
    setSelected([]);
    ctx.say(`Bulk update: ${ok} ok${bad ? `, ${bad} failed (permissions?)` : ""}`, bad > 0);
    if (ctx.refetch) ctx.refetch();
  };
  const canDelete = ctx.can("delete_report", pid);
  const rowAct = (r) =>
    showTrash ? (
      <Btn
        key="act"
        kind="pri"
        onClick={(e) => {
          e.stopPropagation();
          ctx.restoreReport(r);
        }}
      >
        Restore
      </Btn>
    ) : canDelete ? (
      <Btn
        key="act"
        className="danger"
        title="Move to trash"
        onClick={(e) => {
          e.stopPropagation();
          if (
            confirm(
              `Move ${r.refId} to trash? It can be restored from the Trash view; its files, comments and history stay attached.`,
            )
          )
            ctx.deleteReport(r);
        }}
      >
        <Icon name="trash" size={15} />
        Delete
      </Btn>
    ) : null;
  const row = (r) => [
    <input
      key="cb"
      type="checkbox"
      checked={selected.includes(r.id)}
      onClick={(e) => e.stopPropagation()}
      onChange={() => toggleSel(r.id)}
      aria-label="Select report"
    />,
    refCell(r),
    r.title,
    <SevPill key="s" sev={r.severity} />,
    <StPill key="st" status={r.status} />,
    ctx.userByName(r.assigneeId || "u0").name,
    slaDaysLeft(r, ctx.rulesFor(pid)).overdue && !["Closed", "Risk Accepted"].includes(r.status) ? (
      <span key="o" style={{ color: "var(--red)" }}>
        Overdue
      </span>
    ) : (
      slaDaysLeft(r, ctx.rulesFor(pid)).left + " days"
    ),
    rowAct(r),
  ];
  return (
    <>
      <Head
        title="Reports"
        actions={
          <>
            <Btn kind="pri" onClick={() => ctx.nav("editor/" + pid)}>
              New report
            </Btn>
            <label className="btnlink" style={{ cursor: "pointer" }}>
              {importing ? "Importing…" : "Import findings"}
              <input
                type="file"
                accept=".sarif,.json,.csv"
                hidden
                disabled={importing}
                onChange={onImportFile}
              />
            </label>
            <Btn onClick={() => ctx.nav("kanban/" + pid)}>Kanban view</Btn>
            <Btn onClick={() => ctx.nav("graph/" + pid)}>Graph view</Btn>
            <Btn onClick={() => ctx.nav("timeline/" + pid)}>Timeline view</Btn>
            <Btn onClick={() => ctx.nav("export/" + pid)}>Project report</Btn>
            <Btn onClick={() => ctx.nav("audit/" + pid)}>Audit log</Btn>
            <Btn kind={showTrash ? "pri" : ""} onClick={() => setShowTrash((v) => !v)}>
              {showTrash
                ? "Back to reports"
                : `Trash (${ctx.reportsIn(pid).filter((r) => r.deletedAt).length})`}
            </Btn>
          </>
        }
      />
      <Grid>
        <Card className="wide">
          <div className="row" style={{ marginBottom: 10 }}>
            <Sel
              label="Severity"
              value={sev}
              onChange={setSev}
              options={["All severities", ...SEVS]}
            />
            <Sel
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                "All statuses",
                ...FLOW,
                "Reopened",
                "Risk Accepted",
                "Duplicate",
                "False Positive",
              ]}
            />
            <Sel
              label="Asset"
              value={asset}
              onChange={setAsset}
              options={["All assets", ...ctx.assetsIn(pid).map((a) => a.name)]}
            />
            <Sel
              label="Assignee"
              value={who}
              onChange={setWho}
              options={[
                "|All assignees",
                "mine-assigned|Assigned to me",
                "mine-reported|Reported by me",
                ...ctx
                  .projectMembers(pid)
                  .map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
              ]}
            />
          </div>
          {selected.length > 0 && (
            <div className="row" style={{ marginBottom: 10 }}>
              <b>{selected.length} selected</b>
              <Sel
                label="Assign to"
                value={bulkAssign}
                onChange={setBulkAssign}
                options={[
                  "|No change",
                  ...ctx
                    .projectMembers(pid)
                    .map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
                ]}
              />
              <Sel
                label="Severity"
                value={bulkSev}
                onChange={setBulkSev}
                options={["|No change", ...SEVS.map((s) => s + "|" + s)]}
              />
              <Btn kind="pri" disabled={bulkBusy} onClick={applyBulk}>
                {bulkBusy ? "Applying…" : "Apply to selected"}
              </Btn>
              <Btn onClick={() => setSelected([])}>Clear</Btn>
            </div>
          )}
          {rs.length === 0 ? (
            <p className="m">No findings match these filters.</p>
          ) : (
            <Table
              cols={["", "ID", "Title", "Severity", "Status", "Assignee", "SLA", "Actions"]}
              rows={rs.map(row)}
              onRow={(r) => ctx.nav("report/" + r[1].props["data-id"])}
            />
          )}
        </Card>
      </Grid>
    </>
  );
}

export function Kanban({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  if (!ctx.projectOf(pid)) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("view", pid)) return <Denied />;
  const columns = ["Reported", "Triaged", "In Progress", "Fixed", "Closure Requested", "Closed"];
  const rs = ctx.reportsIn(pid);
  return (
    <>
      <Head
        title="Board"
        actions={
          <>
            <Btn onClick={() => ctx.nav("reports/" + pid)}>Table view</Btn>
            <Btn onClick={() => ctx.nav("graph/" + pid)}>Graph view</Btn>
            <Btn onClick={() => ctx.nav("timeline/" + pid)}>Timeline view</Btn>
          </>
        }
      />
      <div className="kan">
        {columns.map((col) => {
          const items = rs.filter((r) => r.status === col);
          return (
            <div className="card kcol" key={col}>
              <h2>
                {col} <span className="sub">{items.length}</span>
              </h2>
              {items.map((r) => (
                <div className="kitem" key={r.id} onClick={() => ctx.nav("report/" + r.id)}>
                  <span className="m" style={{ fontSize: 12 }}>
                    {r.refId}
                  </span>
                  <span>{r.title}</span>
                  <span>
                    <SevPill sev={r.severity} />
                  </span>
                </div>
              ))}
              {items.length === 0 && (
                <p className="m" style={{ fontSize: 12.5 }}>
                  Nothing here.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function Editor({ param }) {
  const ctx = useApp();
  const editing = param && !ctx.projectOf(param) ? ctx.reportByRef(param) : null;
  const [pid, setPid] = useState(
    editing?.projectId || (ctx.projectOf(param) ? param : ctx.projects[0]?.id),
  );
  if (!ctx.projects.length)
    return (
      <Empty
        title="No project yet"
        note="Create a project before filing reports."
        cta="Create project"
        go="projects"
      />
    );
  const proj = ctx.projectOf(pid);
  if (!proj) return <NotFound />;
  if (editing && !ctx.can("edit_report", editing.projectId)) return <Denied />;
  return <EditorView key={param || ""} param={param} />;
}

function EditorView({ param }) {
  const ctx = useApp();
  const editing = param && !ctx.projectOf(param) ? ctx.reportByRef(param) : null;
  const [pid, setPid] = useState(
    editing?.projectId || (ctx.projectOf(param) ? param : ctx.projects[0]?.id),
  );
  const proj = ctx.projectOf(pid);
  const [f, setF] = useState(() =>
    editing
      ? {
          title: editing.title,
          assetId: editing.assetId,
          endpoint: editing.endpoint,
          type: editing.type,
          cwe: editing.cwe,
          owasp: editing.owasp,
          cve: editing.cve,
          refs: editing.refs,
          tags: editing.tags,
          cvssVersion: editing.cvssVersion || "3.1",
          cvssVector: editing.cvssVector || "",
          cvss: editing.cvss,
          severity: editing.severity,
          assigneeId: editing.assigneeId || "",
          discoveryDate: (editing.discoveryDate || "").slice(0, 10),
          dueDate: (editing.dueDate || "").slice(0, 10),
          description: editing.description,
          impact: editing.impact,
          steps: editing.steps,
          poc: editing.poc,
          remediation: editing.remediation,
          pendingFiles: [],
          template: "Blank",
          details: {
            affectedVersions: "",
            businessImpact: "",
            pocLinks: "",
            custom: {},
            ...(editing.details || {}),
          },
        }
      : {
          title: "",
          assetId: ctx.assetsIn(pid)[0]?.id || "",
          endpoint: "",
          type: "",
          cwe: "",
          owasp: "",
          cve: "",
          refs: "",
          tags: "",
          cvssVersion: "4.0",
          cvssVector: "",
          cvss: "",
          severity: ctx.user?.prefs?.defaultSeverity || "Medium",
          assigneeId: "",
          discoveryDate: new Date().toISOString().slice(0, 10),
          dueDate: "",
          description: "",
          impact: "",
          steps: "",
          poc: "",
          remediation: "",
          pendingFiles: [],
          template: "Blank",
          details: { affectedVersions: "", businessImpact: "", pocLinks: "", custom: {} },
        },
  );
  const [busy, setBusy] = useState(false);
  const [refTitle, setRefTitle] = useState("");
  const [refUrl, setRefUrl] = useState("");
  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));
  const setDetail = (k) => (v) => setF((old) => ({ ...old, details: { ...old.details, [k]: v } }));
  const setCustom = (k) => (v) =>
    setF((old) => ({
      ...old,
      details: { ...old.details, custom: { ...(old.details?.custom || {}), [k]: v } },
    }));
  const projRules = ctx.rulesFor(pid);
  const allTemplates = {
    ...REPORT_TEMPLATES,
    ...Object.fromEntries((projRules.templates || []).map((t) => [t.name, t.fields || {}])),
  };
  const applyTemplate = (t) => setF((old) => ({ ...old, template: t, ...(allTemplates[t] || {}) }));

  const applyCve = (vuln, kev) => {
    const filled = [];
    const next = { ...f, details: { ...f.details } };
    if (vuln.cwe && !next.cwe) {
      next.cwe = vuln.cwe;
      filled.push("CWE");
    }
    if (vuln.cvss && next.cvssVector !== vuln.cvss.vector) {
      next.cvssVersion = vuln.cvss.version;
      next.cvssVector = vuln.cvss.vector;
      next.cvss = vuln.cvss.score.toFixed(1);
      if (projRules.severityFromCvss) next.severity = vuln.cvss.severity;
      filled.push(`CVSS ${vuln.cvss.score} (${vuln.cvss.severity})`);
    }
    if (!next.description.trim() && (vuln.summary || vuln.details)) {
      next.description = `## Summary\n${vuln.summary}\n\n${vuln.details}`;
      filled.push("summary");
    }
    if (vuln.affected?.length && !next.details.affectedVersions?.trim()) {
      next.details.affectedVersions = vuln.affected.join("\n");
      filled.push("affected versions");
    }
    const newRefs = (vuln.references || [])
      .slice(0, 5)
      .map((r) => r.url)
      .filter((u) => u && !next.refs.includes(u));
    if (newRefs.length) {
      next.refs = [next.refs.trim(), ...newRefs].filter(Boolean).join("\n");
      filled.push("references");
    }
    setF(next);
    ctx.say(
      filled.length
        ? `Filled from ${vuln.id}: ${filled.join(", ")}${kev ? " - ⚠ known exploited (CISA KEV)" : ""}`
        : `${vuln.id} looked up - nothing left empty to fill`,
      !!kev,
    );
  };
  const addRefLink = () => {
    const url = refUrl.trim();
    if (!/^https?:\/\//i.test(url)) return ctx.say("Reference must be an http(s) link", true);
    const line = refTitle.trim() ? `- [${refTitle.trim()}](${url})` : `- ${url}`;
    setF((o) => ({ ...o, refs: [o.refs.trim(), line].filter(Boolean).join("\n") }));
    setRefTitle("");
    setRefUrl("");
  };
  const cvssAuto = () => {
    const base = { Critical: "9.8", High: "8.0", Medium: "6.0", Low: "3.5", Info: "0.0" }[
      f.severity
    ];
    setF((o) => ({
      ...o,
      cvss: base,
      cvssVector:
        o.cvssVersion === "4.0"
          ? `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:${o.severity === "Critical" ? "H" : "L"}/VI:${o.severity === "Critical" ? "H" : "L"}/VA:N/SC:N/SI:N/SA:N`
          : `AV:N/AC:L/PR:N/UI:N/S:U/C:${o.severity === "Critical" ? "H" : "L"}/I:${o.severity === "Critical" ? "H" : "L"}/A:N`,
    }));
    ctx.say("CVSS set from severity - adjust the vector if needed");
  };
  const onFiles = async (e) => {
    const list = [];
    const maxFiles =
      Number(projRules.maxFilesPerReport) > 0
        ? Number(projRules.maxFilesPerReport)
        : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
    const maxMb = Math.min(
      25,
      Number(projRules.maxFileSizeMb) > 0
        ? Number(projRules.maxFileSizeMb)
        : PROJECT_FILE_DEFAULTS.maxFileSizeMb,
    );
    for (const file of [...e.target.files].slice(0, maxFiles)) {
      if (file.size > maxMb * 1024 * 1024) {
        ctx.say(file.name + " is over " + maxMb + " MB", true);
        continue;
      }
      // Keep the File so large attachments can be PUT straight to storage;
      // small ones are still base64'd at upload time in api.js.
      list.push({
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        file,
      });
    }
    setF((o) => ({ ...o, pendingFiles: [...o.pendingFiles, ...list] }));
  };
  const submit = async (draft) => {
    setBusy(true);
    if (editing) await ctx.updateReport(editing, f);
    else await ctx.createReport(pid, f, draft);
    setBusy(false);
  };
  return (
    <>
      <Head
        title={editing ? "Edit " + editing.refId : "New vulnerability report"}
        actions={
          <>
            {projRules.allowDrafts !== false && (
              <Btn disabled={busy} onClick={() => submit(true)}>
                {busy ? "Saving…" : "Save draft"}
              </Btn>
            )}
            <Btn kind="pri" disabled={busy} onClick={() => submit(false)}>
              {busy ? "Submitting…" : "Submit report"}
            </Btn>
          </>
        }
      />
      <Grid>
        <Card title="Details">
          {!editing && ctx.projects.length > 1 && (
            <Sel
              label="Project"
              value={pid}
              onChange={setPid}
              options={ctx.projects.map((p) => p.id + "|" + p.name)}
            />
          )}
          <F label="Title" value={f.title} onChange={set("title")} />
          <Sel
            label="Asset"
            value={f.assetId}
            onChange={set("assetId")}
            options={["", ...ctx.assetsIn(pid).map((a) => a.id + "|" + a.name)]}
          />
          <F label="Affected endpoint or component" value={f.endpoint} onChange={set("endpoint")} />
          <F label="Vulnerability type" value={f.type} onChange={set("type")} />
          <F label="CWE" value={f.cwe} onChange={set("cwe")} />
          <F label="OWASP category" value={f.owasp} onChange={set("owasp")} />
          <F label="Tags" value={f.tags} onChange={set("tags")} />
        </Card>
        <Card title="CVE and references">
          <CveLookup value={f.cve} onChange={set("cve")} onFill={applyCve} />
          <TA
            label="References (one link per line; Markdown links welcome)"
            value={f.refs}
            onChange={set("refs")}
          />
          <div className="row">
            <F
              label="Link title (optional)"
              value={refTitle}
              onChange={setRefTitle}
              placeholder="NVD advisory"
            />
            <F label="Link URL" value={refUrl} onChange={setRefUrl} placeholder="https://…" />
            <Btn onClick={addRefLink}>Add reference link</Btn>
          </div>
          {f.cve && (
            <p className="m" style={{ fontSize: 12.5 }}>
              Quick links:{" "}
              <a
                href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(f.cve)}`}
                target="_blank"
                rel="noreferrer"
              >
                NVD ↗
              </a>{" "}
              ·{" "}
              <a
                href={`https://osv.dev/vulnerability/${encodeURIComponent(f.cve)}`}
                target="_blank"
                rel="noreferrer"
              >
                OSV ↗
              </a>{" "}
              ·{" "}
              <a
                href={`https://cveawg.mitre.org/api/cve/${encodeURIComponent(f.cve)}`}
                target="_blank"
                rel="noreferrer"
              >
                CVE.org ↗
              </a>
            </p>
          )}
        </Card>
        <Card title="Scoring and ownership">
          <Sel
            label="CVSS version"
            value={f.cvssVersion}
            onChange={set("cvssVersion")}
            options={["4.0", "3.1"]}
          />
          <F label="CVSS vector" value={f.cvssVector} onChange={set("cvssVector")} />
          <CvssCalculator
            version={f.cvssVersion}
            vector={f.cvssVector}
            onChange={({ vector, score, severity }) =>
              setF((o) => ({
                ...o,
                cvssVector: vector,
                ...(score === undefined ? { cvss: "" } : { cvss: score.toFixed(1), severity }),
              }))
            }
          />
          <div className="row" style={{ margin: "0 0 12px" }}>
            <Btn onClick={cvssAuto}>Set CVSS from severity</Btn>
            {f.cve && (
              <a
                href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(f.cve)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Btn>Open on NVD ↗</Btn>
              </a>
            )}
          </div>
          <F label="CVSS score" value={f.cvss} onChange={set("cvss")} />
          <Sel label="Severity" value={f.severity} onChange={set("severity")} options={SEVS} />
          <Sel
            label="Assignee"
            value={f.assigneeId}
            onChange={set("assigneeId")}
            options={[
              "",
              ...ctx.projectMembers(pid).map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
            ]}
          />
          <F
            label="Discovery date"
            type="date"
            value={f.discoveryDate}
            onChange={set("discoveryDate")}
          />
          <F label="Due date" type="date" value={f.dueDate} onChange={set("dueDate")} />
          <Sel
            label="Template"
            value={f.template}
            onChange={applyTemplate}
            options={Object.keys(allTemplates)}
          />
          {projRules.severityFromCvss && (
            <p className="m" style={{ fontSize: 12 }}>
              Project setting on: severity is derived from the CVSS score when this report is
              submitted.
            </p>
          )}
        </Card>
        <Card title="Migi: write the report for me" className="wide">
          <AiDraftCard
            template={f.template}
            finding={f}
            onApply={(draft) => setF((old) => ({ ...old, ...draft }))}
          />
        </Card>
        <Card title="Migi: draft a section" className="wide">
          <AiAssist finding={f} onApply={(patch) => setF((old) => ({ ...old, ...patch }))} />
        </Card>
        <Card title="Summary, impact and reproduction" className="wide">
          <MarkdownField
            label="Description (Markdown)"
            value={f.description}
            onChange={set("description")}
            placeholder="## Summary&#10;What the issue is, in plain terms…"
          />
          <MarkdownField
            label="Technical impact (Markdown)"
            value={f.impact}
            onChange={set("impact")}
            placeholder="What an attacker gains…"
          />
          <MarkdownField
            label="Business impact (Markdown)"
            value={f.details?.businessImpact || ""}
            onChange={setDetail("businessImpact")}
            placeholder="Regulatory, financial or operational consequences…"
          />
          <MarkdownField
            label="Steps to reproduce (Markdown lists work well)"
            value={f.steps}
            onChange={set("steps")}
            rows={5}
            placeholder={"1. Open …\n2. Send …"}
          />
          <TA
            label="Proof of concept (HTTP request and response)"
            value={f.poc}
            onChange={set("poc")}
          />
          <TA
            label="Proof-of-concept file links (optional - Google Drive or OneDrive)"
            value={f.details?.pocLinks || ""}
            onChange={setDetail("pocLinks")}
            placeholder={"https://drive.google.com/drive/folders/...\nhttps://1drv.ms/..."}
          />
          <p className="m" style={{ fontSize: 12, marginTop: -6 }}>
            {POC_LINK_HELP}
          </p>
          <MarkdownField
            label="Remediation (Markdown)"
            value={f.remediation}
            onChange={set("remediation")}
            placeholder="Fix guidance, code snippets…"
          />
          <label className="cb">
            Or attach files (screenshots, video, a small poc.zip - max{" "}
            {Math.min(
              25,
              Number(projRules.maxFileSizeMb) > 0
                ? Number(projRules.maxFileSizeMb)
                : PROJECT_FILE_DEFAULTS.maxFileSizeMb,
            )}{" "}
            MB each). A large file is better shared as a Google Drive or OneDrive link above.
            <input type="file" multiple onChange={onFiles} />
          </label>
          <p className="m" style={{ fontSize: 12, marginTop: -2 }}>
            {/* If the deployment is out of attachment space, the upload is refused with a
                clear message and this line points at the free way to share the same evidence:
                a link in the field above. Links never count against storage. */}
            Out of storage? Uploads are refused, but you can always add a link above: Google Drive
            or OneDrive cost nothing and keep the evidence in your own drive.
          </p>
          {!!f.pendingFiles.length && (
            <p className="m" style={{ fontSize: 12.5 }}>
              Ready to upload: {f.pendingFiles.map((x) => x.name).join(", ")}
            </p>
          )}
          {!!editing?.files?.length && (
            <p className="m" style={{ fontSize: 12.5 }}>
              Stored:{" "}
              {editing.files
                .map((x) => <FileLink key={x.id} file={x} />)
                .reduce((a, b, i) => [a, " · ", b])}
            </p>
          )}
        </Card>
        <Card title="Affected versions and project fields" className="wide">
          <TA
            label="Affected versions / components (one per line is fine)"
            value={f.details?.affectedVersions || ""}
            onChange={setDetail("affectedVersions")}
            placeholder={"api 2.3.x (<= 2.3.4)\nweb app < 5.1.0"}
          />
          {(projRules.customFields || []).length === 0 ? (
            <p className="m" style={{ fontSize: 12.5 }}>
              No project-defined fields yet - a Project Manager can add them under Project settings
              → Advanced workflow.
            </p>
          ) : (
            (projRules.customFields || []).map((cf) => {
              const val = f.details?.custom?.[cf.key] || "";
              const label = cf.label + (cf.required ? " *" : "");
              if (cf.type === "textarea")
                return <TA key={cf.key} label={label} value={val} onChange={setCustom(cf.key)} />;
              if (cf.type === "number")
                return (
                  <F
                    key={cf.key}
                    label={label}
                    type="number"
                    value={val}
                    onChange={setCustom(cf.key)}
                  />
                );
              if (cf.type === "select")
                return (
                  <Sel
                    key={cf.key}
                    label={label}
                    value={val}
                    onChange={setCustom(cf.key)}
                    options={[
                      "",
                      ...String(cf.options || "")
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    ]}
                  />
                );
              return <F key={cf.key} label={label} value={val} onChange={setCustom(cf.key)} />;
            })
          )}
          <p className="m" style={{ fontSize: 12 }}>
            Fields marked * are required by this project when the report is submitted (enforced by
            the server).
          </p>
        </Card>
      </Grid>
    </>
  );
}

export function Report({ param }) {
  const ctx = useApp();
  const r = ctx.reportByRef(param);
  if (!r) return <NotFound />;
  const pid = r.projectId;
  if (!ctx.can("view", pid)) return <Denied />;
  return <ReportView key={param || ""} param={param} />;
}

function ReportView({ param }) {
  const ctx = useApp();
  const r = ctx.reportByRef(param);
  const pid = r.projectId;
  const rules = ctx.rulesFor(pid);
  const [msg, setMsg] = useState("");
  const [fixNotes, setFixNotes] = useState(r.fix?.notes || "");
  const [commit, setCommit] = useState(r.fix?.commit || "");
  const [reval, setReval] = useState({ reason: "Fix is deployed", note: "", build: "" });
  const [closureReason, setClosureReason] = useState("");
  const [showReject, setShowReject] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [editingC, setEditingC] = useState(null);
  const [editText, setEditText] = useState("");
  const [noteMode, setNoteMode] = useState(false);
  const [actionTitle, setActionTitle] = useState("");
  const [versions, setVersions] = useState([]);
  React.useEffect(() => {
    ctx
      .reportVersions(pid, r.refId)
      .then((v) => setVersions(v.versions || []))
      .catch(() => {});
  }, [r.id]);
  const dupes = duplicateSuggestions(
    (ctx.reports || []).filter((x) => !x.deletedAt),
    r,
  );
  const cById = Object.fromEntries((r.comments || []).map((c) => [c.id, c]));
  const cRoots = (r.comments || []).filter((c) => !c.parentId || !cById[c.parentId]);
  const renderC = (c, depth = 0) => (
    <div
      key={c.id}
      style={
        depth ? { marginLeft: 22, borderLeft: "2px solid var(--line)", paddingLeft: 8 } : undefined
      }
    >
      <div className={"msg" + (c.who === ctx.user.id ? " me" : "")}>
        <div className="who">
          {c.kind === "note" && (
            <span className="p on" style={{ marginRight: 6 }}>
              Internal note
            </span>
          )}
          {c.kind === "action" && (
            <span style={{ marginRight: 6 }}>{c.actions?.done ? "☑" : "☐"}</span>
          )}
          {ctx.userByName(c.who).name} ·{" "}
          {new Date(c.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
          {c.editedAt ? " · edited" : ""}
          {c.kind === "action" && c.actions?.owner
            ? ` · owner ${ctx.userByName(c.actions.owner).name}`
            : ""}
        </div>
        {editingC === c.id ? (
          <>
            <TA label="Edit comment" value={editText} onChange={setEditText} />
            <div className="row">
              <Btn
                kind="pri"
                onClick={() => {
                  ctx.editComment(r, c.id, editText);
                  setEditingC(null);
                }}
              >
                Save
              </Btn>
              <Btn onClick={() => setEditingC(null)}>Cancel</Btn>
            </div>
          </>
        ) : (
          <Markdown text={c.text} />
        )}
        <div className="row" style={{ marginTop: 4 }}>
          {reactionSummary(c.reactions || [], ctx.user.id).map((x) => (
            <button
              key={x.emoji}
              type="button"
              className={"p" + (x.byMe ? " on" : "")}
              onClick={() => ctx.reactToComment(r, c.id, x.emoji)}
            >
              {x.emoji} {x.count}
            </button>
          ))}
          {REACTION_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className="p"
              title={`React with ${e}`}
              onClick={() => ctx.reactToComment(r, c.id, e)}
            >
              + {e}
            </button>
          ))}
          {c.kind !== "action" && (
            <button
              type="button"
              className="p"
              onClick={() => {
                setReplyTo(c.id);
                setMsg("@" + ctx.userByName(c.who).name + " ");
              }}
            >
              Reply
            </button>
          )}
          {(c.who === ctx.user.id || ctx.can("manage_assets", pid)) && (
            <>
              <button
                type="button"
                className="p"
                onClick={() => {
                  setEditingC(c.id);
                  setEditText(c.text);
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="p"
                onClick={() => {
                  if (confirm("Delete this comment?")) ctx.deleteComment(r, c.id);
                }}
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>
      {(r.comments || []).filter((k) => k.parentId === c.id).map((k) => renderC(k, depth + 1))}
    </div>
  );

  const sla = slaDaysLeft(r, rules);
  const canEdit = ctx.can("edit_report", pid);
  const canFix = ctx.can("change_status", pid);
  const isRetester =
    ctx.can("retest", pid) ||
    ["Pentester", "Security Lead", "Project Manager", "Owner"].includes(ctx.memberOf(pid)?.role);
  const canApprove = ctx.can("approve_closure", pid);

  const onAttach = async (e) => {
    for (const file of [...e.target.files]) await ctx.uploadFile(r, file);
  };
  return (
    <>
      <Head
        title={r.refId + " " + r.title}
        actions={
          <>
            <Btn go={"editor/" + r.id} disabled={!canEdit}>
              Edit
            </Btn>
            <Btn
              kind={ctx.watchedIds.includes(r.id) ? "pri" : ""}
              onClick={() => ctx.watchReport(r, !ctx.watchedIds.includes(r.id))}
            >
              {ctx.watchedIds.includes(r.id) ? "Watching" : "Watch"}
            </Btn>
            {!r.deletedAt && (
              <Btn onClick={() => ctx.createShareLink("report", { report: r, days: 7 })}>
                Share link
              </Btn>
            )}
            <DownloadBar projectIds={[pid]} reportId={r.id} />
          </>
        }
      />
      <div className="step">
        {FLOW.map((s) => (
          <span key={s} className={`p ${r.status === s ? "on" : ""}`}>
            {s}
          </span>
        ))}
        {!FLOW.includes(r.status) && <span className="p on">{r.status}</span>}
      </div>
      {r.deletedAt && (
        <Card title="In trash">
          <p className="m">
            This report was deleted {new Date(r.deletedAt).toLocaleString("en-GB")} and is hidden
            from lists, counts and exports. Restore it to bring everything back.
          </p>
          <div className="row" style={{ marginTop: 8 }}>
            <Btn kind="pri" onClick={() => ctx.restoreReport(r)}>
              Restore from trash
            </Btn>
          </div>
        </Card>
      )}
      <Grid>
        <Card title="Finding">
          <p style={{ marginBottom: 8 }}>
            <SevPill sev={r.severity} />{" "}
            <span className="m">
              CVSS {r.cvss || "-"} ({r.cvssVersion}), {r.cwe || "-"}, {ctx.assetName(r.assetId)}
            </span>
          </p>
          {r.endpoint && (
            <p className="m" style={{ fontSize: 12.5 }}>
              Endpoint: {r.endpoint}
            </p>
          )}
          {r.type && (
            <p className="m" style={{ fontSize: 12.5 }}>
              Type: {r.type}
              {r.owasp ? " · " + r.owasp : ""}
              {r.cve ? " · " + r.cve : ""}
            </p>
          )}
          {r.description && (
            <div style={{ margin: "10px 0" }}>
              <Markdown text={r.description} />
            </div>
          )}
          {r.poc && <pre>{r.poc}</pre>}
          {pocLinkList(r.details?.pocLinks || r.pocLinks).length > 0 && (
            <div style={{ marginTop: 8 }}>
              <p className="m">PoC files (hosted by the reporter):</p>
              {pocLinkList(r.details?.pocLinks || r.pocLinks).map((u) => (
                <p key={u} style={{ marginTop: 4 }}>
                  <a href={u} target="_blank" rel="noreferrer noopener">
                    {u}
                  </a>
                </p>
              ))}
              <p className="m" style={{ fontSize: 12 }}>
                These files live in the reporter's Google Drive or OneDrive, not in Mitigo. Ask the
                reporter for access if a link does not open.
              </p>
            </div>
          )}
          {r.impact && (
            <>
              <p className="m">Impact</p>
              <Markdown text={r.impact} />
            </>
          )}
          {r.details?.businessImpact && (
            <>
              <p className="m">Business impact</p>
              <Markdown text={r.details.businessImpact} />
            </>
          )}
          {r.steps && (
            <>
              <p className="m">Steps to reproduce</p>
              <pre>{r.steps}</pre>
            </>
          )}
          {r.remediation && (
            <>
              <p className="m">Remediation</p>
              <Markdown text={r.remediation} />
            </>
          )}
          {r.details?.affectedVersions && (
            <>
              <p className="m">Affected versions</p>
              <pre>{r.details.affectedVersions}</pre>
            </>
          )}
          {(rules.customFields || []).filter((cf) =>
            String(r.details?.custom?.[cf.key] || "").trim(),
          ).length > 0 && (
            <>
              <p className="m">Project fields</p>
              <Table
                cols={["Field", "Value"]}
                rows={(rules.customFields || [])
                  .filter((cf) => String(r.details?.custom?.[cf.key] || "").trim())
                  .map((cf) => [cf.label || cf.key, r.details.custom[cf.key]])}
              />
            </>
          )}
          {r.refs && (
            <p className="m" style={{ marginTop: 8 }}>
              Refs: {r.refs}
            </p>
          )}
          {r.tags && (
            <p className="m" style={{ fontSize: 12 }}>
              Tags: {r.tags}
            </p>
          )}
          <p className="m" style={{ fontSize: 12.5, marginTop: 10 }}>
            Reported by {ctx.userByName(r.reporterId).name} · Assigned{" "}
            {ctx.userByName(r.assigneeId || "u0").name} · Discovered{" "}
            {r.discoveryDate ? new Date(r.discoveryDate).toLocaleDateString("en-GB") : "-"}
          </p>
          <p className="m" style={{ fontSize: 12.5 }}>
            SLA: {sla.sla} days -{" "}
            {sla.overdue ? (
              <span style={{ color: "var(--red)" }}>overdue</span>
            ) : (
              sla.left + " days left"
            )}
          </p>
          {!!r.files?.length && (
            <p className="m" style={{ fontSize: 12.5, marginTop: 6 }}>
              Files:{" "}
              {r.files
                .map((f) => <FileLink key={f.id} file={f} />)
                .reduce((a, b, i) => [a, " · ", b])}
            </p>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <Sel
              label="Severity"
              value={r.severity}
              onChange={(v) => ctx.setSeverity(r, v)}
              options={SEVS}
            />
            <Sel
              label="Assignee"
              value={r.assigneeId || ""}
              onChange={(v) => ctx.assign(r, v)}
              options={[
                "",
                ...ctx
                  .projectMembers(pid)
                  .map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
              ]}
            />
          </div>
          {ctx.can("delete_report", pid) && !r.deletedAt && (
            <div className="row" style={{ marginTop: 10 }}>
              <Btn
                className="danger"
                onClick={() => {
                  if (
                    confirm(
                      `Move ${r.refId} to trash? It can be restored; its files, comments and history stay attached.`,
                    )
                  )
                    ctx.deleteReport(r).then(() => ctx.nav("reports/" + pid));
                }}
              >
                Delete report
              </Btn>
              <span className="m" style={{ fontSize: 12 }}>
                Owner role only - moved to trash (restorable), written to the audit log.
              </span>
            </div>
          )}
          {canEdit && (
            <div className="row" style={{ marginTop: 8 }}>
              <Btn onClick={() => ctx.updateReport(r, { commentsDisabled: !r.commentsDisabled })}>
                {r.commentsDisabled ? "Enable comments" : "Disable comments"}
              </Btn>
              <span className="m" style={{ fontSize: 12 }}>
                {r.commentsDisabled
                  ? "Comments are disabled on this report."
                  : "Anyone with comment permission can discuss below."}
              </span>
            </div>
          )}
        </Card>

        <Card title="Developer chat">
          <div style={{ maxHeight: 260, overflowY: "auto", marginBottom: 10 }}>
            {cRoots.length === 0 && (
              <p className="m">No messages yet. Mention someone with @name.</p>
            )}
            {cRoots.map((c) => renderC(c, 0))}
          </div>
          {r.commentsDisabled ? (
            <p className="m">Comments are disabled on this report by the reporter or a manager.</p>
          ) : (
            <>
              {replyTo && (
                <p className="m" style={{ fontSize: 12 }}>
                  Replying to {ctx.userByName(cById[replyTo]?.who || "").name}{" "}
                  <button type="button" className="p" onClick={() => setReplyTo(null)}>
                    Cancel reply
                  </button>
                </p>
              )}
              <div className="row" style={{ marginBottom: 6 }}>
                <button
                  type="button"
                  className={"p" + (!noteMode ? " on" : "")}
                  onClick={() => setNoteMode(false)}
                >
                  Message
                </button>
                <button
                  type="button"
                  className={"p" + (noteMode ? " on" : "")}
                  onClick={() => setNoteMode(true)}
                  title="Internal notes are visible to project members only, never on share links or client exports"
                >
                  Internal note
                </button>
              </div>
              <TA
                label={noteMode ? "Internal note" : "Message"}
                value={msg}
                onChange={setMsg}
                placeholder="@Ravi please check the PoC."
              />
              <div className="row">
                <Btn
                  kind="pri"
                  onClick={() => {
                    ctx
                      .addComment(r, msg, {
                        kind: noteMode ? "note" : "comment",
                        parentId: replyTo || "",
                      })
                      .then(() => {
                        setMsg("");
                        setReplyTo(null);
                      });
                  }}
                >
                  Send
                </Btn>
                <label className="cb" style={{ color: "var(--txt)" }}>
                  <input type="file" style={{ display: "none" }} onChange={onAttach} />
                  Attach
                </label>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <F
                  label="Action item (e.g. rotate the leaked key)"
                  value={actionTitle}
                  onChange={setActionTitle}
                />
                <Btn
                  onClick={() => {
                    if (actionTitle.trim()) {
                      ctx.addActionItem(r, actionTitle, "");
                      setActionTitle("");
                    }
                  }}
                >
                  Add action item
                </Btn>
              </div>
            </>
          )}
        </Card>

        <Card title="Fix and apply for closure">
          <F
            label="Commit or PR link"
            value={commit}
            onChange={setCommit}
            placeholder="https://github.com/acme/repo/pull/482"
          />
          <TA label="Fix notes" value={fixNotes} onChange={setFixNotes} />
          <div className="row">
            <Btn
              kind="pri"
              disabled={!canFix}
              onClick={() => ctx.markFixed(r, { commit, notes: fixNotes })}
            >
              Mark fixed
            </Btn>
            <Btn disabled={!canFix} onClick={() => ctx.applyClosure(r)}>
              Apply for closure
            </Btn>
          </div>
          {r.fix && (
            <p className="m" style={{ marginTop: 10, fontSize: 12.5 }}>
              Fix recorded {new Date(r.fix.at).toLocaleDateString("en-GB")} · {r.fix.commit}
            </p>
          )}
          {r.approvals && (
            <p className="m" style={{ marginTop: 6, fontSize: 12.5 }}>
              Closure approvals: {(r.approvals.by || []).length}/{r.approvals.needed || 1} needed
              {(r.approvals.by || []).length
                ? " · " + r.approvals.by.map((u) => ctx.userByName(u).name).join(", ")
                : ""}
              {rules.approvalQuorum > 1 ? ` (project quorum ${rules.approvalQuorum})` : ""}
            </p>
          )}
        </Card>

        <Card title="Ask for revalidation">
          <Sel
            label="Reason"
            value={reval.reason}
            onChange={(v) => setReval((o) => ({ ...o, reason: v }))}
            options={[
              "Fix is deployed",
              "Cannot reproduce",
              "Severity looks wrong",
              "Closed issue needs another check",
            ]}
          />
          <TA
            label="What should the pentester check?"
            value={reval.note}
            onChange={(v) => setReval((o) => ({ ...o, note: v }))}
          />
          <F
            label="Build or environment"
            value={reval.build}
            onChange={(v) => setReval((o) => ({ ...o, build: v }))}
            placeholder="release 3.1.4 / staging"
          />
          <Btn
            kind="pri"
            disabled={!ctx.can("comment", pid)}
            onClick={() => ctx.requestRevalidation(r, reval)}
          >
            Request revalidation
          </Btn>
          <p className="m" style={{ marginTop: 8, fontSize: 12 }}>
            Rules: revalidation by {rules.revalWho}, {rules.revalCooldownDays} day cooldown -
            enforced by the server.
          </p>
        </Card>

        <Card title="Retest and approval">
          <div className="row" style={{ marginBottom: 12 }}>
            <Btn
              kind="pri"
              disabled={!isRetester || !["Revalidation Requested", "Fixed"].includes(r.status)}
              onClick={() => ctx.revalResult(r, true, closureReason)}
            >
              Revalidation passed
            </Btn>
            <Btn
              disabled={!isRetester || !["Revalidation Requested"].includes(r.status)}
              onClick={() => ctx.revalResult(r, false, closureReason)}
            >
              Revalidation failed
            </Btn>
          </div>
          <TA label="Retest evidence or reason" value={closureReason} onChange={setClosureReason} />
          <div className="row">
            <Btn
              kind="pri"
              disabled={!canApprove || r.status !== "Closure Requested"}
              onClick={() => ctx.approveClosure(r)}
            >
              Approve closure
            </Btn>
            <Btn
              className="danger"
              disabled={!canApprove || r.status !== "Closure Requested"}
              onClick={() => setShowReject(true)}
            >
              Reject
            </Btn>
            <Btn
              disabled={!canApprove}
              onClick={() => ctx.sideAction(r, "Reopened", closureReason)}
            >
              Reopen
            </Btn>
            <Btn
              disabled={!canApprove}
              onClick={() => ctx.sideAction(r, "Risk Accepted", closureReason)}
            >
              Accept risk
            </Btn>
            <Btn disabled={!canApprove} onClick={() => ctx.sideAction(r, "Duplicate", "")}>
              Duplicate
            </Btn>
            <Btn
              disabled={!canApprove}
              onClick={() => ctx.sideAction(r, "False Positive", closureReason)}
            >
              False positive
            </Btn>
            {(rules.customStatuses || []).map((s) => (
              <Btn
                key={s}
                disabled={!canApprove}
                onClick={() => ctx.sideAction(r, s, closureReason)}
              >
                {s}
              </Btn>
            ))}
          </div>
          {showReject && (
            <>
              <TA
                label="Reason for rejecting closure"
                value={closureReason}
                onChange={setClosureReason}
              />
              <Btn
                className="danger"
                onClick={() => {
                  ctx.rejectClosure(r, closureReason);
                  setShowReject(false);
                  setClosureReason("");
                }}
              >
                Confirm rejection
              </Btn>
            </>
          )}
        </Card>

        <Card title="Lifecycle timeline (D3)" className="wide">
          <ReportLifecycle report={r} rulesFor={ctx.rulesFor} />
          <p className="m" style={{ fontSize: 12 }}>
            One bar, segmented by status over time; the diamond is the SLA due date (red while
            overdue).
          </p>
        </Card>

        {dupes.length > 0 && (
          <Card title="Possible duplicates">
            <p className="m" style={{ fontSize: 12.5 }}>
              Similar open findings (title and asset overlap). Open one to compare before closing as
              duplicate.
            </p>
            {dupes.map((d) => (
              <p key={d.id} style={{ marginTop: 6 }}>
                <Btn onClick={() => ctx.nav("report/" + d.id)}>{d.refId}</Btn>{" "}
                <SevPill sev={d.severity} /> {d.title}{" "}
                <span className="m">
                  · {d.status} · {Math.round(d.score * 100)}% similar
                </span>
              </p>
            ))}
          </Card>
        )}

        <Card title="Version history">
          <div className="row" style={{ marginBottom: 8 }}>
            <Btn onClick={() => ctx.snapshotVersion(r)}>Save snapshot now</Btn>
            <span className="m" style={{ fontSize: 12 }}>
              A snapshot is also saved automatically when a report is trashed.
            </span>
          </div>
          {versions.length === 0 ? (
            <p className="m">No snapshots yet.</p>
          ) : (
            versions.map((v, i) => (
              <p key={v.id || i} className="m" style={{ fontSize: 12.5 }}>
                {new Date(
                  v.created_at || v.at || v.snapshot?.createdAt || Date.now(),
                ).toLocaleString("en-GB")}{" "}
                · by {ctx.userByName(v.changed_by || v.by || "").name || "someone"} ·{" "}
                {v.data?.title || v.snapshot?.title || ""}
              </p>
            ))
          )}
        </Card>

        <Card title="Audit timeline" className="wide">
          <div className="timeline">
            {[...r.history].reverse().map((h, i) => (
              <div className="tl" key={i}>
                <b>{h.status}</b> - {ctx.userByName(h.who).name},{" "}
                {new Date(h.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </div>
            ))}
            {r.fix && (
              <div className="tl">
                <b>Fix</b> - {ctx.userByName(r.fix.by).name}: {r.fix.notes} ({r.fix.commit})
              </div>
            )}
            {r.reval && (
              <div className="tl">
                <b>Revalidation ({r.reval.reason})</b> - {ctx.userByName(r.reval.by).name}:{" "}
                {r.reval.note} [{r.reval.status}]
              </div>
            )}
          </div>
        </Card>
      </Grid>
    </>
  );
}

export function Denied() {
  const ctx = useApp();
  return (
    <Empty
      title="Access denied"
      note="Your role cannot open this page. Ask the Project Manager for access."
      cta="Go to dashboard"
      go="dashboard"
    />
  );
}
export function NotFound() {
  const ctx = useApp();
  return (
    <Empty
      title="Page not found"
      note="This page does not exist or was removed."
      cta="Go to dashboard"
      go="dashboard"
    />
  );
}
