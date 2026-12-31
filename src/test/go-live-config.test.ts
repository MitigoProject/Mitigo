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
    // missing hashed assets must 404, not be answered with index.html
    expect(hosting.rewrites[0]).toEqual({ source: "/assets/**", destination: "/__missing__" });
    expect(hosting.rewrites).toContainEqual({ source: "**", destination: "/index.html" });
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

// The free (Spark, no card) Firebase path is the static Firestore SPA in
// firebase-app/. App Hosting/Cloud Run/Cloud Functions need Blaze, so the SPA
// must stay config-free and carry its own composite index.
describe("free Spark deploy path (firebase-app)", () => {
  it("firebase.json wires the Firestore rules and indexes from firebase-app", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "firebase.json"), "utf8"));
    expect(cfg.hosting.public).toBe("firebase-app/dist");
    expect(cfg.firestore.rules).toBe("firebase-app/firestore.rules");
    expect(cfg.firestore.indexes).toBe("firebase-app/firestore.indexes.json");
  });

  it("firestore.indexes.json declares the composite index the dashboard query needs", async () => {
    const idx = JSON.parse(
      await readFile(resolve(ROOT, "firebase-app", "firestore.indexes.json"), "utf8"),
    );
    const projects = idx.indexes.find((i) => i.collectionGroup === "projects");
    expect(projects).toBeTruthy();
    expect(projects.fields).toEqual([
      { fieldPath: "memberIds", arrayConfig: "CONTAINS" },
      { fieldPath: "createdAt", order: "DESCENDING" },
    ]);
    // every composite index must line up with a query the SPA actually runs
    const dash = await readFile(resolve(ROOT, "firebase-app", "src", "Dashboard.jsx"), "utf8");
    expect(dash).toContain("where('memberIds', 'array-contains', user.uid)");
    expect(dash).toContain("orderBy('createdAt', 'desc')");
  });

  it("the dashboard never issues an `in` query over >10 projects (rules allow 10 get() per query)", async () => {
    const dash = await readFile(resolve(ROOT, "firebase-app", "src", "Dashboard.jsx"), "utf8");
    // the reports rule resolves membership via get(projects/<pid>); Firestore
    // caps document-access calls at 10 per query, so `in` over up to 30 ids
    // would be permission-denied. One `==` listener per project costs one get().
    expect(dash).not.toMatch(/where\(\s*'projectId'\s*,\s*'in'/);
    expect(dash).toMatch(/where\('projectId', '==', pid\)/);
  });

  it("the SPA auto-detects its web config from Hosting's reserved init.json", async () => {
    const fb = await readFile(resolve(ROOT, "firebase-app", "src", "firebase.js"), "utf8");
    expect(fb).toContain("/__/firebase/init.json");
    // no hard-coded project credentials in source
    expect(fb).not.toMatch(/AIza[0-9A-Za-z_-]{30,}/);
    // and it must not initialize Auth/Firestore without a config
    expect(fb).toContain("configured ? initializeApp");
  });

  it("the free SPA has a password-reset flow (free on Spark: 150 emails/day)", async () => {
    const login = await readFile(resolve(ROOT, "firebase-app", "src", "Login.jsx"), "utf8");
    expect(login).toContain("sendPasswordResetEmail");
    expect(login).toContain("Forgot password?");
    // reset mode must not ask for a password, it only needs the email
    expect(login).toMatch(/mode !== 'reset' && \(/);
  });

  it("the whole free deploy is one documented command", async () => {
    const readme = await readFile(resolve(ROOT, "firebase-app", "README.md"), "utf8");
    expect(readme).toContain(
      "firebase deploy --only hosting,firestore:rules,firestore:indexes",
    );
    expect(readme).toContain("/__/firebase/init.json");
  });
});

describe("Firebase Hosting caching (blank-page guard)", () => {
  it("index.html is never cached long, hashed assets stay immutable", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "firebase.json"), "utf8"));
    const headers = cfg.hosting.headers as Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    const find = (source: string) => headers.find((h) => h.source === source);
    expect(find("**")?.headers).toContainEqual({ key: "Cache-Control", value: "no-cache" });
    expect(find("**/*.@(js|css)")?.headers).toContainEqual({
      key: "Cache-Control",
      value: "public, max-age=31536000, immutable",
    });
    // the immutable rule must come after the no-cache rule so assets still win
    const order = headers.map((h) => h.source);
    expect(order.indexOf("**")).toBeLessThan(order.indexOf("**/*.@(js|css)"));
  });
});

// The Render blueprint must prompt for every env var the server actually
// reads, or the free deploy boots into guest-only mode and gated routes 500.
describe("Render blueprint (free UAT, real app)", () => {
  it("render.yaml declares every env var the server requires", async () => {
    const yaml = await readFile(resolve(ROOT, "render.yaml"), "utf8");
    for (const key of [
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY", // auth-middleware.ts throws without it
      "SUPABASE_SERVICE_ROLE_KEY",
      "MITIGO_ENCRYPTION_KEY",
      "VITE_SUPABASE_URL",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_SUPABASE_PROJECT_ID",
    ]) {
      expect(yaml).toMatch(new RegExp(`key:\\s+${key}\\b`));
    }
    // never commit a key value into the blueprint
    expect(yaml).not.toMatch(/sb_secret_|sb_publishable_|eyJ/);
  });

  it("the blueprint targets the real app (Docker), not the Spark SPA", async () => {
    const yaml = await readFile(resolve(ROOT, "render.yaml"), "utf8");
    expect(yaml).toContain("runtime: docker");
    expect(yaml).toContain("dockerfilePath: ./Dockerfile");
    expect(yaml).toContain("plan: free");
    expect(yaml).toContain("healthCheckPath: /api/public/health");
  });
});

// Vercel hosts the real app (SSR + /api/*) as one function. vercel.json must
// point Vercel at Nitro's Output API v3 build, or the deploy 404s.
describe("Vercel deploy config", () => {
  it("vercel.json builds with the vercel Nitro preset and serves .vercel/output", async () => {
    const cfg = JSON.parse(await readFile(resolve(ROOT, "vercel.json"), "utf8"));
    expect(cfg.buildCommand).toContain("NITRO_PRESET=vercel");
    expect(cfg.outputDirectory).toBe(".vercel/output");
    expect(cfg.framework).toBe(null);
  });

  it("the vercel preset exists in the installed Nitro", async () => {
    const { existsSync } = await import("node:fs");
    expect(existsSync(resolve(ROOT, "node_modules", "nitro", "dist", "presets", "vercel"))).toBe(true);
  });

  it("the Vercel guide documents the Hobby non-commercial term", async () => {
    const doc = await readFile(resolve(ROOT, "docs", "VERCEL.md"), "utf8");
    expect(doc).toContain("non-commercial");
    expect(doc).toContain("VITE_SUPABASE_URL");
  });
});

// The live deployments are kept fresh by two scheduled workflows. GitHub
// Actions does not honour an every-minute cron, so both use the tightest cron
// it supports and do the minute-by-minute work inside the job.
describe("live deployment refresh workflows", () => {
  it("keep-uat-awake pings the UAT health endpoint on the tightest cron, once a minute inside the job", async () => {
    const yaml = await readFile(resolve(ROOT, ".github", "workflows", "keep-uat-awake.yml"), "utf8");
    expect(yaml).toContain('cron: "*/5 * * * *"');
    expect(yaml).toContain("/api/public/health");
    expect(yaml).toContain("for minute in 1 2 3 4 5");
    // pings are spaced a full 60s apart regardless of how long each took
    expect(yaml).toContain("left=$(( 60 - waited ))")
    expect(yaml).not.toContain("*/10");
  });

  it("refresh-live checks and redeploys every deployment once a minute", async () => {
    const wf = await readFile(resolve(ROOT, ".github", "workflows", "refresh-live.yml"), "utf8");
    expect(wf).toContain('cron: "*/5 * * * *"');
    expect(wf).toContain("refresh-live.sh");
    expect(wf).toContain("VERCEL_TOKEN");
    const sh = await readFile(resolve(ROOT, ".github", "scripts", "refresh-live.sh"), "utf8");
    expect(sh).toContain("api.vercel.com/v13/deployments");
    expect(sh).toContain("api/public/health");
    expect(sh).toContain("gh workflow run keep-uat-awake.yml");
    // redeploys once per run, never once per minute
    expect(sh).toContain('if [ "$pass" -eq 1 ]; then vercel_redeploy');
    expect(sh).toContain('left=$(( 60 - waited ))');
  });
});
