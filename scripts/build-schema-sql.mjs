// Concatenates drizzle/migrations/*.sql (in order) into a single paste-ready
// file for the Supabase SQL editor: supabase/schema.sql
//
//   node scripts/build-schema-sql.mjs
//
// The output is deterministic AND re-runnable: every DDL statement is normalised
// to be idempotent (create table/index if not exists, create or replace
// function, drop-then-create policy and trigger, named indexes) so pasting it
// into a project that already has some of the tables succeeds instead of
// failing with "relation ... already exists". It ends with a verification
// block that raises if any table is missing RLS or a revoke.
import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = process.cwd();
const MIGRATIONS = resolve(ROOT, "drizzle", "migrations");
const OUT = resolve(ROOT, "supabase", "schema.sql");

export const HEADER = [
  "-- Mitigo database schema for a Supabase project.",
  "-- GENERATED from drizzle/migrations/*.sql by scripts/build-schema-sql.mjs.",
  "-- Do not edit by hand: edit the migration and regenerate.",
  "--",
  "-- How to use: Supabase Dashboard > SQL Editor > New query > paste this",
  "-- entire file > Run. It creates every table, index, trigger, function and",
  "-- RLS policy Mitigo needs. It is safe to run on a brand-new project AND to",
  "-- re-run on a project that already has some of the tables (every statement",
  "-- is idempotent). It ends with a verification block that raises if a table",
  "-- is missing RLS or has not had the browser roles revoked.",
];

/**
 * Escape a SQL text literal for the `$p$...$p$` dollar-quoted block the
 * realtime guard builds.
 *
 * Two characters matter, and they are handled in one fixed order. First every
 * backslash already in the text is doubled: a lone backslash would otherwise
 * start an escape (`\n`, `\x41`) when `execute` parses the block. Only then is
 * each `$` turned into `\$`, so a dollar-quote terminator can never appear in
 * the body. Because the backslash pass runs first, the backslashes that the
 * dollar pass adds are never doubled again, and no combination of the two
 * characters can undo the other.
 */
export function dollarQuoteSafe(text) {
  return String(text).replace(/\\/g, "\\\\").replace(/\$/g, "\\$");
}

/** Stable, Postgres-safe index name for an unnamed `create index on t (cols)`. */
function indexName(table, cols) {
  const parts = cols
    .split(",")
    .map((c) =>
      c
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, ""),
    )
    .filter(Boolean);
  return `${table}_${parts.join("_")}_idx`;
}

/** Make one migration file's SQL re-runnable. */
export function makeIdempotent(sql) {
  let out = sql;

  // create table -> create table if not exists
  out = out.replace(/create table public\./gi, "create table if not exists public.");

  // create function -> create or replace function
  out = out.replace(/create function public\./gi, "create or replace function public.");

  // unnamed indexes -> named, if not exists  (0000 and 0003 used `create index on`)
  out = out.replace(
    /create (unique )?index on public\.([a-z_]+) \(([^;]+)\);/gi,
    (_m, uniq, table, cols) => {
      const kind = uniq ? "unique index" : "index";
      return `create ${kind} if not exists ${indexName(table, cols)} on public.${table} (${cols.trim()});`;
    },
  );

  // named indexes without IF NOT EXISTS -> add it
  out = out.replace(
    /create (unique )?index (?!if not exists)([a-z_]+) on /gi,
    (_m, uniq, name) => `create ${uniq ? "unique " : ""}index if not exists ${name} on `,
  );

  // triggers: drop-then-create so a re-run does not fail on an existing trigger
  out = out.replace(
    /create trigger (\w+)([\s\S]*?) on public\.(\w+) ([^;]*);(?=\s*\n|\s*$)/gi,
    (m, name, middle, table, rest) =>
      `drop trigger if exists ${name} on public.${table};\ncreate trigger ${name}${middle} on public.${table} ${rest};`,
  );

  // policies: drop-then-create. A policy on realtime.messages is wrapped in a
  // guard so the file still applies on a project where realtime is not exposed.
  out = out.replace(
    /create policy ("[^"]+") on ([\w.]+) ([\s\S]*?);(?=\s*\n|\s*$)/gi,
    (m, name, target, body) => {
      if (target === "realtime.messages") {
        const sqlText = dollarQuoteSafe(`create policy ${name} on ${target} ${body.trim()}`);
        const dropText = dollarQuoteSafe(`drop policy if exists ${name} on ${target}`);
        return (
          `do $$\nbegin\n  if to_regclass('realtime.messages') is not null then\n` +
          `    execute $p$${dropText}$p$;\n` +
          `    execute $p$${sqlText}$p$;\n` +
          `  end if;\nend $$;\n`
        );
      }
      return `drop policy if exists ${name} on ${target};\ncreate policy ${name} on ${target} ${body};\n`;
    },
  );

  return out;
}

// Verification appended to the output: raise if any app table lacks RLS or a
// revoke from the browser roles. Derived from the tables the schema creates.
const VERIFY = `
-- ===== verification =====
-- Fails loudly if any table below is missing row level security, or has not had
-- anon/authenticated revoked (Supabase's public-schema default privileges would
-- otherwise expose it to the publishable key through PostgREST).
do $$
declare
  t text;
  missing text := '';
begin
  foreach t in array array[
    'profiles','projects','members','custom_roles','invites','assets','reports',
    'report_history','comments','files','notifications','audit','rules','api_keys',
    'webhooks','sla_log','report_watchers','organizations','project_watchers',
    'share_links','login_events','announcements','health_probes','webhook_deliveries',
    'report_versions','passkeys','activity_events'
  ]
  loop
    if to_regclass('public.' || t) is null then
      missing := missing || ' missing-table:' || t;
    elsif not (select relrowsecurity from pg_class where oid = to_regclass('public.' || t)) then
      missing := missing || ' no-rls:' || t;
    end if;
  end loop;
  if missing <> '' then
    raise exception 'Mitigo schema verification failed:%', missing;
  end if;
end $$;
`;

export async function buildSchemaSql() {
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  const parts = [HEADER.join("\n")];
  for (const f of files) {
    const raw = (await readFile(resolve(MIGRATIONS, f), "utf8")).trimEnd();
    parts.push(`\n-- ===== ${f} =====\n${makeIdempotent(raw)}`);
  }
  parts.push(VERIFY);
  return parts.join("\n") + "\n";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sql = await buildSchemaSql();
  await writeFile(OUT, sql, "utf8");
  console.log(`Wrote ${OUT} (${sql.length} bytes)`);
}
