// Guards the parts of the setup that still ship in the repo:
//  * supabase/schema.sql must be the exact concatenation of the migrations.
//  * the migrations must not index/order columns that do not exist.
//  * the build targets stay off the deleted public-hosting scaffolding.
//
// Local-first: the site is run locally (and against your own Supabase project);
// the old Vercel / Render / Firebase / Docker deploy targets were removed.
import { readFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSchemaSql } from "../../scripts/build-schema-sql.mjs";

const ROOT = process.cwd();

describe("database schema", () => {
  it("supabase/schema.sql is exactly the concatenation of the migrations", async () => {
    const built = await buildSchemaSql();
    const onDisk = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    expect(onDisk).toBe(built);
  });

  it("migrations never reference columns the schema does not create", async () => {
    const dir = resolve(ROOT, "drizzle", "migrations");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const all = (await Promise.all(files.map((f) => readFile(resolve(dir, f), "utf8")))).join("\n");
    // `at` only exists on report_history, login_events, health_probes and
    // webhook_deliveries; audit/report_versions use created_at.
    expect(all).not.toMatch(/on public\.audit \([^)]*\bat\b/);
    expect(all).not.toMatch(/on public\.report_versions \([^)]*\bat\b/);
    expect(all).toContain(
      "report_versions_report_idx on public.report_versions (report_id, created_at desc)",
    );
    expect(all).toContain(
      "audit_project_created_idx on public.audit (project_id, created_at desc)",
    );
  });

  it("fixes the three columns the API reads and writes", async () => {
    const sql = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    for (const [table, col] of [
      ["reports", "comments_disabled"],
      ["assets", "owner_name"],
      ["assets", "credentials_enc"],
    ]) {
      expect(sql).toMatch(
        new RegExp(`alter table public\\.${table} add column if not exists ${col}\\b`),
      );
    }
  });
});

// The old alternate deploy targets were removed; the one hosting file that
// remains is vercel.json, and it holds a WAF rule only (no builds, routes to
// functions, or env values). Guard against the rest creeping back in and
// against vercel.json growing into a deploy config.
describe("local-first repo (no public deploy scaffolding)", () => {
  it("the removed deploy targets stay removed", async () => {
    const { existsSync } = await import("node:fs");
    for (const file of [
      "render.yaml",
      "apphosting.yaml",
      "firebase.json",
      ".firebaserc",
      "Dockerfile",
      "docker-compose.yml",
      "vite.config.docker.ts",
      "firebase-app",
    ]) {
      expect(existsSync(resolve(ROOT, file)), file).toBe(false);
    }
  });

  it("vercel.json carries only the signup WAF rule, never a deploy config", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "vercel.json"), "utf8"));
    // vercel.json supports only deny and challenge in a WAF route.
    expect(Object.keys(cfg).sort()).toEqual(["$schema", "routes"]);
    expect(Array.isArray(cfg.routes)).toBe(true);
    expect(cfg.routes.length).toBeGreaterThanOrEqual(1);
    for (const r of cfg.routes) {
      expect(r.src).toBe("/api/auth/signup-check");
      expect(["deny", "challenge"]).toContain(r.mitigate?.action);
      // the bot match is on the user-agent header, and it must not be a
      // catch-all: a bare { type: "header", key: "user-agent" } with no value
      // would deny every browser on the signup door.
      const has = Array.isArray(r.has) ? r.has : [];
      expect(has.some((h: any) => h.type === "header" && h.key === "user-agent" && h.value)).toBe(
        true,
      );
    }
    // no deploy knobs in the file
    for (const banned of ["builds", "functions", "env", "rewrites", "redirects", "headers"]) {
      expect(cfg[banned], banned).toBeUndefined();
    }
  });

  it("package.json has no Docker build target and no remote deploy scripts", async () => {
    const pkg = JSON.parse(await readFile(resolve(ROOT, "package.json"), "utf8"));
    const scripts = JSON.stringify(pkg.scripts);
    for (const gone of ["build:docker", "go-live", "qa:http"]) {
      expect(scripts).not.toContain(gone);
    }
    for (const keep of ["dev", "build", "test", "lint"]) {
      expect(pkg.scripts[keep]).toBeTruthy();
    }
  });
});
