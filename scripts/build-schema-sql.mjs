// Concatenates drizzle/migrations/*.sql (in order) into a single paste-ready
// file for the Supabase SQL editor: supabase/schema.sql
//
//   node scripts/build-schema-sql.mjs
//
// The output is deterministic, so src/test/deploy-config.test.ts can assert
// that supabase/schema.sql matches the migrations on disk.
import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = process.cwd();
const MIGRATIONS = resolve(ROOT, "drizzle", "migrations");
const OUT = resolve(ROOT, "supabase", "schema.sql");

export const HEADER = [
  "-- Mitigo database schema for a fresh Supabase project.",
  "-- GENERATED from drizzle/migrations/*.sql by scripts/build-schema-sql.mjs.",
  "-- Do not edit by hand: edit the migration and regenerate.",
  "--",
  "-- How to use: Supabase Dashboard > SQL Editor > New query > paste this",
  "-- entire file > Run. It creates every table, index, trigger, function and",
  "-- RLS policy Mitigo needs. Run it once on a brand-new project.",
];

export async function buildSchemaSql() {
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  const parts = [HEADER.join("\n")];
  for (const f of files) {
    const sql = (await readFile(resolve(MIGRATIONS, f), "utf8")).trimEnd();
    parts.push(`\n-- ===== ${f} =====\n${sql}`);
  }
  return parts.join("\n") + "\n";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sql = await buildSchemaSql();
  await writeFile(OUT, sql, "utf8");
  console.log(`Wrote ${OUT} (${sql.length} bytes)`);
}
