import { describe, expect, it } from "vitest";

import { BUILTIN_ROLES, PERMS, PERM_LABELS, ROLE_PERMS } from "@/mitigo/roles.js";

describe("built-in roles", () => {
  it("has the expanded role set in picker order", () => {
    expect(BUILTIN_ROLES.map((r) => r.name)).toEqual([
      "Owner",
      "Project Manager",
      "Security Lead",
      "Pentester",
      "QA / Retester",
      "Developer",
      "DevOps",
      "Auditor",
      "Client",
      "Viewer",
    ]);
  });

  it("gives Owner everything, and only Owner delete_report", () => {
    expect(ROLE_PERMS.Owner).toEqual(PERMS);
    expect(ROLE_PERMS["Project Manager"]).not.toContain("delete_report");
    expect(ROLE_PERMS["Project Manager"]).toContain("manage_settings");
    expect(ROLE_PERMS["Project Manager"]).toContain("manage_integrations");
  });

  it("keeps narrow roles narrow", () => {
    expect(ROLE_PERMS.Auditor.sort()).toEqual(["export", "view", "view_audit"]);
    expect(ROLE_PERMS.Developer.sort()).toEqual(["change_status", "comment", "view"]);
    expect(ROLE_PERMS.Viewer).toEqual(["view"]);
    expect(ROLE_PERMS["QA / Retester"]).toContain("retest");
    expect(ROLE_PERMS.DevOps).toContain("manage_integrations");
    expect(ROLE_PERMS.DevOps).not.toContain("manage_members");
  });

  it("labels every permission exactly once, with no duplicates anywhere", () => {
    expect(Object.keys(PERM_LABELS).sort()).toEqual([...PERMS].sort());
    for (const role of BUILTIN_ROLES) {
      expect(role.perms).toContain("view");
      expect(new Set(role.perms).size).toBe(role.perms.length);
      expect(role.perms.every((p) => PERMS.includes(p))).toBe(true);
    }
  });
});
