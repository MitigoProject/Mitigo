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
      "Search",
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
});
