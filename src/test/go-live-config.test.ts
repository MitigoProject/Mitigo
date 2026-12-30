// Guards the production deployment wiring that took the site down before:
//  * firebase.json must use the real Hosting key ("public"), not "publicDir".
//  * the Nitro build must be able to target Firebase App Hosting via NITRO_PRESET.
//  * supabase/schema.sql must be the exact concatenation of the migrations.
//  * the migrations must not index/order columns that do not exist.
import { readFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSchemaSql } from "../../scripts/build-schema-sql.mjs";

const ROOT = process.cwd();

describe("Firebase deployment configuration", () => {
  it("firebase.json uses the real firebase-tools keys", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "firebase.json"), "utf8"));
    const hosting = Array.isArray(cfg.hosting) ? cfg.hosting[0] : cfg.hosting;
    expect(hosting.public).toBe("firebase-app/dist");
    expect(hosting.publicDir).toBeUndefined();
    expect(hosting.rewrites?.[0]).toEqual({ source: "**", destination: "/index.html" });
  });

  it("apphosting.yaml points at the production Supabase project", async () => {
    const yaml = await readFile(resolve(ROOT, "apphosting.yaml"), "utf8");
    expect(yaml).toContain("VITE_SUPABASE_URL");
    expect(yaml).toContain("https://jskzfuypxjoxidxigdjq.supabase.co");
    expect(yaml).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(yaml).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(yaml).toContain("MITIGO_ENCRYPTION_KEY");
    // never commit a service-role / secret key value
    expect(yaml).not.toMatch(/sb_secret_/);
  });

  it("the production build can target Firebase App Hosting via NITRO_PRESET", async () => {
    const vite = await readFile(resolve(ROOT, "vite.config.ts"), "utf8");
    expect(vite).toContain("NITRO_PRESET");
    expect(vite).toContain("cloudflare-module");
  });
});

describe("database schema", () => {
  it("supabase/schema.sql is exactly the concatenation of the migrations", async () => {
    const built = await buildSchemaSql();
    const onDisk = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    expect(onDisk).toBe(built);
  });

  it("migrations never reference columns the schema does not create", async () => {
    const dir = resolve(ROOT, "drizzle", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const all = (
      await Promise.all(files.map((f) => readFile(resolve(dir, f), "utf8")))
    ).join("\n");
    // `at` only exists on report_history, login_events, health_probes and
    // webhook_deliveries; audit/report_versions use created_at.
    expect(all).not.toMatch(/on public\.audit \([^)]*\bat\b/);
    expect(all).not.toMatch(/on public\.report_versions \([^)]*\bat\b/);
    expect(all).toContain("report_versions_report_idx on public.report_versions (report_id, created_at desc)");
    expect(all).toContain("audit_project_created_idx on public.audit (project_id, created_at desc)");
  });

  it("fixes the three columns the API reads and writes", async () => {
    const sql = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    for (const [table, col] of [
      ["reports", "comments_disabled"],
      ["assets", "owner_name"],
      ["assets", "credentials_enc"],
    ]) {
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} add column if not exists ${col}\\b`));
    }
  });
});
