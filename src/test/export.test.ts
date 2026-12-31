import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { buildBundle, buildFile } from "@/mitigo/export.js";

// PDF drawing needs a real browser; it is checked there instead.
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
  title: '=HYPERLINK("x")',
  severity: "High",
  status: "Reported",
  poc: "<script>alert(1)</script>",
  comments: [],
  history: [],
  files: [{ id: "f1", name: "../proof.txt", size: 5 }],
};
const ctx = {
  userByName: () => ({ name: "Asha", email: "asha@example.com" }),
  projectOf: () => ({ name: "Acme" }),
  reportsIn: () => [report],
  assetsIn: () => [{ name: "API", creds: "TOPSECRET-PASSWORD" }],
  projectMembers: () => [],
  assetName: () => "API",
};
const bundle = buildBundle(ctx, { projectIds: ["p1"] });
const text = async (format: string) => {
  const out = await buildFile(format, bundle, async () => new Uint8Array([104, 105]));
  if (typeof out === "string") return out;
  return Object.values(unzipSync(out as Uint8Array))
    .map((f) => strFromU8(f))
    .join("");
};

describe("report downloads", () => {
  it("include the finding and never the asset login notes", async () => {
    for (const format of ["xlsx", "docx", "csv", "json", "xml", "html", "md", "zip"]) {
      const out = await text(format);
      expect(out, format).toContain("MTG-0001");
      expect(out, format).not.toContain("TOPSECRET");
    }
  });

  it("do not let report text run as a formula or a script", async () => {
    expect(await text("csv")).toContain("\"'=HYPERLINK");
    expect(await text("html")).not.toContain("<script>");
  });

  it("keep attachment names inside the zip folder", async () => {
    const out = await buildFile("zip", { ...bundle }, async () => new Uint8Array([1])).catch(
      (e: Error) => e,
    );
    const names = Object.keys(unzipSync(out as Uint8Array));
    expect(names.some((n) => n.startsWith("attachments/Acme/MTG-0001/"))).toBe(true);
    expect(names.some((n) => n.includes("../"))).toBe(false);
  });
});
