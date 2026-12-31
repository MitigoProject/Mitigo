import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { buildBundle, buildFile, redactDeep } from "@/mitigo/export.js";

vi.mock("pdfmake/build/pdfmake", () => ({
  default: {
    addVirtualFileSystem: () => {},
    createPdf: () => ({ getBlob: async () => new Uint8Array([37]) }),
  },
}));
vi.mock("pdfmake/build/vfs_fonts", () => ({ default: {} }));

const report = {
  id: "r1",
  refId: "MTG-0001",
  title: "SQLi",
  severity: "High",
  status: "Reported",
  comments: [],
  history: [],
  files: [],
};
const ctx = {
  user: { name: "Asha", email: "asha@example.com" },
  userByName: () => ({ name: "Asha", email: "asha@example.com" }),
  projectOf: () => ({ name: "Acme", description: "d" }),
  reportsIn: () => [report],
  assetsIn: () => [{ name: "API", creds: "TOPSECRET-PASSWORD" }],
  projectMembers: () => [],
  assetName: () => "API",
  rulesFor: () => ({ sla: { High: 7 }, admin: { archived: false, code: "ACME-2026-1" } }),
  roles: { p1: [{ id: "cr1", name: "Triage", perms: ["view", "comment"] }] },
  invites: [
    {
      id: "iv1",
      projectId: "p1",
      email: "b@example.com",
      role: "Viewer",
      status: "pending",
      expiresAt: "2027-01-01",
      invitedBy: "u1",
      token: "INVITE-SECRET-TOKEN",
    },
  ],
  notifications: [
    {
      id: "n1",
      userId: "u1",
      reportId: "r1",
      kind: "status",
      read: false,
      at: "2026-01-01",
      text: "hi",
    },
  ],
  apiKeys: [
    {
      id: "k1",
      projectId: "p1",
      name: "ci",
      prefix: "mtg_abc123",
      createdAt: "2026-01-01",
      token_hash: "KEY-HASH-SECRET",
    },
  ],
  webhooks: [{ id: "w1", projectId: "p1", url: "https://hooks.example.com/x", events: "closure" }],
  audit: [
    {
      id: "a1",
      projectId: "p1",
      at: "2026-01-02",
      who: "u1",
      action: "Created report",
      item: "MTG-0001",
    },
  ],
  data: { projects: [{ id: "p1", creds: "TOPSECRET-PASSWORD", token: "INVITE-SECRET-TOKEN" }] },
};
const bundle = buildBundle(ctx as never, { projectIds: ["p1"] });

describe("export everything", () => {
  it("packs logs, state snapshot, manifest and readme into the ZIP", async () => {
    const out = await buildFile("zip", bundle, async () => new Uint8Array([104, 105]));
    const names = Object.keys(unzipSync(out as Uint8Array));
    for (const name of [
      "logs/audit-log.json",
      "logs/audit-log.csv",
      "backup/state.json",
      "manifest.json",
      "README.txt",
    ]) {
      expect(names, name).toContain(name);
    }
    const all = Object.values(unzipSync(out as Uint8Array))
      .map((f) => strFromU8(f))
      .join("");
    expect(all).toContain("Created report");
    expect(all).toContain("ACME-2026-1");
    expect(all).toContain("Triage");
    expect(all).toContain("b@example.com");
  });

  it("never leaks credentials, invite tokens or key hashes into any file", async () => {
    for (const format of ["zip", "json", "xlsx", "csv"]) {
      const out = await buildFile(format, bundle, async () => new Uint8Array([104, 105]));
      const all =
        typeof out === "string"
          ? out
          : Object.values(unzipSync(out as Uint8Array))
              .map((f) => strFromU8(f))
              .join("");
      expect(all, format).not.toContain("TOPSECRET");
      expect(all, format).not.toContain("INVITE-SECRET");
      expect(all, format).not.toContain("KEY-HASH-SECRET");
    }
  });

  it("redacts secret-shaped keys at any depth", () => {
    expect(redactDeep({ a: { creds: "x", keep: 1 }, list: [{ token: "y", ok: true }] })).toEqual({
      a: { keep: 1 },
      list: [{ ok: true }],
    });
  });
});
