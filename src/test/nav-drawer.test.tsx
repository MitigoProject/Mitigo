import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

const nav = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  Outlet: () => <div data-testid="outlet" />,
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: ({ select }) => select({ location: { pathname: "/dashboard" } }),
}));
vi.mock("../mitigo/store.jsx", () => ({
  useApp: () => ({
    user: { id: "u1", name: "Test", onboarded: true, prefs: {} },
    data: {
      projects: [],
      reports: [],
      assets: [],
      members: [],
      invites: [],
      audit: [],
      roles: {},
      notifications: [],
      watchedIds: [],
      apiKeys: [],
      webhooks: [],
      organizations: [],
      announcements: [],
      watchedProjectIds: [],
    },
    unread: 0,
    nav,
    theme: "Dark",
    route: { page: "dashboard", param: "" },
    toast: null,
    projects: [],
    reports: [],
    assets: [],
    members: [],
    invites: [],
    audit: [],
    roles: {},
    notifications: [],
    watchedIds: [],
    apiKeys: [],
    webhooks: [],
    organizations: [],
    announcements: [],
    watchedProjectIds: [],
  }),
}));
vi.mock("../mitigo/auth-ui.jsx", () => ({ Skeleton: () => null, Retry: () => null }));

import { Shell } from "../mitigo/shell.jsx";

describe("left sections drawer", () => {
  it("uses a 3-line hamburger that slides the drawer in and lists every section", () => {
    render(<Shell />);
    const toggle = screen.getByRole("button", { name: /Open sections menu/i });
    expect(toggle.className).toContain("nav-btn");
    expect(toggle.querySelectorAll("span")).toHaveLength(3);

    const drawer = document.getElementById("sections-drawer");
    expect(drawer.className).toContain("nav-drawer");
    expect(drawer.className).not.toContain("on");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("sections-drawer").className).toContain("on");
    const text = document.getElementById("sections-drawer").textContent;
    for (const label of [
      "Dashboard",
      "Reports",
      "Projects",
      "Assets",
      "Analytics",
      "People",
      "Notifications",
      "Audit log",
      "Settings",
      "Profile",
      "API & health",
      "Guide",
    ]) {
      expect(text).toContain(label);
    }
  });

  it("closes on Escape and when clicking the scrim", () => {
    render(<Shell />);
    const toggle = screen.getByRole("button", { name: /Open sections menu/i });
    fireEvent.click(toggle);
    expect(document.getElementById("sections-drawer").className).toContain("on");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.getElementById("sections-drawer").className).not.toContain("on");

    fireEvent.click(screen.getByRole("button", { name: /Open sections menu/i }));
    expect(document.getElementById("sections-drawer").className).toContain("on");
    fireEvent.click(document.querySelector(".nav-scrim"));
    expect(document.getElementById("sections-drawer").className).not.toContain("on");
  });

  it("gives the drawer its own Find box that filters the section list", () => {
    render(<Shell />);
    fireEvent.click(screen.getByRole("button", { name: /Open sections menu/i }));
    const drawer = document.getElementById("sections-drawer");
    expect(drawer.querySelector(".drawer-find")).toBeTruthy();
    const input = drawer.querySelector('input[aria-label="Find a section"]');
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { value: "audit" } });
    const text = drawer.textContent || "";
    expect(text).toContain("Audit log");
    expect(text).not.toContain("Dashboard");
    // The sidebar filter keeps its own separate query.
    const sidebar = document.querySelector(".side-nav .side-find input");
    expect(sidebar).toBeTruthy();
  });

  it("closes when the drawer is swiped left", () => {
    render(<Shell />);
    fireEvent.click(screen.getByRole("button", { name: /Open sections menu/i }));
    const drawer = document.getElementById("sections-drawer")!;
    expect(drawer.className).toContain("on");
    fireEvent.touchStart(drawer, { touches: [{ clientX: 260, clientY: 200 }] });
    fireEvent.touchEnd(drawer, { changedTouches: [{ clientX: 140, clientY: 210 }] });
    expect(drawer.className).not.toContain("on");
  });

  it("does not close on a mostly vertical scroll inside the list", () => {
    render(<Shell />);
    fireEvent.click(screen.getByRole("button", { name: /Open sections menu/i }));
    const drawer = document.getElementById("sections-drawer")!;
    fireEvent.touchStart(drawer, { touches: [{ clientX: 260, clientY: 200 }] });
    fireEvent.touchEnd(drawer, { changedTouches: [{ clientX: 250, clientY: 320 }] });
    expect(drawer.className).toContain("on");
  });

  it("renders the section list from one shared component in both surfaces", () => {
    render(<Shell />);
    // Both the sidebar and the drawer expose the same Workspace/Team/Account groups.
    const sideGroups = document.querySelectorAll(".side-nav .side-group").length;
    expect(sideGroups).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Open sections menu/i }));
    const drawer = document.getElementById("sections-drawer");
    for (const label of ["Workspace", "Team", "Account", "Reference"]) {
      expect(drawer.textContent).toContain(label);
    }
  });
});
