import React, { useEffect, useState } from "react";
import { Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { useApp } from "./store.jsx";
import { Toast, Btn, Avatar } from "./comps.jsx";
import { Skeleton, Retry } from "./auth-ui.jsx";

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

function Header() {
  const ctx = useApp();
  const { user, unread, nav, route } = ctx;
  const [open, setOpen] = useState(false);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    setOpen(false);
    setDrawer(false);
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
  const on = (p) => (route.page === p ? "on" : "");
  const closeDrawer = () => setDrawer(false);
  if (!user) {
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
        <Btn go="notifications" title="Inbox">
          Inbox{unread > 0 ? <span className="pillnum">{unread}</span> : ""}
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
              <Btn go="profile">Profile</Btn>
              <Btn onClick={() => ctx.signOut()}>Sign out</Btn>
            </div>
          )}
        </div>
      </div>
      <SectionsDrawer open={drawer} onClose={closeDrawer}>
        <p className="menu-h">Workspace</p>
        <Btn go="dashboard" kind={on("dashboard")}>
          Dashboard
        </Btn>
        <Btn go="reports" kind={on("reports")}>
          Reports
        </Btn>
        <Btn go="projects" kind={on("projects")}>
          Projects
        </Btn>
        <Btn go="assets" kind={on("assets")}>
          Assets
        </Btn>
        <Btn go="analytics" kind={on("analytics")}>
          Analytics
        </Btn>
        <p className="menu-h">Team</p>
        <Btn go="members" kind={on("members")}>
          People
        </Btn>
        <Btn go="notifications" kind={on("notifications")}>
          Notifications{unread > 0 ? <span className="pillnum">{unread}</span> : ""}
        </Btn>
        <Btn go="audit" kind={on("audit")}>
          Audit log
        </Btn>
        <Btn go="search" kind={on("search")}>
          Search
        </Btn>
        <p className="menu-h">Account</p>
        <Btn go="settings" kind={on("settings")}>
          Settings
        </Btn>
        <Btn go="profile" kind={on("profile")}>
          Profile
        </Btn>
        <Btn go="explore" kind={on("explore")}>
          Explore
        </Btn>
        <Btn go="api-center" kind={on("api-center")}>
          API &amp; health
        </Btn>
        <div className="sep" />
        <Btn go="docs" kind={on("docs")}>
          Guide
        </Btn>
        <a className="btnlink" href="/terms" onClick={closeDrawer}>
          Terms
        </a>
        <a className="btnlink" href="/privacy" onClick={closeDrawer}>
          Privacy
        </a>
        <a className="btnlink" href="/status" onClick={closeDrawer}>
          Status
        </a>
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
        ×
      </button>
    </div>
  );
}

export function Shell() {
  const ctx = useApp();
  useEffect(() => {
    document.body.dataset.theme = ctx.themeResolved === "light" ? "light" : "dark";
  }, [ctx.themeResolved]);
  return (
    <div id="root">
      <Header />
      <AnnouncementBar />
      <main>
        <Outlet />
      </main>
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
