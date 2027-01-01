# Mitigo codebase map

Last updated: 2027-01-01 (proprietary licence; internal `docs/private/` folder; three-driver storage stack B2 + Tigris + IDrive e2; nightly Filebase database backup; `vercel.json` signup firewall rule; single source for file-limit defaults; server error ids).

## What this repo contains

A TanStack Start (SSR React) application for security finding management. It is
run locally against your own Supabase project; there are no public-hosting
targets in the repo.

- `src/` - the app (Supabase-backed, server API in `src/mitigo/api.server.js`)

## Root files

| File                                | Purpose                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `package.json`, `package-lock.json` | app dependencies and scripts (`dev`, `build`, `test`, `lint`, `qa`)                                              |
| `vite.config.ts`                    | Vite + TanStack Start + Nitro (cloudflare-module preset; plain plugins, no preset package)                       |
| `.nvmrc`, `Makefile`                | Node 22 pin and one-command task targets                                                                         |
| `.env.example`                      | documented copy-me template; real `.env` is gitignored                                                           |
| `SECURITY.md`                       | responsible-disclosure policy (incl. out-of-scope list) + secure deployment checklist                            |
| `deployment.md`                     | local setup guide (Supabase project, env vars, running the app)                                                  |
| `todo.md`                           | operator to-do list: domain purchase, DNS, dashboard configuration, go-live checks, future-feature roadmap       |
| `docs/QA-COVERAGE.md`               | maps every QA area (routes, roles, sessions, buttons, config, confidentiality) to the test/script that proves it |
| `docs/FULL-PRODUCTION.md`           | full production manual: database, auth, keys, mail, hosting, guest limits, backups, monitoring                   |
| `docs/private/`                     | **internal administration** (topology, mermaid diagrams, runbook); see its README. Not for public sharing        |
| `scripts/obfuscate.mjs`             | optional post-build obfuscator (not run by default; kept as opt-in tooling)                                      |

## Frontend (`src/mitigo`, plain JSX)

| File                                                                                                                                                                                                                                | Purpose                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `store.jsx`                                                                                                                                                                                                                         | `StoreProvider` + `useStore()`: session boot, navigation, toasts, all domain actions (projects, reports, comments, files, lifecycle, rules, audit)                                                                                                                                                              |
| `shell.jsx`                                                                                                                                                                                                                         | app gate: signed-out public header (sign-in / create account CTAs + kebab), header search, kebab menus, sidebar nav, command palette                                                                                                                                                                            |
| `auth-ui.jsx`                                                                                                                                                                                                                       | login page (Supabase native OAuth Google/Azure + email OTP sign-in) and callback page (PKCE session exchange)                                                                                                                                                                                                   |
| `api.js`                                                                                                                                                                                                                            | browser-side API client (`api.get/post/patch/del`, file download)                                                                                                                                                                                                                                               |
| `ui.jsx`, `ui2.jsx`, `advanced.jsx`                                                                                                                                                                                                 | design-system primitives, cards, modals, charts                                                                                                                                                                                                                                                                 |
| `pages/*.jsx`                                                                                                                                                                                                                       | route pages: landing (`Auth.jsx`), dashboard, work/reports (with findings import), project admin, people, settings, templates, audit, notifications, docs viewer, exports, API center, tracker, terms/privacy, public status (`Status.jsx` at `/status`)                                                        |
| `docs-content-a..f.js`                                                                                                                                                                                                              | the 170-topic in-app guide data rendered to `/docs`                                                                                                                                                                                                                                                             |
| `access.js`, `permissions.jsx`, `roles.js`, `lifecycle.js`, `workflow.jsx`, `details.js`, `files.js`, `rules.jsx`, `markdown.js`, `cvss.js`, `connectors.js`, `structured.jsx`, `importers.js`, `webhook-format.js`, `reactions.js` | shared pure logic, permissions, Markdown/CVSS/CVE helpers, SARIF/CSV importers, webhook payload formats (Slack/Teams/Discord/generic), comment reactions                                                                                                                                                        |
| `netguard.js`                                                                                                                                                                                                                       | SSRF validation for webhook/backup outbound URLs                                                                                                                                                                                                                                                                |
| `crypto.server.js`                                                                                                                                                                                                                  | server-only field encryption: scrypt-derived AES-256-GCM v2 ciphertexts + legacy decrypt, key-strength checks                                                                                                                                                                                                   |
| `storage.server.js`, `tigris.server.js`, `idrive.server.js`                                                                                                                                                                         | the three S3-compatible object stores (Backblaze B2, Tigris, IDrive e2): config, presigned PUT/GET, signed HEAD, DELETE                                                                                                                                                                                         |
| `storage-stack.js`, `storage-caps.js`                                                                                                                                                                                               | which bucket takes an upload and in what order (B2 -> Tigris -> IDrive e2), per-driver allowances, deployment/project/owner ceilings, project file-limit defaults                                                                                                                                               |
| `routes/storage.server.js`                                                                                                                                                                                                          | the attachment routes lifted out of `api.server.js` (inline upload, ticket/register, download, delete) plus the storage ceiling checks they share                                                                                                                                                               |
| `audit.jsx`                                                                                                                                                                                                                         | audit log page helpers                                                                                                                                                                                                                                                                                          |
| `ai.js`, `ai-whole.js`, `ai-guard.js`                                                                                                                                                                                               | **Migi**, the optional assistant: free-provider abstraction, per-field suggestions, whole-report drafting from a brief or a pasted proof of concept, the docs keyword index and guide answers, and the guard rails (prompt-injection / jailbreak / delimiter-escape / exfiltration detection, secret scrubbing) |
| `ai-cards.jsx`                                                                                                                                                                                                                      | Migi's UI: the settings card (key, provider table, what it will not do), the editor's per-section strip and the report-drafting card with struck-through diffs, and the guide's Ask Migi box                                                                                                                    |
| `routes/ai.server.js`                                                                                                                                                                                                               | `GET /api/ai/status`, `POST /api/ai/suggest`, `POST /api/ai/report`, `POST /api/docs/ask`, `PATCH`/`DELETE /api/me/ai-key` - all `selfService`, all proposal-only, provider failures mapped to 503/429/502/504 with the provider's body dropped                                                                 |

## Server (`src/mitigo/api.server.js`)

Single Nitro server handler behind `/api/*` (registered in `src/routes/api/$.ts`):

- Session resolution (Supabase JWT + API keys `mtg_…`), permissions engine, projects/members/invites/custom-roles, assets (encrypted credential notes), reports with required-field gates, comments, files (base64 in DB), rules sanitization, audit, notifications
- Access & confidentiality model: visibility (private / signed_in / public) with confidentiality ceilings (confidential → private, internal → signed_in); sanitized public endpoints `GET /api/public/projects[/:id]` (optional auth, 404 oracle-free)
- Lifecycle: fix/closure/revalidation/approve/reject, status history, notifications, auto-assign, severity-from-CVSS
- Integrations: webhooks (SSRF-guarded), backup destinations, API keys, CVE lookup (OSV + CISA KEV + NVD, shared with the public endpoint)
- Health: `GET /api/health` (auth), `GET /api/public/health` (feeds the public `/status` page), `GET /api/public/stats`, `GET /api/public/cve/:id` (OSV + KEV + EPSS); per-isolate rate limits; `private, no-store` cache headers
- Webhooks: format-aware payloads (generic/Slack/Teams/Discord) with bounded retry/backoff on delivery
- Watchers: `report_watchers` follow notifications on comment/status change; API keys track throttled `last_used_at`
- Webhook signing: optional per-webhook secret (encrypted at rest), `X-Mitigo-Signature` HMAC-SHA256 header on deliveries + tests

## Routes (`src/routes`)

TanStack file routes: `_app.*` in-app pages, `landing.tsx`, `login.tsx`, `auth.callback.tsx`, `onboarding.tsx`, `docs.tsx`, `terms.tsx`, `privacy.tsx`, `api/$.ts` catch-all.

## Data model

Supabase Postgres schema in `drizzle/schema.ts` + `supabase/migrations` (profiles, projects, project_members, custom_roles, invites, assets, reports, comments, files, rules, audit_log, notifications, api_keys, webhooks, backup_destinations, report_status_history, prefs).

## Tests

Vitest suite in `src/test/` (91 tests): markdown, cvss, access, netguard, docs content, connector/cve (+EPSS), audit, reports helpers, structured data, rules, workflow, webhook formats + HMAC, SARIF/CSV importers, crypto v2, workload, executive summary, reactions, home destination. Run `npm test`.

Migrations in `drizzle/migrations/`: 0002 webhook format, 0003 report watchers, 0004 api-key last-used, 0005 comment reactions, 0006 webhook signing secret (apply in order on existing databases).

## Running locally

See `deployment.md` and `SECURITY.md` (checklist). Short version:

1. `cp .env.example .env`, fill your own Supabase values (`VITE_SUPABASE_*`,
   `SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `MITIGO_ENCRYPTION_KEY`).
2. Apply `supabase/schema.sql` (or the migrations in `drizzle/migrations/`) in
   the Supabase SQL editor.
3. `npm install && npm run dev` → http://localhost:5173
