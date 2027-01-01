import React, { useMemo, useState } from "react";
import { useApp } from "../store.jsx";
import { Icon } from "../icons.jsx";
import { Card, Btn, Head, Table, SevPill, List } from "../comps.jsx";
import { RecentVulnsCard, CveLookup } from "../connectors.jsx";

// Which external data sources Mitigo can pull from, what each gives you, and
// whether it is wired up on this deployment. Everything is fetched server-side,
// so no key or outbound call ever happens in the browser.
const SOURCES = [
  {
    name: "OSV.dev",
    kind: "CVE details",
    needsKey: false,
    status: "live",
    what: "Full CVE record: summary, CVSS vector/score, CWE, affected versions and references. Ships today.",
    route: "/api/connectors/cve/:id",
  },
  {
    name: "NVD 2.0",
    kind: "Recent vulnerabilities",
    needsKey: false,
    status: "live",
    what: "Newly published and recently modified CVEs. Unauthenticated calls are rate limited by NVD.",
    route: "/api/connectors/recent",
  },
  {
    name: "CISA KEV",
    kind: "Exploited in the wild",
    needsKey: false,
    status: "live",
    what: "Flags a CVE that is known to be exploited, with the required remediation date.",
    route: "/api/connectors/lookup (enrichment)",
  },
  {
    name: "FIRST EPSS",
    kind: "Exploitation probability",
    needsKey: false,
    status: "live",
    what: "Daily probability and percentile that a CVE will be exploited in the next 30 days.",
    route: "/api/connectors/lookup (enrichment)",
  },
  {
    name: "Supabase Auth",
    kind: "Identity",
    needsKey: true,
    status: "env",
    what: "Sign-in and sessions. Needs VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.",
    route: "config: VITE_SUPABASE_URL",
  },
  {
    name: "Resend / SMTP",
    kind: "Email",
    needsKey: true,
    status: "env",
    what: "Invite and notification email. Without it, invites are link-only.",
    route: "config: RESEND_API_KEY or SMTP_URL",
  },
  {
    name: "S3-compatible storage",
    kind: "Backups",
    needsKey: false,
    status: "live",
    what: "Encrypted backup destinations you configure per account (S3, R2, MinIO).",
    route: "/api/me/connections",
  },
];

// The limiter's own policy, straight from the server, so the page can never
// drift from what the code enforces. "Test rate limiting" runs a bounded burst
// against the public health route and reports how many got through before the
// per-IP ceiling answered 429 - useful for confirming a deployment really has
// the limiter switched on, and cheap enough to never be a DoS itself.
function RateLimitCard() {
  const ctx = useApp();
  const [policy, setPolicy] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    setErr("");
    const p = await ctx.rateLimitPolicy();
    if (p?.ok) setPolicy(p);
    else setErr("Could not load the policy");
  };

  const runTest = async () => {
    setBusy(true);
    setResult(null);
    setErr("");
    const limit = policy?.policy?.find((r) => r.key === "pubx")?.perMinute ?? 60;
    let ok = 0;
    let limited = 0;
    let firstLimit = 0;
    try {
      for (let i = 1; i <= limit + 10; i++) {
        const r = await fetch("/api/public/health", { cache: "no-store" });
        if (r.status === 429) {
          limited++;
          if (!firstLimit) firstLimit = i;
        } else ok++;
      }
      setResult({ ok, limited, firstLimit, sent: limit + 10 });
    } catch (e) {
      setErr(e.message || "The burst could not be sent");
    }
    setBusy(false);
  };

  return (
    <Card
      title="Test rate limiting"
      sub="protection from request floods and accidental server heating"
      className="wide"
    >
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Every request passes a per-IP ceiling before auth runs, and each route has its own budget.
        The table is read from the server so it describes what this deployment actually enforces.
      </p>
      {!policy && !err && (
        <div className="row">
          <Btn onClick={load}>Load the policy</Btn>
        </div>
      )}
      {err && <p style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</p>}
      {policy && (
        <>
          <Table
            cols={["Guard", "Limit / minute", "Applies to"]}
            rows={(policy.policy || []).map((r) => [r.label, String(r.perMinute), r.scope])}
          />
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
            Window {Math.round((policy.windowMs || 60000) / 1000)}s · active counters{" "}
            {policy.activeBuckets ?? 0} of {policy.maxBuckets ?? 0} max
            {policy.note ? ` · ${policy.note}` : ""}
          </p>
          <div className="row" style={{ marginTop: 10 }}>
            <Btn onClick={runTest} disabled={busy}>
              {busy ? "Sending burst…" : "Send a test burst"}
            </Btn>
            <Btn onClick={load} disabled={busy}>
              Refresh policy
            </Btn>
          </div>
          {result && (
            <p style={{ marginTop: 10, fontSize: 12.5 }}>
              Sent {result.sent} requests: <b>{result.ok}</b> answered normally,{" "}
              <b style={{ color: result.limited ? "var(--lime)" : "var(--red)" }}>
                {result.limited}
              </b>{" "}
              answered 429
              {result.firstLimit ? `, the first at request ${result.firstLimit}` : ""}.
              {result.limited
                ? " The limiter is active on this deployment."
                : " No 429 was returned - check the limiter on this deployment."}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

function StatusChip({ status }) {
  const label = status === "live" ? "Available" : "Needs config";
  const color = status === "live" ? "var(--lime)" : "var(--amber, var(--pur))";
  return (
    <span className="p" style={{ color, borderColor: "currentColor" }}>
      {label}
    </span>
  );
}

const EXPLORE_SECTIONS = [
  {
    id: "posture",
    icon: "shield",
    label: "Workspace posture",
    note: "A quick read of what is loaded in this workspace right now.",
  },
  {
    id: "cve",
    icon: "radar",
    label: "CVE lookup",
    note: "Look up one CVE across OSV, CISA KEV and EPSS - fetched by the server, no key needed.",
  },
  {
    id: "recent",
    icon: "history",
    label: "Recent vulnerabilities",
    note: "Newly published CVEs straight from the NVD feed, with severity and CVSS.",
  },
  {
    id: "connectors",
    icon: "plug",
    label: "Connectors",
    note: "What can be connected to this deployment, and what each source gives you.",
  },
  {
    id: "limits",
    icon: "lock",
    label: "Rate limiting",
    note: "The limiter's own policy, read from the server, plus a bounded test burst.",
  },
];

export function Explore() {
  const ctx = useApp();
  const [cve, setCve] = useState("");
  const [tab, setTab] = useState("posture");

  // Workspace posture, computed once from the loaded state - no extra requests.
  const posture = useMemo(() => {
    const projects = ctx.projects || [];
    const open = (ctx.reports || []).filter(
      (r) =>
        (!r.deletedAt &&
          ["", "New", "Triaged", "In Progress", "Fixed", "Retest"].includes(r.status)) ||
        false,
    );
    const overdue = (ctx.reports || []).filter((r) => r.overdue && !r.deletedAt);
    const withCreds = (ctx.assets || []).filter((a) => a.creds && String(a.creds).length > 0);
    return [
      { label: "Projects", value: projects.length },
      { label: "Assets", value: (ctx.assets || []).length },
      { label: "Findings", value: (ctx.reports || []).length },
      {
        label: "Open findings",
        value: open.length || (ctx.reports || []).filter((r) => !r.deletedAt).length,
      },
      { label: "Overdue", value: overdue.length },
      { label: "Assets with stored credentials", value: withCreds.length },
    ];
  }, [ctx.projects, ctx.assets, ctx.reports]);

  const current = EXPLORE_SECTIONS.find((s) => s.id === tab) || EXPLORE_SECTIONS[0];

  return (
    <>
      <Head title="Explore" muted={current.label} />
      <nav className="page-tabs" aria-label="Explore sections">
        {EXPLORE_SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={"page-tab" + (s.id === tab ? " on" : "")}
            aria-current={s.id === tab ? "page" : undefined}
            onClick={() => setTab(s.id)}
          >
            <Icon name={s.icon} size={15} />
            {s.label}
          </button>
        ))}
      </nav>
      <p className="m set-note">{current.note}</p>

      {tab === "posture" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Workspace posture" className="span8">
              <Table
                cols={["Metric", "Count"]}
                rows={posture.map((p) => [p.label, String(p.value)])}
              />
            </Card>
            <Card title="At a glance" className="span4">
              <List
                items={[
                  `${posture[0].value} project${posture[0].value === 1 ? "" : "s"} visible to you`,
                  `${posture[1].value} asset${posture[1].value === 1 ? "" : "s"} tracked`,
                  `${posture[3].value} finding${posture[3].value === 1 ? "" : "s"} still open`,
                  `Every external source is fetched server-side - no key reaches the browser`,
                ]}
              />
            </Card>
          </div>
        </section>
      )}

      {tab === "cve" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Look up a CVE" sub="OSV + CISA KEV + EPSS, fetched by the server">
              <CveLookup value={cve} onChange={setCve} />
            </Card>
          </div>
        </section>
      )}

      {tab === "recent" && (
        <section className="dsec">
          <div className="dgrid">
            <RecentVulnsCard />
          </div>
        </section>
      )}

      {tab === "connectors" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Connectors" sub="what can be connected, and what each source gives you">
              <p className="m" style={{ fontSize: 12.5, marginBottom: 12 }}>
                Every connector is called from the server (relative <code>/api/connectors/…</code>{" "}
                routes), so no API key or third-party origin is ever exposed to the browser - the
                Content-Security-Policy only allows this origin plus Supabase.
              </p>
              <Table
                cols={["Source", "Gives you", "Status", "What it does"]}
                rows={SOURCES.map((s) => [
                  <b key="n">{s.name}</b>,
                  s.kind,
                  <StatusChip key="s" status={s.status} />,
                  s.what,
                ])}
              />
            </Card>
          </div>
        </section>
      )}

      {tab === "limits" && (
        <section className="dsec">
          <div className="dgrid">
            <RateLimitCard />
          </div>
        </section>
      )}
    </>
  );
}
