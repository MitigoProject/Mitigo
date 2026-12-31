export const PERMS = [
  "view",
  "create_report",
  "edit_report",
  "assign",
  "comment",
  "change_status",
  "retest",
  "approve_closure",
  "delete_report",
  "manage_assets",
  "manage_members",
  "manage_settings",
  "manage_integrations",
  "edit_rules",
  "export",
  "view_audit",
];

export const PERM_LABELS = {
  view: "View project",
  create_report: "Create report",
  edit_report: "Edit report",
  assign: "Assign findings",
  comment: "Comment and upload files",
  change_status: "Change status (fix, apply for closure)",
  retest: "Record retest results",
  approve_closure: "Approve closure",
  delete_report: "Delete reports",
  manage_assets: "Manage assets",
  manage_members: "Manage members and roles",
  manage_settings: "Change project settings",
  manage_integrations: "Manage API keys, webhooks and backups",
  edit_rules: "Edit workflow rules",
  export: "Export reports and logs",
  view_audit: "View the full audit log",
};

const ALL = [...PERMS];
const WITHOUT = (...drop) => PERMS.filter((p) => !drop.includes(p));

export const BUILTIN_ROLES = [
  {
    name: "Owner",
    desc: "Full control of the project, including deleting reports and transferring ownership.",
    perms: ALL,
  },
  {
    name: "Project Manager",
    desc: "Runs the project day to day: members, rules, settings, approvals, exports and backups.",
    perms: WITHOUT("delete_report"),
  },
  {
    name: "Security Lead",
    desc: "Senior security oversight: triage, approvals, rules and audit, without member administration.",
    perms: [
      "view",
      "create_report",
      "edit_report",
      "assign",
      "comment",
      "change_status",
      "retest",
      "approve_closure",
      "manage_assets",
      "manage_settings",
      "edit_rules",
      "export",
      "view_audit",
    ],
  },
  {
    name: "Pentester",
    desc: "Finds, reports, retests and exports findings.",
    perms: [
      "view",
      "create_report",
      "edit_report",
      "assign",
      "comment",
      "change_status",
      "retest",
      "export",
    ],
  },
  {
    name: "QA / Retester",
    desc: "Verifies fixes, records retest evidence and follows findings to closure.",
    perms: ["view", "edit_report", "comment", "change_status", "retest", "export"],
  },
  {
    name: "Developer",
    desc: "Fixes assigned findings, marks them fixed and follows the conversation.",
    perms: ["view", "comment", "change_status"],
  },
  {
    name: "DevOps",
    desc: "Fixes findings and manages integrations: API keys, webhooks and backup destinations.",
    perms: ["view", "comment", "change_status", "manage_integrations"],
  },
  {
    name: "Auditor",
    desc: "Read-only compliance access, including the full audit log and exports.",
    perms: ["view", "export", "view_audit"],
  },
  {
    name: "Client",
    desc: "Follows findings, asks questions and exports reports. Cannot change anything technical.",
    perms: ["view", "comment", "export"],
  },
  {
    name: "Viewer",
    desc: "Can look at the project. Nothing else.",
    perms: ["view"],
  },
];

export const ROLE_PERMS = Object.fromEntries(BUILTIN_ROLES.map((r) => [r.name, r.perms]));

export const ROLE_DESCS = Object.fromEntries(BUILTIN_ROLES.map((r) => [r.name, r.desc]));

export const MANAGER_ROLES = BUILTIN_ROLES.filter((r) => r.perms.includes("manage_members")).map(
  (r) => r.name,
);
