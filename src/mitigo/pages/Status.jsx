import React, { useEffect, useState } from "react";
import { Card, Grid, Head, Btn } from "../comps.jsx";

export function Status() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const load = async () => {
    try {
      const r = await fetch("/api/public/health", { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const live = await r.json();
      try {
        const hr = await fetch("/api/public/health-history", {
          headers: { Accept: "application/json" },
        });
        if (hr.ok) {
          const hist = await hr.json();
          for (const [name, s] of Object.entries(hist.services || {})) {
            if (
              s.uptimePct != null &&
              (live.services?.[name]?.uptimePct == null || s.samples?.length > 30)
            ) {
              if (live.services?.[name])
                live.services[name] = { ...live.services[name], uptimePct: s.uptimePct };
            }
          }
          live.persisted = true;
        }
      } catch {
        /* in-memory history only */
      }
      setData(live);
      setErr("");
    } catch (e) {
      setErr("Could not reach the health endpoint: " + e.message);
    }
  };
  useEffect(() => {
    load();
    // Don't poll for a tab nobody is looking at - resume immediately when it
    // becomes visible again so the panel is never stale after a switch back.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 60000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const services = data?.services ? Object.entries(data.services) : [];
  const overall = data?.status || (err ? "unreachable" : "checking");
  return (
    <>
      <Head
        title="Service status"
        muted="live probe results from /api/public/health - refreshes every minute"
        actions={<Btn onClick={load}>Refresh now</Btn>}
      />
      {err && (
        <p role="alert" style={{ color: "var(--red)", marginBottom: 12 }}>
          {err}
        </p>
      )}
      <Grid>
        <Card title="Overall status" className="wide">
          <p style={{ fontSize: 18 }}>
            <b
              style={{
                color:
                  overall === "operational"
                    ? "var(--lime)"
                    : overall === "degraded"
                      ? "var(--amber)"
                      : "var(--red)",
              }}
            >
              {overall === "operational"
                ? "All systems operational"
                : overall === "degraded"
                  ? "Degraded - some checks failing"
                  : overall === "checking"
                    ? "Checking…"
                    : "Unreachable"}
            </b>
            {data?.at && (
              <span className="m" style={{ marginLeft: 10 }}>
                last probe {new Date(data.at).toLocaleString("en-GB")}
              </span>
            )}
          </p>
          {data?.misconfigured && (
            <p role="alert" style={{ color: "var(--amber)", fontSize: 13, marginTop: 10 }}>
              <b>Deployment is missing server settings:</b> {data.missing?.join(", ")}. Pages load
              but database-backed actions fail until these environment variables are set on the
              host, then redeployed.
            </p>
          )}
          {data?.note && !data?.misconfigured && (
            <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
              {data.note}
            </p>
          )}
        </Card>
        <Card title="Checks" className="wide">
          {!services.length && !err && <p className="m">Probing services…</p>}
          {services.map(([name, s]) => (
            <div
              key={name}
              style={{
                display: "flex",
                gap: 12,
                alignItems: "center",
                padding: "8px 0",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <span style={{ minWidth: 130, fontWeight: 600 }}>{name}</span>
              <span style={{ color: s.ok ? "var(--lime)" : "var(--red)", minWidth: 70 }}>
                {s.ok ? "Operational" : "Down"}
              </span>
              <span className="m" style={{ minWidth: 90 }}>
                {s.ms != null ? `${Math.round(s.ms)} ms` : "-"}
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
                    width: `${Math.max(0, Math.min(100, s.uptimePct ?? 0))}%`,
                    background:
                      (s.uptimePct ?? 0) >= 99
                        ? "var(--lime)"
                        : (s.uptimePct ?? 0) >= 90
                          ? "var(--amber)"
                          : "var(--red)",
                  }}
                />
              </span>
              <span className="m" style={{ minWidth: 110, textAlign: "right" }}>
                {s.uptimePct != null ? `${Number(s.uptimePct).toFixed(1)}% uptime` : "-"}
              </span>
            </div>
          ))}
          <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
            Uptime is measured from probes persisted in the database when available (otherwise
            in-process samples since this server started). Point your own monitor at{" "}
            <code>/api/public/health</code> for external history.
          </p>
        </Card>
      </Grid>
    </>
  );
}
