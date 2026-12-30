# Contributing to Mitigo

Thanks for helping improve Mitigo. This guide covers local development and
what a good pull request looks like.

## Development setup

Requirements: Node 22 (see `.nvmrc`), npm, and (for the full app) a Supabase
project. Guest mode works with no backend at all.

```bash
npm install
cp .env.example .env        # fill in your own Supabase values
openssl rand -hex 32        # use the output as MITIGO_ENCRYPTION_KEY
npm run dev                 # http://localhost:5173
```

The API server lives in `src/mitigo/api.server.js` and is imported by the
`src/routes/api/$.ts` catch-all. Database schema changes go in
`drizzle/migrations/` as numbered SQL files (idempotent: `if not exists`),
and every new server feature must degrade gracefully until its migration is
applied (wrap new-table queries so failures fall back to empty results).

The standalone Firebase build lives in `firebase-app/` and shares no code
with the main app; keep changes there self-contained.

## Tests and builds

```bash
npm test                    # Vitest unit tests (pure modules + guest engine)
npm run build               # production build used by deploys
npm run build:docker        # node-server build used for smoke tests
```

All tests must pass and both builds must succeed before opening a PR. There
is no live database in CI, so keep tests free of network and database calls;
test parsers and pure helpers instead (see `src/test/`).

## Code guidelines

- Server logic: `src/mitigo/api.server.js`. Every endpoint must check
  permissions server-side (`need` / `needAny` / `permsOf`) - the client is
  never trusted. Outbound URLs must go through `assertOutboundUrl`.
- Pure helpers (parsers, metrics, formatters) get their own module under
  `src/mitigo/` with no server-only imports, so they can run in the browser,
  guest mode and tests.
- Keep `@pandatix/js-cvss` and other heavy libraries out of always-loaded
  bundles; lazy-load them like `cvss.js` does.
- Do not commit secrets. `.env` is gitignored; `VITE_*` values are public by
  design, everything else is server-only.
- Docs topics live in `src/mitigo/docs-content-*.js`. House style: escaped
  backticks inside template literals, and no em/en dashes (a test enforces
  this). Update `docs/GUIDE.md` when behaviour changes.

## Pull requests

- One logical change per PR; describe what changed and how you tested it.
- If you add an endpoint, add it to the OpenAPI spec in
  `src/mitigo/openapi.js` and to the API Center page.
- If you add a migration, number it sequentially and mention it in the PR
  description ("operator action: apply NNNN_*.sql").
