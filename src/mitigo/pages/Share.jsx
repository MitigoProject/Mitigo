import React, { useEffect, useState } from "react";
import { Card, Grid, Head, Table, SevPill, StPill, Btn } from "../comps.jsx";

export function Share({ param }) {
  const token = param || "";
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/public/share/" + encodeURIComponent(token || ""), {
      headers: { Accept: "application/json" },
    })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "HTTP " + r.status);
        if (alive) setData(body);
      })
      .catch((e) => {
        if (alive) setErr(e.message);
      });
    return () => {
      alive = false;
    };
  }, [token]);
  return (
    <>
      <Head
        title="Shared finding"
        muted="read-only summary via expiring share link"
        actions={
          <a className="btnlink" href="/login">
            Sign in to Mitigo
          </a>
        }
      />
      {err && (
        <p role="alert" style={{ color: "var(--red)", marginBottom: 12 }}>
          {err}
        </p>
      )}
      {!data && !err && <p className="m">Loading the shared summary…</p>}
      {data?.kind === "report" && (
        <Grid>
          <Card title={data.project?.name || "Project"} className="wide">
            <p style={{ marginBottom: 8 }}>
              <SevPill sev={data.report.severity} /> <StPill status={data.report.status} />{" "}
              <span className="m">{data.report.refId}</span>
            </p>
            <h3 style={{ marginBottom: 8 }}>{data.report.title}</h3>
            {data.report.endpoint && <p className="m">Endpoint: {data.report.endpoint}</p>}
            {data.report.description && (
              <pre style={{ whiteSpace: "pre-wrap", marginTop: 10 }}>{data.report.description}</pre>
            )}
            <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
              Shared {new Date(data.report.createdAt).toLocaleDateString("en-GB")} · read-only ·
              sign in for comments, files and history.
            </p>
          </Card>
        </Grid>
      )}
      {data?.kind === "project" && (
        <Grid>
          <Card title={data.project?.name || "Project"} className="wide">
            {data.project?.description && (
              <p className="m" style={{ marginBottom: 10 }}>
                {data.project.description}
              </p>
            )}
            {(data.reports || []).length === 0 ? (
              <p className="m">No findings are visible through this link.</p>
            ) : (
              <Table
                cols={["Ref", "Title", "Severity", "Status"]}
                rows={(data.reports || []).map((r) => [
                  r.refId || r.ref_id,
                  r.title,
                  <SevPill key="s" sev={r.severity} />,
                  <StPill key="st" status={r.status} />,
                ])}
              />
            )}
            <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
              Read-only project summary · sign in for full access.
            </p>
          </Card>
        </Grid>
      )}
      <p style={{ marginTop: 16 }}>
        <Btn go="landing">What is Mitigo?</Btn>
      </p>
    </>
  );
}
