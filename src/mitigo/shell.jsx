import React, { useEffect, useRef, useState } from "react";
import { Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { useApp } from "./store.jsx";
import { Toast, Btn, Avatar } from "./comps.jsx";
import { Icon } from "./icons.jsx";
import { Skeleton, Retry } from "./auth-ui.jsx";
import { MigiPanel } from "./ai-cards.jsx";

/* The section menu, grouped the way it reads: what you work on, the team
   around it, then your account and the reference material. Each entry carries
   a lucide line icon so scanning the list is faster than reading it. */
const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { page: "dashboard", label: "Dashboard", icon: "dashboard" },
      { page: "reports", label: "Reports", icon: "reports" },
      { page: "projects", label: "Projects", icon: "projects" },
      { page: "assets", label: "Assets", icon: "assets" },
      { page: "queue", label: "Retest queue", icon: "list" },
      { page: "export", label: "Project report", icon: "download" },
      { page: "analytics", label: "Analytics", icon: "analytics" },
    ],
  },
  {
    label: "Team",
    items: [
      { page: "members", label: "People", icon: "members" },
      { page: "notifications", label: "Notifications", icon: "notifications", badge: "unread" },
      { page: "audit", label: "Audit log", icon: "audit" },
    ],
  },
  {
    label: "Account",
    items: [
      { page: "settings", label: "Settings", icon: "settings" },
      { page: "profile", label: "Profile", icon: "user" },
      { page: "explore", label: "Explore", icon: "explore" },
      { page: "api-center", label: "API & health", icon: "api-center" },
    ],
  },
];

function NavItem({ item, active, unread, onPick }) {
  return (
    <button
      type="button"
      className={"side-link" + (active ? " on" : "")}
      aria-current={active ? "page" : undefined}
      onClick={() => onPick(item.page)}
    >
      <Icon name={item.icon} size={17} />
      <span className="side-label">{item.label}</span>
      {item.badge === "unread" && unread > 0 ? <span className="pillnum">{unread}</span> : null}
    </button>
  );
}

/* One renderer for the section list, shared by the sidebar and the mobile
   drawer. They used to be two hand-written copies of NAV_GROUPS (one drew
   NavItem rows, the other Btn rows with a different icon size), which is how
   the two surfaces drifted apart. `variant` picks the row styling. */
function NavGroups({ query, page, unread, onPick, variant = "side", onPickClose }) {
  const ql = String(query || "")
    .trim()
    .toLowerCase();
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: ql ? g.items.filter((it) => it.label.toLowerCase().includes(ql)) : g.items,
  })).filter((g) => g.items.length > 0);
  const reference = [{ page: "docs", label: "Guide", icon: "docs" }];
  const renderItem = (item) =>
    variant === "drawer" ? (
      <Btn
        key={item.page}
        go={item.page}
        kind={page === item.page ? "on" : ""}
        onClick={onPickClose}
      >
        <Icon name={item.icon} size={16} />
        {item.label}
        {item.badge === "unread" && unread > 0 ? <span className="pillnum">{unread}</span> : ""}
      </Btn>
    ) : (
      <NavItem
        key={item.page}
        item={item}
        active={page === item.page}
        unread={unread}
        onPick={(pg) => {
          onPick(pg);
          onPickClose && onPickClose();
        }}
      />
    );
  return (
    <>
      {groups.map((group) =>
        variant === "drawer" ? (
          <React.Fragment key={group.label}>
            <p className="menu-h">{group.label}</p>
            {group.items.map(renderItem)}
          </React.Fragment>
        ) : (
          <div key={group.label} className="side-group">
            <p className="menu-h">{group.label}</p>
            {group.items.map(renderItem)}
          </div>
        ),
      )}
      {ql && groups.length === 0 && variant === "side" && (
        <p className="side-empty">No section matches “{query}”</p>
      )}
      {variant === "drawer" && (
        <>
          <div className="sep" />
          <p className="menu-h">Reference</p>
          {reference.map(renderItem)}
          {["Terms", "Privacy", "Status"].map((label) => (
            <a
              key={label}
              className="btnlink"
              href={`/${String(label).toLowerCase()}`}
              onClick={onPickClose}
            >
              {label}
            </a>
          ))}
        </>
      )}
    </>
  );
}

function NavToggle({ open, onToggle }) {
  return (
    <button
      type="button"
      className="nav-btn"
      onClick={onToggle}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="sections-drawer"
      aria-label={open ? "Close sections menu" : "Open sections menu"}
      title="All sections"
    >
      <span />
      <span />
      <span />
    </button>
  );
}

function SectionsDrawer({ open, onClose, children }) {
  const startX = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.classList.add("nav-drawer-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("nav-drawer-open");
    };
  }, [open, onClose]);
  // Swipe left on the open drawer to dismiss it - the gesture an iPhone user
  // reaches for on a sheet. A drag of more than 56px, mostly horizontal, close
  // it; a vertical scroll inside the list is left alone.
  const onTouchStart = (e) => {
    const t = e.touches && e.touches[0];
    startX.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e) => {
    const start = startX.current;
    startX.current = null;
    if (!start || !open) return;
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = Math.abs(t.clientY - start.y);
    if (dx < -56 && dy < 60) onClose();
  };
  return (
    <>
      <div className={"nav-scrim" + (open ? " on" : "")} onClick={onClose} aria-hidden="true" />
      <aside
        id="sections-drawer"
        className={"nav-drawer" + (open ? " on" : "")}
        role="dialog"
        aria-modal="true"
        aria-label="All sections"
        aria-hidden={!open}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className="nav-drawer-head">
          <span className="nav-drawer-title">Sections</span>
          <button
            type="button"
            className="nav-drawer-close"
            onClick={onClose}
            aria-label="Close sections menu"
          >
            ×
          </button>
        </div>
        <div className="nav-drawer-body">{children}</div>
      </aside>
    </>
  );
}

/* The always-on sidebar (narrow screens hide it and use the drawer). Same
   grouping as the drawer, with the account chip pinned to the bottom. */
// The sidebar keeps a small filter box the way a dashboard sidebar does:
// typing filters the nav rows in place (no search page, no modal).
function SideNav({ unread, page, nav }) {
  const ctx = useApp();
  const user = ctx.user || {};
  const [q, setQ] = useState("");
  return (
    <aside className="side-nav" aria-label="Sections">
      <button type="button" className="side-logo" onClick={() => nav("dashboard")}>
        <img src="/logo.png" alt="" />
        <span>Mitigo</span>
      </button>
      <label className="side-find">
        <Icon name="search" size={15} />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find"
          aria-label="Find a section"
        />
      </label>
      <nav className="side-groups">
        <NavGroups query={q} page={page} unread={unread} onPick={nav} />
        <div className="side-group">
          <p className="menu-h">Reference</p>
          <NavItem
            item={{ page: "docs", label: "Guide", icon: "docs" }}
            active={page === "docs"}
            onPick={nav}
          />
          <a className="side-link" href="/terms">
            <Icon name="scroll" size={17} />
            <span className="side-label">Terms</span>
          </a>
          <a className="side-link" href="/privacy">
            <Icon name="lock" size={17} />
            <span className="side-label">Privacy</span>
          </a>
          <a className="side-link" href="/status">
            <Icon name="activity" size={17} />
            <span className="side-label">Status</span>
          </a>
        </div>
      </nav>
      <div className="side-foot">
        <button
          type="button"
          className="side-user"
          onClick={() => nav("profile")}
          title="Your profile"
        >
          <Avatar u={user} />
          <span className="side-user-txt">
            <b>{user.name || "Your account"}</b>
            <em>{user.org || user.jobRole || "Signed in"}</em>
          </span>
        </button>
      </div>
    </aside>
  );
}

function PublicHeader() {
  const ctx = useApp();
  const { nav, route } = ctx;
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    setDrawer(false);
  }, [route.page]);
  const closeDrawer = () => setDrawer(false);
  if (!["terms", "privacy", "status", "share"].includes(route.page)) return null;
  return (
    <header className="top">
      <div className="left">
        <NavToggle open={drawer} onToggle={() => setDrawer((o) => !o)} />
        <span className="logo" onClick={() => nav("landing")}>
          <img src="/logo.png" alt="" />
          Mitigo
        </span>
      </div>
      <div className="right">
        <a className="btnlink" href="/login">
          Sign in
        </a>
        <a className="btnlink cta" href="/login">
          Create account
        </a>
      </div>
      <SectionsDrawer open={drawer} onClose={closeDrawer}>
        <p className="menu-h">Explore</p>
        <a className="btnlink" href="/" onClick={closeDrawer}>
          Home
        </a>
        <a className="btnlink" href="/docs" onClick={closeDrawer}>
          Guide
        </a>
        <a className="btnlink" href="/terms" onClick={closeDrawer}>
          Terms
        </a>
        <a className="btnlink" href="/privacy" onClick={closeDrawer}>
          Privacy
        </a>
        <a className="btnlink" href="/status" onClick={closeDrawer}>
          Status
        </a>
        <div className="sep" />
        <p className="menu-h">Account</p>
        <a className="btnlink" href="/login" onClick={closeDrawer}>
          Sign in
        </a>
        <a className="btnlink cta" href="/login" onClick={closeDrawer}>
          Create account
        </a>
      </SectionsDrawer>
    </header>
  );
}

function Header() {
  const ctx = useApp();
  const { user, unread, nav, route } = ctx;
  const [open, setOpen] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [navQuery, setNavQuery] = useState("");
  useEffect(() => {
    setOpen(false);
    setDrawer(false);
    setNavQuery("");
  }, [route.page]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!e.target.closest("[data-account]")) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (["login", "auth"].includes(route.page)) return null;
  const closeDrawer = () => setDrawer(false);
  if (!user) return <PublicHeader />;
  if (!ctx.data) return null;
  return (
    <header className="top">
      <div className="left">
        <NavToggle open={drawer} onToggle={() => setDrawer((o) => !o)} />
        <span className="logo" onClick={() => nav("dashboard")}>
          <img src="/logo.png" alt="" />
          Mitigo
        </span>
      </div>
      <div className="right">
        <div className="head-search-wrap">
          <Icon name="search" size={15} className="head-search-ic" />
          <input
            className="head-search"
            placeholder="Search"
            aria-label="Search"
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target.value.trim()) {
                ctx.searchQ = e.target.value.trim();
                nav("search");
              }
            }}
          />
        </div>
        <Btn go="notifications" title="Inbox">
          <Icon name="inbox" size={15} />
          <span className="hide-sm">Inbox</span>
          {unread > 0 ? <span className="pillnum">{unread}</span> : ""}
        </Btn>
        <div data-account>
          <button
            style={{ padding: "4px 8px" }}
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label="Account menu"
          >
            <Avatar u={user} />
          </button>
          {open && (
            <div className="menu">
              <Btn go="profile">
                <Icon name="user" size={15} /> Profile
              </Btn>
              <Btn go="settings">
                <Icon name="settings" size={15} /> Settings
              </Btn>
              <Btn onClick={() => ctx.signOut()}>
                <Icon name="logout" size={15} /> Sign out
              </Btn>
            </div>
          )}
        </div>
      </div>
      <SectionsDrawer open={drawer} onClose={closeDrawer}>
        <label className="side-find drawer-find">
          <Icon name="search" size={15} />
          <input
            type="search"
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            placeholder="Find a section"
            aria-label="Find a section"
          />
        </label>
        <NavGroups
          query={navQuery}
          page={route.page}
          unread={unread}
          variant="drawer"
          onPick={nav}
          onPickClose={closeDrawer}
        />
      </SectionsDrawer>
    </header>
  );
}

function AnnouncementBar() {
  const ctx = useApp();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("mitigo-ann-dismissed") || "[]");
    } catch {
      return [];
    }
  });
  if (!ctx.user) return null;
  const items = (ctx.announcements || []).filter((a) => !dismissed.includes(a.id));
  if (!items.length) return null;
  const a = items[0];
  const dismiss = () => {
    const next = [...dismissed, a.id];
    setDismissed(next);
    try {
      localStorage.setItem("mitigo-ann-dismissed", JSON.stringify(next));
    } catch {}
  };
  return (
    <div
      role="status"
      style={{
        background:
          a.kind === "warn" ? "var(--red)" : a.kind === "ok" ? "var(--lime)" : "var(--pur)",
        color: "#fff",
        padding: "8px 16px",
        display: "flex",
        gap: 10,
        alignItems: "center",
        justifyContent: "space-between",
        fontSize: 13.5,
      }}
    >
      <span>
        {a.text}
        {a.projectId ? ` · ${ctx.projectOf(a.projectId)?.name || ""}` : ""}
      </span>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss announcement"
        style={{
          background: "transparent",
          border: "none",
          color: "inherit",
          cursor: "pointer",
          fontSize: 16,
          lineHeight: 1,
        }}
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

export function Shell() {
  const ctx = useApp();
  useEffect(() => {
    document.body.dataset.theme = ctx.themeResolved === "light" ? "light" : "dark";
  }, [ctx.themeResolved]);
  // The sidebar is the desktop navigation; the drawer is what a narrow screen
  // gets instead. Pages stay in the same place either way.
  const signedIn =
    !!(ctx.user && ctx.data) && !["login", "auth", "onboarding"].includes(ctx.route.page);
  // Migi rides in the bottom-right corner of every signed-in page, so the
  // assistant is one click away from wherever the reporter is working. The
  // public pages (landing, login, terms, privacy, status, share) keep their
  // own layout and no assistant.
  const [migiOpen, setMigiOpen] = useState(false);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setMigiOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // A panel left open on one page should not follow to the next one; the
  // bottom-right button is always there when it is wanted again.
  const page = ctx.route.page;
  useEffect(() => {
    setMigiOpen(false);
  }, [page]);
  return (
    <div id="root" className={signedIn ? "with-side" : ""}>
      <Header />
      <div className="shell-body">
        {signedIn ? <SideNav unread={ctx.unread} page={page} nav={ctx.nav} /> : null}
        <div className="shell-main">
          <AnnouncementBar />
          {/* Page kind rides on <main> so a page can style itself against the
              flat (non-boxed) default without every component knowing. The
              dashboard is the one page that keeps its boxed cards. */}
          <main className={"page-" + (page || "page")}>
            <Outlet />
          </main>
        </div>
      </div>
      {signedIn ? <MigiPanel open={migiOpen} onToggle={setMigiOpen} page={page} /> : null}
      <Toast />
    </div>
  );
}

export function AppGate() {
  const ctx = useApp();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { ready, user, bootError } = ctx;
  useEffect(() => {
    if (!ready || bootError || pathname === "/login") return;
    if (!user) router.navigate({ to: "/login", search: { next: pathname }, replace: true });
    else if (
      user.onboarded &&
      pathname === "/" &&
      user.prefs?.defaultPage &&
      user.prefs.defaultPage !== "dashboard"
    ) {
      try {
        if (!sessionStorage.getItem("mitigo-defaulted")) {
          sessionStorage.setItem("mitigo-defaulted", "1");
          router.navigate({ to: "/" + user.prefs.defaultPage, replace: true });
          return;
        }
      } catch {}
    } else if (!user.onboarded && pathname !== "/onboarding")
      router.navigate({ to: "/onboarding", replace: true });
    else if (user.onboarded && pathname === "/onboarding")
      router.navigate({ to: "/dashboard", replace: true });
  }, [ready, user, bootError, pathname]);
  if (bootError && !user) return <Retry note={bootError} onRetry={ctx.retry} />;
  if (!ready || !user || (!user.onboarded && pathname !== "/onboarding")) return <Skeleton />;
  return <Outlet />;
}
