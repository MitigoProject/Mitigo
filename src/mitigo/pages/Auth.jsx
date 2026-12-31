import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { Skeleton } from "../auth-ui.jsx";
import { useApp } from "../store.jsx";
import { Card, Btn, F, Sel, Head, Avatar, List } from "../comps.jsx";
import { buildGraphData } from "../tracker-data.js";
import { RecentVulnsCard } from "../connectors.jsx";
import { api } from "../api.js";

const REPO_URL = "https://github.com/alham-rizvi/Mitigo";
const FORK_URL = REPO_URL + "/fork";
const ISSUES_URL = REPO_URL + "/issues/new";
const ISSUES_LIST_URL = REPO_URL + "/issues";

const GraphChartLazy = lazy(() =>
  import("../tracker-viz.jsx").then((m) => ({ default: m.GraphChart })),
);

const DAY = 864e5,
  NOW0 = Date.now();
const iso = (daysAgo) => new Date(NOW0 - daysAgo * DAY).toISOString();
const DEMO_USERS = { u1: "Asha · pentester", u2: "Ravi · developer", u3: "Mei · PM" };
const DEMO_ASSETS = { a1: "Public API", a2: "Customer portal" };
const demoReport = (
  id,
  refId,
  title,
  severity,
  status,
  assetId,
  reporterId,
  assigneeId,
  type,
  createdDays,
  closedDays,
  hist,
) => ({
  id,
  refId,
  title,
  severity,
  status,
  projectId: "demo",
  assetId,
  reporterId,
  assigneeId,
  type,
  createdAt: iso(createdDays),
  closedAt: closedDays === null ? null : iso(closedDays),
  history: (hist || []).map(([s, who, d]) => ({ status: s, who, at: iso(d) })),
});
const DEMO_REPORTS = [
  demoReport(
    "d1",
    "MTG-0001",
    "SQL injection in search",
    "Critical",
    "In Progress",
    "a1",
    "u1",
    "u2",
    "Injection",
    24,
    null,
    [
      ["Reported", "u1", 24],
      ["Triaged", "u3", 23],
      ["Assigned", "u3", 23],
      ["In Progress", "u2", 20],
    ],
  ),
  demoReport(
    "d2",
    "MTG-0002",
    "Stored XSS in comments",
    "High",
    "Assigned",
    "a2",
    "u1",
    "u2",
    "Cross-site scripting",
    18,
    null,
    [
      ["Reported", "u1", 18],
      ["Triaged", "u3", 17],
      ["Assigned", "u3", 17],
    ],
  ),
  demoReport(
    "d3",
    "MTG-0003",
    "IDOR on invoice download",
    "Medium",
    "Fixed",
    "a2",
    "u1",
    "u2",
    "Broken access control",
    12,
    null,
    [
      ["Reported", "u1", 12],
      ["In Progress", "u2", 9],
      ["Fixed", "u2", 3],
    ],
  ),
  demoReport(
    "d4",
    "MTG-0004",
    "SSRF via webhook test",
    "High",
    "Revalidation Requested",
    "a1",
    "u3",
    "u2",
    "Server-side request forgery",
    30,
    null,
    [
      ["Reported", "u3", 30],
      ["In Progress", "u2", 25],
      ["Fixed", "u2", 14],
      ["Revalidation Requested", "u1", 2],
    ],
  ),
  demoReport(
    "d5",
    "MTG-0005",
    "Verbose errors leak paths",
    "Low",
    "Closed",
    "a1",
    "u1",
    "u2",
    "Information disclosure",
    40,
    35,
    [
      ["Reported", "u1", 40],
      ["Fixed", "u2", 37],
      ["Closed", "u3", 35],
    ],
  ),
  demoReport(
    "d6",
    "MTG-0006",
    "Auth bypass on password reset",
    "Critical",
    "Triaged",
    "a2",
    "u1",
    "",
    "Broken authentication",
    5,
    null,
    [
      ["Reported", "u1", 5],
      ["Triaged", "u3", 4],
    ],
  ),
  demoReport(
    "d7",
    "MTG-0007",
    "Command injection in export",
    "Critical",
    "Closed",
    "a1",
    "u1",
    "u2",
    "Injection",
    52,
    44,
    [
      ["Reported", "u1", 52],
      ["Fixed", "u2", 47],
      ["Closed", "u3", 44],
    ],
  ),
  demoReport(
    "d8",
    "MTG-0008",
    "Missing rate limiting on OTP",
    "Medium",
    "Reported",
    "a2",
    "u1",
    "",
    "Broken authentication",
    1,
    null,
    [["Reported", "u1", 1]],
  ),
];
const demoGraph = buildGraphData(DEMO_REPORTS, {
  assetName: (id) => DEMO_ASSETS[id] || "",
  userByName: (id) => ({ name: DEMO_USERS[id] || "Unknown" }),
});
const demoById = new Map(DEMO_REPORTS.map((r) => [r.id, r]));

export function Landing() {
  const ctx = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const statsRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 720) setMenuOpen(false);
    };
    document.body.classList.add("lp2-menu-open");
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.classList.remove("lp2-menu-open");
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen]);

  useEffect(() => {
    const root = statsRef.current;
    if (!root) return;
    const vals = Array.from(root.querySelectorAll("[data-t]"));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let done = false;
    const run = (el, i) => {
      const t = parseFloat(el.dataset.t),
        d = parseInt(el.dataset.d || "0", 10),
        s = el.dataset.s || "";
      const fmt = (v) => v.toFixed(d) + s;
      if (reduce) {
        el.textContent = fmt(t);
        return;
      }
      el.textContent = fmt(0);
      setTimeout(
        () => {
          const dur = 1500 + i * 80,
            st = performance.now();
          const frame = (n) => {
            const p = Math.min(1, (n - st) / dur),
              e = 1 - Math.pow(1 - p, 3);
            el.textContent = fmt(t * e);
            if (p < 1) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        },
        480 + i * 90,
      );
    };
    const go = () => {
      if (done) return;
      done = true;
      vals.forEach(run);
    };
    if ("IntersectionObserver" in window) {
      const ob = new IntersectionObserver(
        (es) => {
          es.forEach((e) => {
            if (e.isIntersecting) {
              go();
              ob.disconnect();
            }
          });
        },
        { threshold: 0.25 },
      );
      ob.observe(root);
      return () => ob.disconnect();
    }
    go();
  }, []);

  const shield = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2l7.2 2.6V10c0 4.8-3.1 8.3-7.2 9.9C7.9 18.3 4.8 14.8 4.8 10V4.6L12 2z"
        fill="currentColor"
      />
      <path
        d="M8.8 11.8l2.2 2.2 4.2-4.4"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  const codeIcon = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M8 6.5L3 12l5 5.5M16 6.5L21 12l-5 5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  const checkIcon = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="M8.3 12.4l2.5 2.5 4.9-5.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  const closeMenu = () => setMenuOpen(false);
  const navLinks = [
    { label: "Home", href: "/", active: true },
    { label: "Demo", href: "#demo" },
    { label: "Guide", href: "/docs" },
    { label: "Status", href: "/status" },
  ];
  return (
    <>
      <div className="lp2">
        <section className="lp2-hero">
          <div className="lp2-bg" aria-hidden="true" />
          {!ctx.user && (
            <header className="lp2-header">
              <a className="lp2-logo" href="/" aria-label="Mitigo home">
                <img src="/logo.png" alt="Mitigo" />
              </a>
              <nav className="lp2-nav" aria-label="Primary">
                {navLinks.map((l) => (
                  <a
                    key={l.label}
                    href={l.href}
                    className={l.active ? "lp2-active" : undefined}
                    aria-current={l.active ? "page" : undefined}
                  >
                    {l.label}
                  </a>
                ))}
              </nav>
              <a className="lp2-signin" href="/login">
                Sign in
              </a>
              <a className="lp2-signup" href="/login">
                Create account
              </a>
              <button
                className="lp2-burger"
                type="button"
                aria-label={menuOpen ? "Close menu" : "Open menu"}
                aria-expanded={menuOpen}
                aria-controls="lp2-menu"
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span />
                <span />
                <span />
              </button>
            </header>
          )}

          {menuOpen && (
            <>
              <div className="lp2-overlay" onClick={closeMenu} aria-hidden="true" />
              <div className="lp2-menu" id="lp2-menu" role="dialog" aria-label="Menu">
                <nav className="lp2-mlinks" aria-label="Mobile" onClick={closeMenu}>
                  {navLinks.map((l) => (
                    <a
                      key={l.label}
                      href={l.href}
                      className={l.active ? "lp2-active" : undefined}
                      aria-current={l.active ? "page" : undefined}
                    >
                      {l.label}
                    </a>
                  ))}
                </nav>
                {ctx.user ? (
                  <a className="lp2-signin" href="/dashboard" onClick={closeMenu}>
                    Open dashboard
                  </a>
                ) : (
                  <>
                    <a className="lp2-signin" href="/login" onClick={closeMenu}>
                      Sign in
                    </a>
                    <a className="lp2-signup" href="/login" onClick={closeMenu}>
                      Create an account
                    </a>
                    <a className="lp2-menu-ghost" href="/login" onClick={closeMenu}>
                      Continue as guest
                    </a>
                  </>
                )}
              </div>
            </>
          )}

          <div className="lp2-hero-main">
            <div className="lp2-trust lp2-anim" style={{ "--d": ".05s" }}>
              <span className="lp2-av lp2-a1">
                <i>{shield}</i>
              </span>
              <span className="lp2-av lp2-a2">
                <i>{codeIcon}</i>
              </span>
              <span className="lp2-av lp2-a3">
                <i>{checkIcon}</i>
              </span>
              <span className="lp2-pill">Built for pentesters, developers &amp; PMs</span>
            </div>
            <h1 className="lp2-headline">
              <span>Every Finding.</span>
              <span>Verified Closed.</span>
            </h1>
            <p className="lp2-sub lp2-anim" style={{ "--d": ".28s" }}>
              Mitigo tracks every vulnerability from first report to verified closure, with triage,
              fixes, retests and approvals kept moving against SLA, with evidence and a hash-chained
              audit trail.
            </p>
            <div className="lp2-ctas lp2-anim" style={{ "--d": ".4s" }}>
              {ctx.user ? (
                <a className="lp2-cta" href="/dashboard">
                  Open dashboard
                </a>
              ) : (
                <a className="lp2-cta" href="/login">
                  Get started
                </a>
              )}
              <a className="lp2-cta lp2-cta-ghost" href={ctx.user ? "/docs" : "/login"}>
                {ctx.user ? "Read the guide" : "Continue as guest"}
              </a>
            </div>
            {!ctx.user && (
              <p className="lp2-note lp2-anim" style={{ "--d": ".48s" }}>
                New to Mitigo? <a href="/login">Create an account</a>, or explore instantly as a
                guest.
              </p>
            )}
          </div>

          <footer className="lp2-stats" ref={statsRef} aria-label="Mitigo at a glance">
            <div className="lp2-stat lp2-anim" style={{ "--d": ".5s" }}>
              <div className="lp2-ico" aria-hidden="true">
                {"</>"}
              </div>
              <div className="lp2-val" data-t="164" data-d="0" data-s="">
                164
              </div>
              <div className="lp2-lbl">Guide topics</div>
            </div>
            <div className="lp2-stat lp2-anim" style={{ "--d": ".58s" }}>
              <div className="lp2-ico" aria-hidden="true">
                {"{}"}
              </div>
              <div className="lp2-val" data-t="43" data-d="0" data-s="">
                43
              </div>
              <div className="lp2-lbl">OpenAPI paths</div>
            </div>
            <div className="lp2-stat lp2-anim" style={{ "--d": ".66s" }}>
              <div className="lp2-ico" aria-hidden="true">
                *
              </div>
              <div className="lp2-val" data-t="24" data-d="0" data-s="/7">
                24/7
              </div>
              <div className="lp2-lbl">Always-on audit log</div>
            </div>
            <div className="lp2-stat lp2-anim" style={{ "--d": ".74s" }}>
              <div className="lp2-ico" aria-hidden="true">
                #
              </div>
              <div className="lp2-val" data-t="8" data-d="0" data-s="">
                8
              </div>
              <div className="lp2-lbl">Export formats</div>
            </div>
          </footer>
        </section>
      </div>

      <div
        id="demo"
        style={{ maxWidth: 1180, margin: "0 auto", padding: "24px 24px 8px", scrollMarginTop: 24 }}
      >
        <Card title="Recent vulnerabilities" className="wide" sub="free public feeds, no key">
          <RecentVulnsCard />
        </Card>
        <Card title="Live demo: finding graph" className="wide">
          <Suspense fallback={<p className="m">Drawing the demo graph…</p>}>
            <GraphChartLazy data={demoGraph} reportsById={demoById} height={380} />
          </Suspense>
          <p className="m" style={{ fontSize: 12.5, marginTop: 8 }}>
            Findings linked to assets, people and types. The same view lives in your tracker, with
            filters and click-through to each finding. <a href="/docs">Read the guide</a> for the
            full tour.
          </p>
        </Card>
        <div className="row" style={{ justifyContent: "center", marginTop: 24 }}>
          <a className="btnlink" href={FORK_URL} target="_blank" rel="noopener noreferrer">
            Fork on GitHub
          </a>
          <a className="btnlink" href={REPO_URL} target="_blank" rel="noopener noreferrer">
            Repository
          </a>
          <a className="btnlink" href={ISSUES_URL} target="_blank" rel="noopener noreferrer">
            Report an issue
          </a>
          <a className="btnlink" href="/terms">
            Terms
          </a>
          <a className="btnlink" href="/privacy">
            Privacy
          </a>
        </div>
      </div>
    </>
  );
}

export function Invite({ param }) {
  const ctx = useApp();
  const router = useRouter();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // The link is opened by someone who is not a member yet, so it cannot come
  // from their own state: look it up by token on the public endpoint.
  useEffect(() => {
    let live = true;
    setInfo(null);
    setErr("");
    api
      .get(`/api/public/invite/${encodeURIComponent(param || "")}`)
      .then((body) => {
        if (live) setInfo(body);
      })
      .catch((e) => {
        if (live) setErr(e.message || "Could not check this invite link");
      });
    return () => {
      live = false;
    };
  }, [param]);

  const [guests, setGuests] = useState([]);
  useEffect(() => {
    if (!ctx.ready || ctx.user) return;
    setGuests(ctx.guestAccounts());
  }, [ctx.ready, ctx.user, ctx.guestId]);

  const accept = async () => {
    setBusy(true);
    const out = await ctx.acceptInvite(param);
    setBusy(false);
    if (!out) return;
  };
  const switchGuest = async (id) => {
    setBusy(true);
    await ctx.guestSwitch(id);
    setBusy(false);
  };
  const go = () => router.navigate({ to: "/login", search: { next: `/invite/${param}` } });

  if (!ctx.ready) return <Skeleton />;
  const projName = info?.project?.name || "a Mitigo project";
  const role = info?.role || "";

  return (
    <div style={{ maxWidth: 520, margin: "8vh auto 0" }}>
      <Head title="You are invited" />
      <Card title={info?.project?.name || "Project invite"}>
        {err && (
          <p role="alert" style={{ color: "var(--red)", fontSize: 13 }}>
            {err}
          </p>
        )}
        {!info && !err && <p className="m">Checking this invite link…</p>}
        {info && !ctx.user && (
          <>
            <p style={{ fontSize: 13.5, marginBottom: 8 }}>
              <b>{projName}</b> invited you to join
              {role ? (
                <>
                  {" "}
                  as <b>{role}</b>
                </>
              ) : null}
              .
            </p>
            <p className="m" style={{ fontSize: 12.5, marginBottom: 12 }}>
              {info.kind === "link"
                ? "Anyone signed in can join with this link. Sign in or create an account and come back to this page."
                : `Sign in with ${info.email || "the invited email"} to accept. The link expires ${new Date(info.expiresAt).toLocaleDateString("en-GB")}.`}
            </p>
            <div className="row">
              <button className="pri" onClick={go}>
                Sign in to continue
              </button>
            </div>
            {!!guests.length && (
              <div style={{ borderTop: "1px solid var(--line)", marginTop: 16, paddingTop: 14 }}>
                <p className="m" style={{ fontSize: 12.5, marginBottom: 8 }}>
                  <b style={{ color: "var(--txt)" }}>Guest accounts in this browser</b> - switch to
                  one and use this link without an email account.
                </p>
                {guests.map((g) => (
                  <div
                    key={g.id}
                    className="row"
                    style={{ justifyContent: "space-between", marginBottom: 6 }}
                  >
                    <span style={{ fontSize: 13 }}>
                      {g.name || "Guest"}{" "}
                      <span className="m" style={{ fontSize: 12 }}>
                        {g.id}
                      </span>
                    </span>
                    <Btn disabled={busy} onClick={() => switchGuest(g.id)}>
                      Switch to this guest
                    </Btn>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        {info && ctx.user && (
          <>
            <p style={{ fontSize: 13.5, marginBottom: 8 }}>
              <b>{projName}</b> - join as <b>{role}</b>.
              <span className="m">
                {" "}
                Expires {new Date(info.expiresAt).toLocaleDateString("en-GB")}.
              </span>
            </p>
            {info.kind === "invite" && (
              <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
                {info.email ? (
                  <>
                    You signed in as <b>{ctx.user.email || ctx.user.name}</b>. The invite was sent
                    to <b>{info.email}</b>.
                  </>
                ) : null}
              </p>
            )}
            {info.kind === "link" && (
              <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
                This is a join link: anyone signed in can join as {role}.
              </p>
            )}
            <div className="row">
              <Btn kind="pri" disabled={busy} onClick={accept}>
                {busy ? "Joining…" : "Accept invite"}
              </Btn>
              <Btn onClick={() => router.navigate({ to: "/dashboard" })}>Not now</Btn>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

export function Onboarding() {
  const ctx = useApp();
  const u = ctx.user || {};
  const [form, setForm] = useState({
    name: u.name || "",
    jobRole: u.jobRole || "Pentester",
    org: u.org || "",
    tz: u.tz && u.tz !== "UTC" ? u.tz : Intl.DateTimeFormat().resolvedOptions().timeZone,
    skills: u.skills || "",
  });
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ maxWidth: 560, margin: "6vh auto 0" }}>
      <Head title="Set up your profile" />
      <Card>
        <div className="row" style={{ marginBottom: 14 }}>
          <Avatar u={u} big />
          <span className="m">{u.email}</span>
        </div>
        <F label="Full name" value={form.name} onChange={set("name")} />
        <Sel
          label="Job role (profile label only - permissions come from project roles)"
          value={form.jobRole}
          onChange={set("jobRole")}
          options={["Pentester", "Developer", "Project Manager", "QA", "Other"]}
        />
        <F label="Organization" value={form.org} onChange={set("org")} />
        <F label="Timezone" value={form.tz} onChange={set("tz")} />
        <F label="Skills" value={form.skills} onChange={set("skills")} />
        <Btn
          kind="pri"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await ctx.completeOnboarding(form);
            setBusy(false);
          }}
        >
          Continue to dashboard
        </Btn>
      </Card>
    </div>
  );
}
