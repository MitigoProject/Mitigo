import React, { useState } from "react";
import { useApp } from "./store.jsx";
import { Card, Btn } from "./comps.jsx";
import { BackupConnectionsCard } from "./advanced.jsx";

export const fmtBytes = (n) => {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
};

const CLOUD_PROVIDERS = [
  {
    id: "s3",
    name: "S3 bucket (AWS, Cloudflare R2, Backblaze B2, Tigris)",
    hint: "Create a bucket and an access key, then paste the endpoint, bucket name, region and keys.",
  },
  {
    id: "webdav",
    name: "WebDAV folder (Nextcloud, ownCloud, your VPS)",
    hint: "Point at a shared folder and use the WebDAV username and password.",
  },
  {
    id: "https",
    name: "Your own HTTPS endpoint",
    hint: "Any URL that accepts HTTP PUT. A small upload script on your VPS is enough.",
  },
];

// One folder per project: opens to show the attachments inside, with the
// bytes used against the project quota and a bar that fills as it grows.
function ProjectFolder({ p, entry, reports, canEdit, onEdit }) {
  const [open, setOpen] = useState(false);
  const used = Number(entry?.bytes || 0);
  const quotaMb = Number(entry?.quotaMb || 0);
  const quota = quotaMb * 1048576;
  const pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
  const withFiles = (reports || []).filter((r) => (r.files || []).length);
  const maxMb = Number(entry?.maxFileSizeMb || 25);
  return (
    <div className="st-folder">
      <button
        type="button"
        className="st-folder-head"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="st-icon" aria-hidden="true">
          {open ? "📂" : "📁"}
        </span>
        <span className="st-name">{p.name}</span>
        <span className="st-bytes">
          {fmtBytes(used)}
          {quotaMb > 0 ? ` / ${quotaMb} MB` : " / no quota set"}
        </span>
        <span className="st-bar" aria-hidden="true">
          <i className={pct >= 90 ? "hot" : ""} style={{ width: (quotaMb > 0 ? pct : 0) + "%" }} />
        </span>
        <span className="st-pct">{quotaMb > 0 ? pct + "%" : ""}</span>
      </button>
      {open && (
        <div className="st-tree">
          {withFiles.length === 0 && (
            <p className="m" style={{ fontSize: 12.5 }}>
              No attachments in this project yet.
            </p>
          )}
          {withFiles.map((r) => (
            <div key={r.id} className="st-rep">
              <span className="m">
                {r.ref} {r.title}
              </span>
              <span className="m">
                {fmtBytes((r.files || []).reduce((m, f) => m + Number(f.size || 0), 0))}
              </span>
              <ul>
                {(r.files || []).map((f) => (
                  <li key={f.id}>
                    <span>{f.name}</span> <span className="m">{fmtBytes(f.size)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
            Per-file limit {maxMb} MB
            {quotaMb > 0
              ? `, project quota ${quotaMb} MB`
              : ", no project quota set (per-file limit only)"}
            .
          </p>
        </div>
      )}
    </div>
  );
}

export function StorageCard() {
  const ctx = useApp();
  const storage = ctx.data?.storage || { byProject: {}, totalBytes: 0 };
  const [showCloud, setShowCloud] = useState(false);
  const [cloud, setCloud] = useState("s3");
  const projects = ctx.projects || [];
  const usedTotal = Number(storage.totalBytes || 0);
  const withQuota = projects.filter(
    (p) => Number(storage.byProject?.[p.id]?.quotaMb || 0) > 0,
  ).length;
  const caps = storage.caps || null;

  return (
    <Card title="Storage" className="wide">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 12 }}>
        Attachments are stored with the project and count towards its quota. Each project can set
        its own quota and per-file limit in Project settings, under Advanced - limits and
        integrations.
      </p>
      {caps && (
        <p className="m" style={{ fontSize: 12.5, marginBottom: 12 }}>
          Server limits: {caps.projectMb} MB per project, {caps.ownerMb} MB per owner,{" "}
          {caps.totalMb} MB in total for this deployment. They are set by the operator and cannot be
          raised from project settings. Files already stored are always kept and stay downloadable -
          a limit only refuses new uploads.
        </p>
      )}
      <div className="st-totals">
        <div className="st-tile">
          <b>{fmtBytes(usedTotal)}</b>
          <span>Used across your projects</span>
        </div>
        <div className="st-tile">
          <b>{projects.length}</b>
          <span>Projects</span>
        </div>
        <div className="st-tile">
          <b>
            {withQuota}/{projects.length}
          </b>
          <span>Projects with a quota</span>
        </div>
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {projects.map((p) => (
          <ProjectFolder
            key={p.id}
            p={p}
            entry={storage.byProject?.[p.id]}
            reports={ctx.reportsIn(p.id)}
            canEdit={ctx.can("edit_rules", p.id)}
            onEdit={() => ctx.nav("project-settings/" + p.id)}
          />
        ))}
      </div>
      <hr className="sep" />
      <h3 style={{ fontSize: 14, marginBottom: 8 }}>Connect your own cloud storage</h3>
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Keep a copy of every project outside Mitigo. Point a destination at an S3 bucket, a WebDAV
        folder or an HTTPS endpoint and Mitigo sends encrypted backups there - you own the bucket
        and the keys.
      </p>
      <div className="st-cloud">
        {CLOUD_PROVIDERS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={"st-cloud-opt" + (cloud === c.id ? " on" : "")}
            onClick={() => setCloud(c.id)}
          >
            <b>{c.name}</b>
            <span>{c.hint}</span>
          </button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <Btn onClick={() => setShowCloud((s) => !s)}>
          {showCloud ? "Hide storage setup" : "Set up cloud storage"}
        </Btn>
      </div>
      {showCloud && (
        <div style={{ marginTop: 10 }}>
          <BackupConnectionsCard />
        </div>
      )}
    </Card>
  );
}
