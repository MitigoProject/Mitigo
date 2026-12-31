import React, { useState } from "react";
import { useApp, SEVS } from "./store.jsx";
import { Card, Btn, F, Sel, SevPill } from "./comps.jsx";

export function CveResult({ vuln, kev, epss }) {
  const ctx = useApp();
  if (!vuln) return null;
  const copy = (t) =>
    navigator.clipboard?.writeText(t).then(
      () => ctx.say("Copied"),
      () => ctx.say("Copy failed", true),
    );
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14, marginTop: 10 }}>
      <p>
        <b>{vuln.id}</b>{" "}
        {vuln.cvss && (
          <span className="p" style={{ marginLeft: 6 }}>
            CVSS {vuln.cvss.score} · {vuln.cvss.severity}
          </span>
        )}
        {vuln.cwe && (
          <span className="p" style={{ marginLeft: 6 }}>
            {vuln.cwe}
          </span>
        )}
        <span className="m" style={{ fontSize: 12, marginLeft: 6 }}>
          via {vuln.source}
          {vuln.published ? ` · ${new Date(vuln.published).toLocaleDateString("en-GB")}` : ""}
        </span>
      </p>
      {vuln.summary && <p style={{ marginTop: 8 }}>{vuln.summary}</p>}
      {!!vuln.affected?.length && (
        <p className="m" style={{ fontSize: 12.5, marginTop: 6 }}>
          Affected: {vuln.affected.join("; ")}
        </p>
      )}
      {kev && (
        <p style={{ marginTop: 8, color: "var(--red)" }}>
          ⚠ Known exploited (CISA KEV): {kev.vendorProject} {kev.product} - added {kev.dateAdded},
          federal due {kev.dueDate}
          {kev.ransomware === "Known" ? ", ransomware campaign use known" : ""}.{" "}
          {kev.requiredAction}
        </p>
      )}
      {epss && (
        <p className="m" style={{ fontSize: 12.5, marginTop: 6 }}>
          EPSS: {(epss.score * 100).toFixed(1)}% predicted exploitation probability
          {epss.percentile != null ? ` (percentile ${epss.percentile})` : ""}
          {epss.date ? `, scored ${epss.date}` : ""}
        </p>
      )}
      {!!vuln.references?.length && (
        <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
          References:{" "}
          {vuln.references.slice(0, 6).map((r, i) => (
            <span key={i}>
              {" "}
              <a href={r.url} target="_blank" rel="noreferrer">
                {new URL(r.url).hostname}
              </a>
            </span>
          ))}
        </p>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <Btn onClick={() => copy(vuln.id)}>Copy CVE id</Btn>
        <Btn onClick={() => copy(vuln.details || vuln.summary)}>Copy summary</Btn>
      </div>
    </div>
  );
}

export function CveLookup({ value, onChange, onFill, autoLookup = false }) {
  const ctx = useApp();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [kev, setKev] = useState(null);
  const [epss, setEpss] = useState(null);
  const run = async () => {
    const id = String(value || "").trim();
    if (!/^CVE-\d{4}-\d{4,}$/i.test(id))
      return ctx.say("Enter a CVE id like CVE-2024-3094 first", true);
    setBusy(true);
    const out = await ctx.lookupCve(id);
    setBusy(false);
    if (!out) {
      setResult(null);
      setKev(null);
      setEpss(null);
      return;
    }
    setResult(out.vuln);
    setKev(out.kev);
    setEpss(out.epss || null);
    if (onFill) onFill(out.vuln, out.kev);
  };
  return (
    <div>
      <div className="row">
        <F label="CVE ID" value={value} onChange={onChange} placeholder="CVE-2024-3094" />
        <Btn kind="pri" disabled={busy} onClick={run}>
          {busy ? "Looking up…" : "Look up CVE"}
        </Btn>
      </div>
      <p className="m" style={{ fontSize: 12 }}>
        Free lookup via OSV + CISA KEV + EPSS (server-side, no key).
      </p>
      {result && <CveResult vuln={result} kev={kev} epss={epss} />}
    </div>
  );
}

export function ConnectorsCard() {
  const ctx = useApp();
  const [cve, setCve] = useState("");
  const [items, setItems] = useState(null);
  const [busyFeed, setBusyFeed] = useState(false);
  const loadFeed = async () => {
    setBusyFeed(true);
    const out = await ctx.latestCves();
    setBusyFeed(false);
    if (out) setItems(out.items || []);
  };
  return (
    <Card title="Connectors - CVE intelligence (free APIs)" className="wide">
      <p className="m" style={{ marginBottom: 12, fontSize: 12.5 }}>
        Live data from public sources, fetched by the server so no key ever reaches your browser:
        <b> OSV</b> for CVE details (summary, CVSS, CWE, references), the{" "}
        <b>CISA Known Exploited Vulnerabilities</b> catalog to flag CVEs that are exploited in the
        wild, and the <b>NVD</b>
        feed of recently modified CVEs. The report editor has the same lookup built in - it can fill
        CWE, CVSS vector/score, references, affected versions and the summary for you.
      </p>
      <CveLookup value={cve} onChange={setCve} />
      <hr className="sep" />
      <div className="row" style={{ marginBottom: 10 }}>
        <Btn disabled={busyFeed} onClick={loadFeed}>
          {busyFeed ? "Loading…" : "Load latest CVEs (NVD, last 7 days)"}
        </Btn>
        <span className="m" style={{ fontSize: 12 }}>
          Unauthenticated NVD calls are rate-limited - if it fails, wait a minute and retry.
        </span>
      </div>
      {items &&
        (items.length === 0 ? (
          <p className="m">No recently modified CVEs came back.</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {items.map((v) => (
              <div key={v.id} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
                <p>
                  <a
                    href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.id)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <b>{v.id}</b>
                  </a>{" "}
                  {v.severity && SEVS.includes(v.severity) && <SevPill sev={v.severity} />}{" "}
                  <span className="m" style={{ fontSize: 12 }}>
                    modified {v.modified ? new Date(v.modified).toLocaleDateString("en-GB") : "-"}
                  </span>
                </p>
                <p className="m" style={{ fontSize: 12.5 }}>
                  {String(v.summary || "").slice(0, 220)}
                  {String(v.summary || "").length > 220 ? "…" : ""}
                </p>
              </div>
            ))}
          </div>
        ))}
    </Card>
  );
}

// "Recent vulnerabilities" - the free public feeds, no API key: NVD for newly
// published CVEs, CISA KEV for exploited-in-the-wild flags and EPSS for
// exploitation probability. Search by product, vendor or keyword.
export function RecentVulnsCard() {
  const ctx = useApp();
  const [q, setQ] = useState("");
  const [days, setDays] = useState("7");
  const [items, setItems] = useState(null);
  const [meta, setMeta] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);
  const [detail, setDetail] = useState(null);

  const load = async () => {
    setBusy(true);
    setErr("");
    try {
      const out = await ctx.recentCves({ n: 15, days: Number(days) || 7, q: q.trim() });
      if (out) {
        setItems(out.items || []);
        setMeta(out);
      }
    } catch (e) {
      setErr(e.message || "Could not reach the feed");
    }
    setBusy(false);
  };
  // Load once on mount, then only when the user asks: NVD is rate limited.
  React.useEffect(() => {
    load();
  }, []);

  const openDetail = async (id) => {
    if (open === id) {
      setOpen(null);
      setDetail(null);
      return;
    }
    setOpen(id);
    setDetail(null);
    const out = await ctx.lookupCve(id);
    if (out) setDetail({ id, ...out });
  };

  return (
    <Card
      title="Recent vulnerabilities"
      wide
      sub="free public feeds, no API key: NVD, CISA KEV, EPSS"
    >
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Newly published CVEs straight from the NVD 2.0 API, with severity and CVSS from the advisory
        itself. Open a row for the OSV description, the CISA Known Exploited Vulnerabilities flag
        and the EPSS exploitation probability. Search a product, vendor or keyword (for example{" "}
        <code>apache</code>,<code>openssl</code>, <code>wordpress</code>) or widen the window to 30
        days.
      </p>
      <div className="row" style={{ alignItems: "flex-end", marginBottom: 8 }}>
        <F
          label="Search product, vendor or keyword"
          value={q}
          onChange={setQ}
          placeholder="apache"
        />
        <Sel
          label="Published in the last"
          value={days}
          onChange={setDays}
          options={["1|24 hours", "7|7 days", "14|14 days", "30|30 days"]}
        />
        <Btn kind="pri" disabled={busy} onClick={load}>
          {busy ? "Fetching…" : "Search recent CVEs"}
        </Btn>
        <Btn
          onClick={() => {
            setQ("");
            setDays("7");
          }}
        >
          Clear
        </Btn>
      </div>
      {err && (
        <p role="alert" style={{ color: "var(--red)", fontSize: 12.5, marginBottom: 8 }}>
          {err}
        </p>
      )}
      {meta?.note && (
        <p className="m" style={{ fontSize: 12, marginBottom: 8 }}>
          {meta.note} Source {meta.source}, {meta.total} matching record(s). Unauthenticated NVD
          calls are rate limited; if a request fails, wait a minute and search again.
        </p>
      )}
      {!items && !err && <p className="m">Loading the recent vulnerability feed…</p>}
      {items && items.length === 0 && (
        <p className="m">No CVEs matched. Widen the window or clear the search.</p>
      )}
      {!!items?.length && (
        <div className="cve-feed">
          {items.map((v) => (
            <div className="cve-row" key={v.id}>
              <div className="cve-title">
                <a
                  href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.id)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <b>{v.id}</b>
                </a>
                {v.severity && SEVS.includes(v.severity) && <SevPill sev={v.severity} />}
                {v.cvss && <span className="p">CVSS {v.cvss.score}</span>}
                {v.cwe && <span className="p">{v.cwe}</span>}
                <span className="m" style={{ fontSize: 12 }}>
                  published {v.published ? new Date(v.published).toLocaleDateString("en-GB") : "-"}
                </span>
                <Btn onClick={() => openDetail(v.id)}>
                  {open === v.id ? "Hide details" : "Details, KEV, EPSS"}
                </Btn>
                <Btn
                  onClick={() =>
                    navigator.clipboard?.writeText(v.id).then(() => ctx.say("CVE id copied"))
                  }
                >
                  Copy id
                </Btn>
              </div>
              <p style={{ fontSize: 13 }}>
                {String(v.summary || "").slice(0, 260)}
                {String(v.summary || "").length > 260 ? "…" : ""}
              </p>
              {open === v.id &&
                (!detail ? (
                  <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
                    Loading OSV, KEV and EPSS…
                  </p>
                ) : (
                  <CveResult vuln={detail.vuln} kev={detail.kev} epss={detail.epss} />
                ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
