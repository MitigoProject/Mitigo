import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })) as any;
}

import { StorageCard, fmtBytes } from "../mitigo/StorageCard.jsx";

// A minimal context: the card only reads projects, reports, data.storage and
// reportsIn, and renders BackupConnectionsCard behind a button.
vi.mock("../mitigo/store.jsx", () => ({
  useApp: () => ({
    user: { id: "u1", prefs: {} },
    projects: [
      { id: "p1", name: "Acme" },
      { id: "p2", name: "Beta" },
    ],
    reports: [],
    reportsIn: (pid: string) =>
      pid === "p1"
        ? [
            {
              id: "r1",
              ref: "ACME-1",
              title: "SQL injection",
              files: [
                { id: "f1", name: "poc.png", size: 1_500_000 },
                { id: "f2", name: "burp.xml", size: 500_000 },
              ],
            },
          ]
        : [],
    data: {
      storage: {
        byProject: {
          p1: { bytes: 2_000_000, quotaMb: 25, maxFileSizeMb: 25 },
          p2: { bytes: 0, quotaMb: 0, maxFileSizeMb: 10 },
        },
        totalBytes: 2_000_000,
      },
    },
    can: () => true,
    nav: vi.fn(),
  }),
}));
vi.mock("../mitigo/advanced.jsx", () => ({
  BackupConnectionsCard: () => <div>backup connections</div>,
}));

describe("StorageCard", () => {
  afterEach(() => cleanup());

  it("formats byte counts for humans", () => {
    expect(fmtBytes(0)).toBe("0 B");
    expect(fmtBytes(512)).toBe("512 B");
    expect(fmtBytes(2048)).toBe("2.0 KB");
    expect(fmtBytes(2_000_000)).toBe("1.9 MB");
    expect(fmtBytes(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });

  it("shows a folder row per project with usage and quota", async () => {
    render(<StorageCard />);
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    // p1: 2,000,000 bytes against a 25 MB quota
    expect(screen.getByText(/1\.9 MB \/ 25 MB/)).toBeTruthy();
    expect(screen.getByText("8%")).toBeTruthy();
    // p2: no quota set
    expect(screen.getByText(/0 B \/ no quota set/)).toBeTruthy();
  });

  it("totals used bytes, project count and projects with a quota", () => {
    render(<StorageCard />);
    expect(screen.getByText("Used across your projects")).toBeTruthy();
    expect(screen.getByText("1/2")).toBeTruthy();
  });

  it("opens a folder to list findings and attachment sizes", async () => {
    render(<StorageCard />);
    fireEvent.click(screen.getByText("Acme").closest("button")!);
    await waitFor(() => expect(screen.getByText(/SQL injection/)).toBeTruthy());
    expect(screen.getByText("poc.png")).toBeTruthy();
    expect(screen.getByText("burp.xml")).toBeTruthy();
    expect(screen.getByText(/Per-file limit 25 MB, project quota 25 MB/)).toBeTruthy();
  });

  it("reveals the cloud storage setup only after the button is pressed", () => {
    render(<StorageCard />);
    expect(screen.queryByText("backup connections")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Set up cloud storage/ }));
    expect(screen.getByText("backup connections")).toBeTruthy();
  });

  it("offers S3, WebDAV and HTTPS destinations", () => {
    render(<StorageCard />);
    const opts = [...document.querySelectorAll(".st-cloud-opt b")].map(
      (el) => el.textContent || "",
    );
    expect(opts.some((t) => /S3 bucket/.test(t))).toBe(true);
    expect(opts.some((t) => /WebDAV folder/.test(t))).toBe(true);
    expect(opts.some((t) => /HTTPS endpoint/.test(t))).toBe(true);
  });
});
