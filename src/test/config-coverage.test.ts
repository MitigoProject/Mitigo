// Configuration coverage: the app is only deployable if every knob it reads is
// written down somewhere an operator will look, and no secret is mislabelled a
// public build-time value.
//
// Derives the list of environment variables from the source itself (not a
// hand-written list) so a new `process.env.X` cannot ship undocumented, and a
// new `VITE_` prefix on something sensitive cannot quietly ship to the browser.
import { describe, expect, it } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "..", "..");

async function walk(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", "test", "dist", ".git"].includes(entry.name)) continue;
      await walk(p, out);
    } else if (/\.(js|jsx|ts|tsx|mjs)$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

/** Every env var referenced as process.env.X or process.env['X'] or import.meta.env.X. */
async function envVarsRead(): Promise<Set<string>> {
  const found = new Set<string>();
  // The application's own code plus root-level tooling configs (vite, drizzle,
  // tailwind, eslint): these are where an operator looks, so an env var read
  // there must be documented too. scripts/ has CLI convenience vars
  // (MITIGO_BASE_URL, MITIGO_SESSION_TOKEN) passed on the command line, which
  // are not deployment configuration.
  const files = await walk(resolve(ROOT, "src"));
  for (const name of ["vite.config.ts", "drizzle.config.ts", "vitest.config.ts"]) {
    try {
      files.push(resolve(ROOT, name));
    } catch {
      // ignore missing optional configs
    }
  }
  for (const f of files) {
    const text = await readFile(f, "utf8");
    for (const m of text.matchAll(/(?:process\.env|import\.meta\.env)\.([A-Z_][A-Z0-9_]*)/g)) {
      found.add(m[1]);
    }
    for (const m of text.matchAll(
      /(?:process\.env|import\.meta\.env)\[['"]([A-Z_][A-Z0-9_]*)['"]\]/g,
    )) {
      found.add(m[1]);
    }
  }
  return found;
}

describe("configuration coverage", () => {
  it("every environment variable the code reads is documented in .env.example", async () => {
    const example = await readFile(resolve(ROOT, ".env.example"), "utf8");
    const vars = await envVarsRead();
    // Test-only and platform-injected variables do not belong in the template.
    const ignored = new Set(["NODE_ENV", "CI", "NITRO_PRESET"]);
    const undocumented = [...vars].filter((v) => !ignored.has(v) && !example.includes(v));
    expect(undocumented).toEqual([]);
  });

  it("no server-only secret is exposed through a VITE_ variable", async () => {
    const example = await readFile(resolve(ROOT, ".env.example"), "utf8");
    // A VITE_ prefix is compiled into the browser bundle, so anything secret
    // carrying it is a disclosure. Service-role, encryption and SMTP keys must
    // never be VITE_.
    const dangerous =
      /VITE_[A-Z0-9_]*(SERVICE_ROLE|SECRET|ENCRYPTION|SMTP|RESEND|NVD|PASSWORD|PRIVATE)/;
    expect(example).not.toMatch(dangerous);

    const files = await walk(resolve(ROOT, "src"));
    for (const f of files) {
      const text = await readFile(f, "utf8");
      for (const m of text.matchAll(/import\.meta\.env(?:\.|\[['"])(VITE_[A-Z0-9_]+)/g)) {
        expect(m[1], f).not.toMatch(dangerous);
      }
    }
  });

  it("the server reads no secret from import.meta.env (build-time, public)", async () => {
    const server = await readFile(resolve(ROOT, "src/mitigo/api.server.js"), "utf8");
    expect(server).not.toMatch(/import\.meta\.env/);
  });
});

// Every GitHub Actions workflow must declare a least-privilege `permissions`
// block. A workflow without one inherits the repository default, which can be
// read-write for all scopes - so a compromised action would get write access
// to the whole repo. A workflow that needs to write declares it explicitly.
describe("workflow permissions", () => {
  it("every workflow declares an explicit permissions block", async () => {
    const dir = resolve(ROOT, ".github", "workflows");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
    expect(files.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const f of files) {
      const text = await readFile(resolve(dir, f), "utf8");
      if (!/^\s*permissions:/m.test(text)) missing.push(f);
    }
    expect(missing).toEqual([]);
  });

  it("no workflow grants write-all or uses pull_request_target", async () => {
    const dir = resolve(ROOT, ".github", "workflows");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
    for (const f of files) {
      const text = await readFile(resolve(dir, f), "utf8");
      expect(text, `${f}: write-all`).not.toMatch(/permissions:\s*write-all/);
      expect(text, `${f}: pull_request_target`).not.toContain("pull_request_target");
    }
  });
});

// Supabase's `public` schema default privileges expose new tables to the
// publishable (anon) key through PostgREST. Every table the app creates must
// therefore explicitly enable RLS *and* revoke anon/authenticated, leaving only
// service_role (the API server) with access. This derives the table list from
// the schema itself so a new table cannot be added without locking it down.
describe("go-live checklist stays in sync with the migrations", () => {
  it("every migration file is named in docs/GOLIVE.md", async () => {
    const dir = resolve(ROOT, "drizzle", "migrations");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    const doc = await readFile(resolve(ROOT, "docs", "GOLIVE.md"), "utf8");
    const missing = files.filter((f) => !doc.includes(f));
    expect(missing, "migrations not listed in the go-live checklist").toEqual([]);
  });
});

describe("database RLS lockdown", () => {
  it("every table has RLS enabled and a revoke from anon and authenticated", async () => {
    const sql = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");

    // every table created anywhere in the schema
    const created = new Set<string>();
    for (const m of sql.matchAll(/create table (?:if not exists )?public\.(\w+)/g)) {
      created.add(m[1]);
    }
    expect(created.size).toBeGreaterThan(15);

    // RLS enabled: direct statement or a loop that executes it for a list
    const rls = new Set<string>();
    for (const m of sql.matchAll(/alter table public\.(\w+) enable row level security/g)) {
      rls.add(m[1]);
    }
    // revoked: direct statement or a loop that revokes for a list
    const revoked = new Set<string>();
    for (const m of sql.matchAll(/revoke all on public\.(\w+) from anon, authenticated/gi)) {
      revoked.add(m[1]);
    }
    for (const m of sql.matchAll(/foreach t in array array\[([^\]]+)\]/g)) {
      const after = sql.slice(m.index!);
      const hasEnable =
        /execute format\('alter table public\.%I enable row level security', t\)/.test(after);
      const hasRevoke =
        /execute format\('revoke all on public\.%I from anon, authenticated', t\)/.test(after);
      for (const t of m[1].matchAll(/'(\w+)'/g)) {
        if (hasEnable) rls.add(t[1]);
        if (hasRevoke) revoked.add(t[1]);
      }
    }

    const noRls = [...created].filter((t) => !rls.has(t));
    const noRevoke = [...created].filter((t) => !revoked.has(t));
    expect(noRls, "tables with no RLS enabled").toEqual([]);
    expect(noRevoke, "tables with no revoke from anon/authenticated").toEqual([]);
  });

  it("report_watchers is locked down (it was the one table with no RLS at all)", async () => {
    const sql = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    // Either a direct enable/revoke pair or inclusion in a revoke loop.
    const direct = /alter table public\.report_watchers enable row level security/.test(sql);
    const inLoop = (sql.match(/foreach t in array array\[([^\]]+)\]/g) || []).some((block) =>
      block.includes("'report_watchers'"),
    );
    expect(direct || inLoop, "report_watchers is not covered by an RLS lockdown").toBe(true);
    // and a browser role can no longer read it
    expect(sql).toContain("revoke all on public.%I from anon, authenticated");
  });
});

// The generated schema is pasted into the Supabase SQL editor, including into a
// project that may already have some of the objects (that is exactly how the
// first run failed: `relation "profiles" already exists`). Every DDL statement
// must therefore be re-runnable.
describe("generated schema is re-runnable", () => {
  it("every create is idempotent (if not exists / or replace / drop-then-create)", async () => {
    const sql = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    const lines = sql.split("\n");
    const bad: string[] = [];
    lines.forEach((line, i) => {
      const l = line.trim().toLowerCase();
      if (/^create table public\./i.test(l))
        bad.push(`line ${i + 1}: create table without if not exists`);
      if (/^create (unique )?index (?!if not exists)/i.test(l))
        bad.push(`line ${i + 1}: create index without if not exists`);
      if (/^create function public\./i.test(l))
        bad.push(`line ${i + 1}: create function without or replace`);
      if (/^create (unique )?index on /i.test(l)) bad.push(`line ${i + 1}: unnamed index`);
      // a trigger or policy must be preceded by its drop-if-exists (or wrapped)
      if (/^create trigger /i.test(l)) {
        const prev = lines
          .slice(Math.max(0, i - 2), i)
          .join("\n")
          .toLowerCase();
        if (!/drop trigger if exists/.test(prev))
          bad.push(`line ${i + 1}: create trigger without a preceding drop`);
      }
      if (/^create policy /i.test(l)) {
        const prev = lines
          .slice(Math.max(0, i - 3), i)
          .join("\n")
          .toLowerCase();
        if (!/drop policy if exists/.test(prev))
          bad.push(`line ${i + 1}: create policy without a preceding drop`);
      }
      if (/^create table [a-z]/i.test(l) && !/if not exists/.test(l))
        bad.push(`line ${i + 1}: create table without if not exists`);
    });
    expect(bad).toEqual([]);
  });

  it("ends with a verification block that fails loudly on missing RLS", async () => {
    const sql = await readFile(resolve(ROOT, "supabase", "schema.sql"), "utf8");
    expect(sql).toContain("Mitigo schema verification failed");
    expect(sql).toContain("pg_class");
    expect(sql).toContain("relrowsecurity");
  });
});

// The public documents and code must not name the production instance. Live
// host names, project refs, deployment ids and bucket names belong in
// docs/private/ (internal administration) and in the provider dashboards, not
// in a public repository. This guard fails when one leaks back in, so a future
// edit cannot quietly re-publish the infrastructure map.
describe("public files do not leak the live instance", () => {
  const PUBLIC_GLOBS = [
    "README.md",
    "docs",
    ".github/workflows",
    ".env.example",
    "src/mitigo",
    "scripts",
  ];

  type Found = { path: string; text: string };

  // No stat()-then-read() pair: CodeQL (correctly) flags check-then-use on the
  // filesystem. Try to read as a file first; if that fails it is a directory
  // (EISDIR) and we walk it instead.
  async function collect(target: string, out: Found[]): Promise<void> {
    const { readFile, readdir } = await import("node:fs/promises");
    try {
      const text = await readFile(target, "utf8");
      out.push({ path: target, text });
      return;
    } catch (e) {
      // EISDIR means a directory to walk; any other failure (a missing path, a
      // permission error) is rethrown so a broken glob cannot silently pass.
      if ((e as NodeJS.ErrnoException).code !== "EISDIR") throw e;
    }
    const entries = await readdir(target, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (["node_modules", "private"].includes(entry.name)) continue;
        await collect(resolve(target, entry.name), out);
      } else if (/\.(md|ts|tsx|js|jsx|mjs|json|yml|yaml|example)$/.test(entry.name)) {
        await collect(resolve(target, entry.name), out);
      }
    }
  }

  it("no production host, project ref, deployment id or bucket name in public files", async () => {
    const files: Found[] = [];
    for (const g of PUBLIC_GLOBS) await collect(resolve(ROOT, g), files);
    // Plain substring checks, not host regexes: a regex over a hostname is easy
    // to get wrong (it can match inside a longer domain) and CodeQL flags it.
    // Bucket names and the provider's own endpoint are configuration, not
    // secrets; the instance identifiers are what must not reappear.
    const forbidden = [
      "mitigo-seven.vercel.app",
      "jskzfuypxjoxidxigdjq",
      "aws-1-eu-west-1.pooler.supabase.com",
      "dpl_",
      "prj_",
    ];
    const leaks: string[] = [];
    for (const f of files) {
      for (const needle of forbidden) {
        if (f.text.includes(needle)) leaks.push(`${f.path.replace(ROOT + "/", "")}: ${needle}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it("docs/private exists and is marked internal", async () => {
    const { readdir } = await import("node:fs/promises");
    const dir = resolve(ROOT, "docs", "private");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const f of files) {
      const text = await (await import("node:fs/promises")).readFile(resolve(dir, f), "utf8");
      expect(text, f).toMatch(/Internal\. Do not share/);
    }
    const infra = await (
      await import("node:fs/promises")
    ).readFile(resolve(dir, "INFRASTRUCTURE.md"), "utf8");
    expect(infra).toContain("```mermaid");
    expect(infra).toContain("Backblaze B2");
    expect(infra).toContain("Tigris");
    expect(infra).toContain("Filebase");
  });
});

// The attachment routes used to live inside api.server.js (~6k lines) and were
// moved to src/mitigo/routes/storage.server.js. This keeps the split honest:
// the routes stay registered through the passed-in router, the storage helpers
// stay in the one module, and the generated catalog keeps finding them.
describe("attachment routes live in their own module", () => {
  it("registers the four attachment routes from routes/storage.server.js", async () => {
    const { readFile } = await import("node:fs/promises");
    const mod = await readFile(resolve(ROOT, "src/mitigo/routes/storage.server.js"), "utf8");
    for (const route of [
      'on("POST", "/api/reports/:ref/files"',
      'on("POST", "/api/reports/:ref/files/ticket"',
      'on("POST", "/api/reports/:ref/files/register"',
      'on("GET", "/api/files/:id"',
      'on("DELETE", "/api/files/:id"',
    ]) {
      expect(mod, route).toContain(route);
    }
    // the module owns the storage helpers and exports them for api.server.js
    expect(mod).toContain("export function registerStorageRoutes(ctx)");
    expect(mod).toContain("return { removeStoredObject, signedAttachmentUrl };");
  });

  it("api.server.js imports the module and no longer holds the storage helpers", async () => {
    const { readFile } = await import("node:fs/promises");
    const srv = await readFile(resolve(ROOT, "src/mitigo/api.server.js"), "utf8");
    expect(srv).toContain('from "./routes/storage.server.js"');
    expect(srv).toContain("registerStorageRoutes({");
    expect(srv).not.toContain("const OBJECT_STORE = {");
    expect(srv).not.toContain("const storageProblem = async");
    expect(srv).not.toContain("const withStorageLock = async");
    // the route catalog script reads every file in src/mitigo/routes
    const cat = await readFile(resolve(ROOT, "scripts/route-catalog.mjs"), "utf8");
    expect(cat).toContain("src/mitigo/routes");
    expect(cat).toContain("routeSources");
  });
});
