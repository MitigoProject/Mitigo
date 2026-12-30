# Mitigo codebase map

Every file in this repository, what it contains, and why it exists. Read this
instead of opening twenty files to find where something lives.

## The thirty-second version

Mitigo is a vulnerability tracker built on TanStack Start (SSR React 19) with
Vite, Tailwind, and Supabase (Postgres + Auth + Storage). The build emits a
Cloudflare Worker (Nitro preset). There are three layers:

1. **Platform shell** (`src/routes`, `src/router.tsx`, `src/start.ts`,
   `src/server.ts`): TanStack file routing and the server entry. Thin.
2. **The application** (`src/mitigo`): all product code. UI pages, the client
   store, the guest-mode engine, exporters, charts, roles, and the server API.
3. **Data** (Supabase Postgres): schema in `drizzle/schema.ts`, migrations in
   `drizzle/migrations`. The API layer talks to it with the service-role key;
   every permission decision happens in `src/mitigo/api.server.js`, never in
   the database client and never trusted from the browser.

Signed-in users use the server API. Guests use `src/mitigo/guest.js`, a
localStorage engine that mirrors the same API surface so the exact same UI
works with no account.

## Request flow

- Browser loads a page (SSR) from the Worker entry in `src/server.ts`.
- `src/routes/api/$.ts` catches every `/api/*` request and hands it to the
  Mitigo API handler in `src/mitigo/api.server.js`.
- The API authenticates the Supabase session (or an API key), loads the
  caller's projects, enforces per-project role permissions and workflow rules,
  and returns one state bundle the React store keeps in memory.
- Writes go back through the same API, which re-checks permissions, validates
  workflow transitions, encrypts secrets at rest, and appends audit rows.

## `src/mitigo` (the application)

### Core engine

- `api.server.js`: the entire server API (about 1,500 lines). Auth, projects,
  members and invites, reports and comments, assets, files, exports, backups,
  webhooks, API keys, connectors (OSV, CISA KEV, NVD), public read-only
  project views, public stats/health/CVE endpoints, live health probes
  (`/api/health` with sample history in memory), audit log, rate limits, and
  SSRF guards for outbound calls.
  This is the security boundary: if a rule matters, it is enforced here.
- `api.js`: thin client wrapper used by the store. Talks to `/api/*` for
  signed-in users and delegates to the guest engine for guests. Kept tiny on
  purpose so guest and server behavior stay identical at the call site.
- `guest.js`: guest mode engine. Implements the same API in the browser over
  localStorage (`mitigo-guest-data:<guestId>`), including roles, workflow
  rules, audit entries, exports of guest data, and direct connector calls to
  OSV/KEV/NVD. Backup *destinations* are unavailable to guests and fail with
  an honest message instead of pretending to work.
- `store.jsx`: global app state (React context). Session, data bundle,
  navigation, toasts, theme, guest boot/resume, and every action the UI calls
  (create project, file report, transition status, invite, export...). Holds
  `defaultRules`, the factory workflow every new project starts from.
- `access.js`: shared project visibility/confidentiality logic used by both
  server and guest: levels (private, signed-in members, public), ceilings
  (Confidential forces private; Internal caps at signed-in), the guest-access
  flag, and the whitelist that decides what public views may show.
- `netguard.js`: SSRF protection for outbound URLs (webhooks, backup targets).
  HTTPS enforcement, credential rejection, private/reserved/IP-literal and
  localhost blocking, int-based IPv4 range checks including IPv4-mapped IPv6.
- `roles.js`: permission catalogue and built-in roles (Owner, Project
  Manager, Pentester, Developer, QA, Auditor, Client...), plus helpers to
  merge custom roles into effective permission sets.
- `metrics.js`: pure calculations behind the dashboard and attention queues:
  open/closed counts, severity and status breakdowns, ageing buckets, SLA
  days-left, report-to-close times, and the "needs attention" groupings.
- `details.js`: the project-defined custom fields system: field definitions,
  value validation, and label formatting for the extra data projects collect
  on findings and assets.

### UI kit

- `comps.jsx`: shared components: `Btn`, `Card`, `Grid`, `Head`, `F` (text
  field), `Sel` (select), `Table` (with keyboard row activation), `Avatar`,
  `List`, `TimeAgo`, `SevPill`, `NotFound`, `Denied`, `Confirm`.
- `charts.jsx`: hand-rolled SVG/DIV charts in the Mitigo style: `Donut`,
  `HBars`, `VBars`, `Kpi`, `Legend`, plus the severity color palette.
- `shell.jsx`: app chrome: header with logo, main nav, search box, inbox,
  the three-dot "all sections" menu, avatar menu, and the signed-out header
  with Sign in / Create account. Also `AppGate`, which redirects signed-out
  users to login and handles onboarding routing.
- `auth-ui.jsx`: login screen pieces: `Skeleton`, `Retry`, and safe-redirect
  helpers (`safeNext`, `rememberNext`) that stop open-redirect attacks.
- `account.jsx`: profile-page cards: `SecurityCard` (password, sessions) and
  `AccountsCard` (linked accounts / account list).
- `advanced.jsx`: settings-page power cards: `AdvancedUserCard` (defaults,
  API keys), `BackupConnectionsCard` (HTTPS/S3/WebDAV destinations),
  `DeveloperCard` (API keys and webhook management).
- `download.jsx`: the project export bar: format picker and download actions
  wired to `export.js`.
- `markdown.js`: safe Markdown renderer. Escape-first, link/image URLs
  restricted to http/https/mailto and relative paths, raw HTML neutralized.
- `markdown.jsx`: React wrapper that renders `markdown.js` output and lazily
  loads heavy pieces so SSR stays light.
- `cvss.js`: CVSS 3.1 and 4.0 vector parsing and scoring (wraps
  `@pandatix/js-cvss`, bundled into the server build; never imported eagerly
  by client entry code).
- `cvss-calculator.jsx`: the interactive CVSS calculator UI.
- `connectors.js`: CVE intelligence clients (OSV, CISA KEV, NVD) with
  response mapping. Server-side for signed-in users; called directly by the
  guest engine.
- `connectors.jsx`: CVE lookup UI: `CveLookup` search box, `CveResult`
  display, and the `ConnectorsCard` settings panel.
- `tracker-data.js`: data preparation for the D3 views: graph nodes/links,
  timeline rows with SLA markers, lifecycle series.
- `tracker-viz.jsx`: D3 visualizations: `GraphChart` (finding graph),
  `TimelineChart` (per-finding lifecycle), `CumulativeChart` (reported vs
  closed), `ReportLifecycle` (single-finding stepper). Lazy-loaded.
- `DocsGuide.jsx`: the `/docs` guide page: section assembly, sidebar,
  search, prev/next navigation, and `slugifyHeading`.
- `docs-content-a.js` .. `docs-content-e.js`: the 131 guide topics as data
  (Markdown strings), split into five files so each stays manageable.

### Pages (`src/mitigo/pages`)

- `Dash.jsx`: `Dashboard` (KPIs, attention queues, getting-started checklist,
  trend chart, severity/SLA donuts, status/type/asset/project bars, age
  bars, time-to-close bars, recent findings and notifications, day/time heat
  map, team activity, CSV export) and `Analytics` (time-to-fix table, OWASP
  breakdown, team performance, severity distribution, cumulative D3 chart).
- `Work.jsx`: `Projects` list with visibility badges and the Public projects
  entry point, `ProjectOverview`, `Assets` (folder tree of assets with
  credentials vault fields), `Reports` tracker (table/kanban/queue views),
  `ReportDetail` (the finding page: Markdown body, comments, evidence,
  workflow stepper, transition buttons), `ReportEditor` (new/edit finding
  with live Markdown preview and CVSS calculator), `Search`, `Settings`
  (project administration), `Timeline` and `Graph` page wrappers.
- `People.jsx`: `Members` (member list, role assignment, invites),
  `Rules` (workflow rules editor with the access/confidentiality card),
  `Audit` (the audit log page: full timestamps, relative time, member name
  and email, CSV/JSON export), `Notifications`, `Profile`.
- `Auth.jsx`: `Landing` (hero, one live D3 demo, how-it-works text, footer
  links), `Onboarding` (profile setup after first sign-in), `Invite`
  (accept/decline an invitation).
- `Info.jsx`: `Terms` and `Privacy` pages (also served at `/terms` and
  `/privacy`).
- `Public.jsx`: read-only public projects browser backed by the sanitized
  `/api/public/*` endpoints.
- `ApiCenter.jsx`: the API & health page. Live probe bars for database, OSV
  and NVD (`GET /api/health`, samples kept in server memory; guest mode
  probes locally), cross-project API key management (create/revoke via the
  existing key endpoints), backup destination delivery status, the public
  endpoint list with copyable curl commands, and authenticated API examples.

### Exports and backups

- `export.js`: report and project export builders for PDF, Excel, Word, CSV,
  JSON, XML, HTML, and Markdown, plus the ZIP bundle (attachments, audit log,
  redacted snapshot, manifest). CSV cells are formula-injection neutralized.
  Credentials and API-key hashes never enter an export.

## `src/routes` (TanStack file routes)

Each file is a URL. Most are one-liners that render a Mitigo page inside the
app gate.

- `__root.tsx`: root HTML document shell (head, fonts, meta).
- `_app.tsx`: layout for all signed-in pages: `Shell` + `AppGate`.
- `_app.dashboard.tsx`, `_app.analytics.tsx`, `_app.projects.tsx`,
  `_app.api-center.tsx`, `_app.settings.tsx`, `_app.profile.tsx`, `_app.notifications.tsx`,
  `_app.onboarding.tsx`, `_app.search.tsx`, `_app.empty.tsx`,
  `_app.denied.tsx`: top-level signed-in pages.
- `_app.overview.{-$id}.tsx`, `_app.reports.{-$id}.tsx`,
  `_app.assets.{-$id}.tsx`, `_app.members.{-$id}.tsx`,
  `_app.rules.{-$id}.tsx`, `_app.audit.{-$id}.tsx`,
  `_app.export.{-$id}.tsx`, `_app.project-settings.{-$id}.tsx`,
  `_app.graph.{-$id}.tsx`, `_app.timeline.{-$id}.tsx`,
  `_app.queue.{-$id}.tsx`, `_app.kanban.{-$id}.tsx`,
  `_app.editor.{-$id}.tsx`: project-scoped pages; the optional id falls back
  to the user's first project.
- `_app.report.$ref.tsx`: single finding page.
- `index.tsx`: `/` landing for guests, redirect target for signed-in users.
- `login.tsx`: `/login` sign-in and sign-up (also guest entry).
- `auth.callback.tsx`: OAuth/email confirmation callback.
- `invite.$token.tsx`: `/invite/<token>` acceptance page.
- `docs.tsx`: `/docs` guide.
- `public.tsx`: `/public` public projects.
- `terms.tsx`, `privacy.tsx`: legal pages.
- `api/$.ts`: catch-all `/api/*` handler forwarding to `api.server.js`.
- `README.md`: platform notes about the routes folder (not app code).

## `src` root and platform files

- `server.ts`: Worker fetch entry. Adds security headers to every response
  (nosniff, referrer policy, permissions policy, opener policy, long-lived
  immutable caching for hashed assets) and renders a friendly error page on
  catastrophic failures.
- `start.ts`: TanStack Start instance configuration.
- `router.tsx`: router factory (scroll restoration, case-sensitive matching).
- `routeTree.gen.ts`: generated route tree. Do not edit by hand; regenerate
  by running the dev server or build.
- `styles.css`: the whole design system in one file: dark-first theme
  variables (purple/lilac/lime palette), light theme overrides, pill buttons,
  cards, tables, charts, menus, guide layout, responsive rules. The Mitigo
  look lives here; page components stay markup-only.
- `integrations/supabase/client.ts`: browser Supabase client (publishable key).
- `integrations/supabase/client.server.ts`: server Supabase client using the
  service-role key. Lazily constructed; bypasses RLS, which is why every
  permission check lives in `api.server.js`.
- `integrations/supabase/auth-middleware.ts`,
  `integrations/supabase/auth-attacher.ts`: session helpers for server routes.
- `integrations/supabase/cron-auth.ts`: shared-secret check for cron calls.
- `integrations/supabase/previewAuthStorage.ts`: storage adapter used in
  preview environments.
- `integrations/supabase/types.ts`: generated database types.
- `integrations/lovable/index.ts`: Lovable platform helper (AI gateway
  client); not used by Mitigo. Google/Microsoft buttons in `auth-ui.jsx` use
  Supabase's native `signInWithOAuth` providers (`google`, `azure`) with the
  PKCE code exchanged in `CallbackPage`. Safe to ignore when self-hosting.
- `lib/utils.ts`: `cn` class-name helper.
- `lib/error-capture.ts`, `lib/error-page.ts`: global error capture and the
  fallback error page used by `server.ts`.
- `components/ui/*`: shadcn/ui primitives (button, dialog, table, tabs...).
  Mitigo pages mostly use `src/mitigo/comps.jsx` instead; these exist for
  platform compatibility and are not restyled.
- `hooks/use-mobile.tsx`: viewport breakpoint hook.

## `drizzle`

- `schema.ts`: the Postgres schema as code: profiles, projects, members,
  invites, assets, reports, comments, files, audit, notifications, rules,
  API keys, webhooks, backup destinations.
- `migrations/0000_migration.sql`: initial schema.
- `migrations/0001_live_updates_doorbell.sql`: realtime/doorbell support.
- `migrations/meta`: Drizzle migration metadata.

## Tests (`src/test`)

Vitest suites mirroring the modules they cover: `access.test.ts` (visibility
ceilings), `guest.test.ts` (guest engine parity), `roles.test.ts`,
`metrics.test.ts`, `details.test.ts`, `markdown.test.ts` (XSS safety),
`cvss.test.ts`, `connectors.test.ts`, `export.test.ts` and
`backup-export.test.ts` (secret exclusion), `docs-content.test.ts` (guide
integrity and the 131-topic count), `tracker-data.test.ts`,
`safe-next.test.ts` (open-redirect guard), `app-routing.test.tsx`, plus
`setup.ts` (jsdom wiring).

## Build and scripts

- `scripts/obfuscate.mjs`: post-build obfuscator. Runs automatically at the
  end of `npm run build`. Obfuscates every client JS chunk in
  `.output/public/assets` (string encoding/array rotation, hex identifiers,
  number expressions), deletes sourcemaps, and leaves filenames untouched so
  server references stay valid. Control-flow flattening, dead-code injection,
  and object-key transforms stay off: they are the transforms most likely to
  break framework code in real browsers. Large chunks get a lighter profile.
- `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.example`:
  Docker deployment for both apps. Main app image builds with
  `vite.config.docker.ts` (`npm run build:docker`, Nitro `node-server`
  preset instead of Cloudflare) and runs `node .output/server/index.mjs`;
  `mitigo-firebase` service builds `firebase-app/Dockerfile` (Vite build
  served by nginx). Full command sequence in `deployment.md` (Docker section).
- `vite.config.ts`: uses the `@lovable.dev/vite-tanstack-config` preset
  (TanStack Start, Nitro Cloudflare output, Tailwind, dedupe) plus one local
  fix: the CVSS package is bundled into the server build (`ssr.noExternal`)
  because the Worker cannot resolve its extensionless ESM imports at runtime.
- `vitest.config.ts`: test runner configuration.
- `tsconfig.json`, `components.json`: TypeScript and shadcn configuration.
- `drizzle.config.ts`: Drizzle Kit configuration pointing at the schema.

## `public`

- `favicon.svg`: site icon.
- `fonts/nohemi-light.woff2`: the Nohemi display font used across the UI.
- `robots.txt`: crawler rules.

## Docs at repo root

- `README.md`: project overview and quickstart.
- `CODEBASE.md`: this file.
- `deployment.md`: free self-deployment (own Supabase + Cloudflare Workers),
  with and without Lovable.
- `docs/GUIDE.md`: the full user guide in Markdown (same content as `/docs`).
- `AGENTS.md`: contributor/agent operating rules for this repository.
- `roadmap.md`: planned features.

## Firebase build (`firebase-app/`)

A second, fully client-side Mitigo on Firebase (Spark-friendly: no Cloud
Functions): Vite + React SPA using Firebase Auth (Google + Email/Password)
and Firestore via `onSnapshot`, secured by `firebase-app/firestore.rules`.
Repo-root `firebase.json` (Hosting `firebase-app/dist`, SPA rewrites, cache
and security headers, emulator ports) and `.firebaserc` (project
`mitigo-1bba9`) drive `firebase deploy --only hosting,firestore:rules`.
Source: `firebase.js` (config + emulator connect), `App.jsx` (auth gate and
routing), `Login.jsx`, `Dashboard.jsx` (stats, projects), `ProjectView.jsx`
(reports, members, transactional ref allocation), `ReportDetail.jsx`
(workflow + realtime comments), `ui.jsx` (pills, fields, formatters),
`styles.css`. Manual GitHub Actions deploy: `.github/workflows/firebase-deploy.yml`.
See `firebase-app/README.md`.

## Environment variables

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `VITE_SUPABASE_PROJECT_ID`: browser client configuration (public, shipped
  in the client bundle).
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PROJECT_ID`: server
  mirrors of the same values.
- `SUPABASE_SERVICE_ROLE_KEY`: required server secret. Without it, every
  database-backed API call fails with a 500 (anonymous 401s still work).
- `NVD_API_KEY`: optional, raises NVD connector rate limits.
- `LOVABLE_API_KEY`: only used by the platform AI helper; Mitigo does not
  need it. `LOVABLE_CRON_SECRET`: shared secret for cron-auth.
