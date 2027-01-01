import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const SERVER = resolve(root, "src/mitigo/api.server.js");
const ROUTES_DIR = resolve(root, "src/mitigo/routes");
const OUT = resolve(root, "src/test/route-catalog.test-helper.ts");

// Every file that registers API routes: the main server plus the per-area route
// modules it pulls in (currently src/mitigo/routes/storage.server.js). A route is
// an on("METHOD", "/api/...", handler, opts) call in any of them.
const routeSources = async () => {
  let extra = [];
  try {
    extra = (await readdir(ROUTES_DIR))
      .filter((f) => f.endsWith(".js"))
      .sort()
      .map((f) => resolve(ROUTES_DIR, f));
  } catch {
    extra = [];
  }
  return [SERVER, ...extra];
};

// The catalog is built from a real parse of api.server.js, not a regex over its
// text. A regex that assumed "the options object sits right before the next
// on(...) line" silently mis-attributed `public: true` whenever any helper code
// was added between two registrations (that is exactly how /api/openapi.json
// lost its public flag and the sweep then failed). The AST gives us the actual
// on(method, pattern, handler, opts) call and its own literal arguments.
function collectRouteCalls(sourceFile) {
  const found = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "on"
    ) {
      const [methodArg, pathArg, , optsArg] = node.arguments;
      if (methodArg && pathArg && ts.isStringLiteral(methodArg) && ts.isStringLiteral(pathArg)) {
        let isPublic = false;
        let selfService = false;
        if (optsArg && ts.isObjectLiteralExpression(optsArg)) {
          for (const prop of optsArg.properties) {
            if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
            if (prop.name.text === "public")
              isPublic = prop.initializer.kind === ts.SyntaxKind.TrueKeyword;
            if (prop.name.text === "selfService")
              selfService = prop.initializer.kind === ts.SyntaxKind.TrueKeyword;
          }
        }
        found.push({ method: methodArg.text, path: pathArg.text, isPublic, selfService });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

export async function buildCatalog() {
  const calls = [];
  for (const file of await routeSources()) {
    const src = await readFile(file, "utf8");
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    calls.push(...collectRouteCalls(sf));
  }

  const catalog = [];
  const seen = new Map();
  for (const c of calls) {
    const key = `${c.method} ${c.path}`;
    seen.set(key, (seen.get(key) || 0) + 1);
    if (seen.get(key) > 1) continue;
    const params = [...c.path.matchAll(/:([A-Za-z0-9_]+)/g)].map((p) => p[1]);
    catalog.push({ method: c.method, path: c.path, key, isPublic: c.isPublic, params });
  }
  // Stable order: by path then method, so moving a route between files does
  // not show up as a diff in the generated catalog. Registration order is still
  // what the server uses at runtime; this is only the catalog's presentation.
  catalog.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

  const dupes = [];
  for (const [k, n] of seen) if (n > 1) dupes.push({ key: k, count: n });

  // A route registered with `{ selfService: true }` is account-scoped: it only
  // reads or writes the caller's own profile/data, so a signed-in stranger is
  // allowed to get a normal answer from it and it is not swept as
  // victim-scoped. Merged into the explicit list below so a new route module
  // cannot forget to declare itself.
  const declaredSelfService = calls
    .filter((c) => c.selfService && !c.isPublic)
    .map((c) => `${c.method} ${c.path}`);

  return { catalog, dupes, total: catalog.length, declaredSelfService };
}

export const SELF_SERVICE_ROUTES = [
  "GET /api/me",
  "PATCH /api/me",
  "GET /api/me/profile",
  "GET /api/me/login-history",
  "GET /api/me/activity",
  "GET /api/me/security-signals",
  "GET /api/me/sessions",
  "POST /api/me/signout-everywhere",
  "POST /api/auth/signout-everywhere",
  "POST /api/me/export",
  "POST /api/me/delete",
  "POST /api/me/digest/test",
  "GET /api/me/connections",
  "GET /api/orgs",
  "POST /api/orgs",
  "GET /api/announcements",
  "GET /api/passkeys",
  "GET /api/rate-limit/policy",
  "GET /api/health",
  "GET /api/state",
  "GET /api/audit",
  "POST /api/notifications/read-all",
  "POST /api/notifications/:id/read",
  "POST /api/projects",
  "GET /api/projects/:pid/join",
  "GET /api/projects/:pid/watchers",
  "POST /api/projects/:pid/watchers",
  "GET /api/connectors/cve/:id",
  "GET /api/connectors/recent",
  "GET /api/connectors/latest",
];

export function catalogTypeScript({ catalog, dupes, declaredSelfService = [] }) {
  return `// GENERATED by scripts/route-catalog.mjs - do not edit by hand.
// Regenerate with: node scripts/route-catalog.mjs --write
//
// The catalog is derived from the route registrations in
// src/mitigo/api.server.js so an endpoint sweep can never go stale: add a route
// and it appears here; remove one and it disappears.
//
// prettier-ignore
export type ApiRoute = {
  method: string;
  path: string;
  key: string;
  isPublic: boolean;
  params: string[];
};

// prettier-ignore
export const API_ROUTES: ApiRoute[] = ${JSON.stringify(catalog, null, 2)};

// prettier-ignore
export const DUPLICATE_ROUTES: Array<{ key: string; count: number }> = ${JSON.stringify(dupes, null, 2)};

// Routes a signed-in account may use on its own behalf. Everything else is
// victim-scoped and must refuse a non-member.
// prettier-ignore
export const SELF_SERVICE_ROUTES: string[] = ${JSON.stringify([...new Set([...SELF_SERVICE_ROUTES, ...declaredSelfService])], null, 2)};
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildCatalog();
  if (process.argv.includes("--write")) {
    await writeFile(OUT, catalogTypeScript(result), "utf8");
    console.log(`Wrote ${OUT} with ${result.total} routes`);
  } else if (process.argv.includes("--check")) {
    // CI gate: fail when a route was added or removed without regenerating
    // the catalog, so the endpoint sweep can never silently miss a route.
    const want = catalogTypeScript(result);
    let have = "";
    try {
      have = await readFile(OUT, "utf8");
    } catch {
      have = "";
    }
    if (have !== want) {
      console.error(`${OUT} is stale - run: node scripts/route-catalog.mjs --write`);
      process.exitCode = 1;
    } else {
      console.log(`route catalog is current (${result.total} routes)`);
    }
  } else if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const pub = result.catalog.filter((r) => r.isPublic).length;
    console.log(`${result.total} routes (${pub} public, ${result.total - pub} authenticated)`);
    if (result.dupes.length) {
      console.log("Duplicate registrations (only the first is reachable):");
      for (const d of result.dupes) console.log(`  ${d.key} x${d.count}`);
    } else {
      console.log("No duplicate registrations");
    }
  }
}
