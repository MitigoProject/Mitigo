<p align="center">
  <img src="docs/assets/logo.png" alt="Mitigo" width="140" />
</p>

<h1 align="center">Mitigo</h1>

<p align="center">
  <b>Report, fix, retest, close.</b><br/>
  A vulnerability management workspace for pentesters, developers, and project managers.
</p>

<p align="center">
  <a href="https://github.com/alham-rizvi/Mitigo/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/alham-rizvi/Mitigo/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg" /></a>
  <a href="docs/GUIDE.md"><img alt="Guide topics" src="https://img.shields.io/badge/guide-151%20topics-84cc16" /></a>
  <a href="CHANGELOG.md"><img alt="Changelog" src="https://img.shields.io/badge/changelog-keep%20a%20changelog-blue" /></a>
</p>

---

## What it is

Mitigo tracks every vulnerability from first report to verified closure: triage,
fix, retest and approval stay moving against SLA, with evidence and a
hash-chained audit trail. A finding travels a clear, enforceable path —

`Draft → Reported → Triaged → Assigned → In Progress → Fixed → Revalidation requested → Closure requested → Closed`

— with side exits for risk acceptance, duplicates and false positives. Project
settings decide who may move a finding at each step.

- **Rich findings** — Markdown with headings/tables/code, PoC evidence,
  attachments, CVSS 3.1 & 4.0 scoring, custom fields, templates.
- **Live CVE intelligence** — OSV, CISA KEV, NVD, EPSS lookups in the editor.
- **Four tracker views** — table, Kanban board, D3 graph (blast radius, hubs)
  and timeline; saved filters, bulk triage, my-queues.
- **Workflow & roles** — 10 built-in roles, 16 permissions, custom roles,
  required-field matrices per status, SLA rules with business-day calendars,
  two-person closure approval, revalidation and retest evidence.
- **Reporting** — executive dashboard, MTTR/SLA burndown/severity trends,
  heatmaps, OWASP/CWE coverage, branded PDF export via `pdfmake`, CSV/SARIF
  import, expiring public share links.
- **Collaboration** — developer chat vs internal notes, comment reactions,
  watchers, project announcements, invites, approval quorum.
- **Integrations & ops** — API keys (scopes, expiry, IP allowlist, last-used
  audit), signed webhooks (Slack/Teams/Discord formats), backups to S3/WebDAV/VPS,
  audit log, health/status page, OpenAPI document.
- **Guest mode** — a browser-local workspace with no account at all (stored in
  `localStorage`); real accounts use email OTP / magic link / OAuth.

> **151 guide topics** ship in the app at `/docs`.

## Screenshots — UAT build

Taken on the live UAT instance at **https://mitigo-uat.onrender.com**.

<p align="center">
  <img src="docs/assets/dashboard.png" alt="Dashboard" width="820" />
</p>
<p align="center"><sub><b>Dashboard</b> — reported this month, open now, overdue SLA, closed, average time to fix, and “needs attention”.</sub></p>

|                                                                                                                                                                                       |                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Workspace navigation](docs/assets/workspace-nav.png) **Workspace navigation** — one drawer for Dashboard, Reports, Projects, Assets, Analytics plus Team, Account and quota panels. | ![Onboarding](docs/assets/dashboard-onboarding.png) **Onboarding checklist** — create a project, invite your team, file your first finding.    |
| ![Finding](docs/assets/finding.png) **Finding page** — status pipeline, severity/CVSS, impact, steps to reproduce, developer chat, fix & apply for closure, ask for revalidation.     | ![Analytics](docs/assets/analytics.png) **Analytics** — severity distribution, MTTR by month, SLA burndown, asset heatmap, OWASP/CWE coverage. |

![Dashboard trends](docs/assets/dashboard-trends.png)
<sub><b>Trends</b> — reported vs patched, open by severity, age of open findings, top vulnerability types, time to close by severity.</sub>

![Risk at a glance](docs/assets/risk-glance.png)
<sub><b>Risk at a glance</b> — reported vs patched over the month and live SLA health.</sub>

## Quick start

Requires **Node 20+** (22 recommended, see `.nvmrc`).

```sh
git clone https://github.com/alham-rizvi/Mitigo.git
cd Mitigo
cp .env.example .env        # fill in YOUR OWN Supabase values (never commit .env)
npm install
npm run dev                 # http://localhost:3000
```

Or with Docker (main app on `:8080`, the Firebase SPA on `:8081`):

```sh
docker compose up -d --build
```

No API keys, tokens, or project credentials are hardcoded anywhere in this
repository — all configuration comes from environment variables documented in
`.env.example` (root) and `firebase-app/.env.example`.

### Environment variables

| Variable                                            | Where                     | Purpose                           |
| --------------------------------------------------- | ------------------------- | --------------------------------- |
| `SUPABASE_URL`                                      | server runtime            | Supabase project URL              |
| `SUPABASE_PUBLISHABLE_KEY`                          | server runtime            | publishable/anon key              |
| `SUPABASE_SERVICE_ROLE_KEY`                         | server runtime **secret** | service-role key (bypasses RLS)   |
| `MITIGO_ENCRYPTION_KEY`                             | server runtime **secret** | 32+ chars; `openssl rand -hex 32` |
| `VITE_SUPABASE_URL`                                 | build time                | same URL, inlined into the client |
| `VITE_SUPABASE_PUBLISHABLE_KEY`                     | build time                | same publishable key              |
| `VITE_SUPABASE_PROJECT_ID`                          | build time                | project ref                       |
| `MITIGO_MAIL_FROM` / SMTP / `MITIGO_RESEND_API_KEY` | optional                  | invites, digests                  |
| `NVD_API_KEY`                                       | optional                  | higher NVD rate limit             |

`VITE_*` changes need a rebuild; `SUPABASE_*` runtime changes need only a restart.

## Code structure

```
src/
├── routes/                  TanStack Start file routes (38)
│   ├── index.tsx            landing page
│   ├── login.tsx            sign-in: email OTP, magic link, Google/Microsoft, guest
│   ├── auth.callback.tsx    OAuth / magic-link callback
│   ├── invite.$token.tsx    accept a project invite
│   ├── share.$token.tsx     expiring public share link (view-only)
│   ├── docs.tsx             151-topic guide
│   ├── status.tsx           public health page
│   ├── terms.tsx / privacy.tsx
│   └── _app.*               authenticated workspace:
│                            dashboard, projects, reports, report.$ref,
│                            kanban, graph, timeline, assets, members,
│                            queue, editor, export, audit, rules,
│                            project-settings, analytics, notifications,
│                            search, settings, profile, onboarding, api-center
├── mitigo/                  application layer
│   ├── api.server.js        Nitro API (~1900 lines): REST handlers, auth,
│   │                        permissions, SLA, webhooks, backups, health
│   ├── api.js               client API wrapper (auth headers, fetch)
│   ├── store.jsx            app state, auth session, realtime channel
│   ├── auth-ui.jsx          passwordless sign-in UI (OTP, link, OAuth, guest)
│   ├── shell.jsx            app chrome: header, hamburger drawer, search
│   ├── pages/               screen components (Dash, Work, People, Auth,
│   │                        Info, Share, Status, ApiCenter)
│   ├── cvss.js / cvss-calculator.jsx     CVSS 3.1 + 4.0 scoring
│   ├── connectors.js / connectors.jsx    OSV, KEV, NVD, EPSS
│   ├── metrics.js           dashboard + analytics aggregations
│   ├── charts.jsx / tracker-viz.jsx      SVG/D3 visualisations
│   ├── roles.js / access.js roles and the permission engine
│   ├── markdown.js / markdown.jsx        Markdown renderer
│   ├── export.js / importers.js          PDF/CSV/ZIP export, SARIF/CSV import
│   ├── compliance.js / digest.js / openapi.js
│   ├── crypto.server.js     scrypt + AES-256-GCM field encryption
│   ├── mailer.server.js     SMTP / Resend transport
│   ├── netguard.js          outbound URL guard (SSRF protection)
│   └── docs-content-*.js    the 151-topic guide content
├── integrations/supabase/   browser + server Supabase clients, auth middleware
├── server/                  TanStack Start server entry
└── test/                    Vitest suite (144 tests)

supabase/schema.sql          the full 26-table schema (run once on a fresh project)
drizzle/migrations/          0000–0010 incremental SQL migrations
firebase-app/                standalone Firebase SPA (Firestore rules, no functions)
docs/                        GUIDE, PRODUCTION, GOLIVE, VERCEL + assets/
scripts/                     go-live-check.mjs, qa-check.mjs, qa-guest.mjs
Dockerfile, docker-compose.yml   container deployment for both apps
render.yaml, vercel.json, apphosting.yaml, firebase.json   hosting configs
CODEBASE.md                  file-by-file map of the codebase
```

## Scripts

| Command                             | Purpose                                            |
| ----------------------------------- | -------------------------------------------------- |
| `npm run dev`                       | development server                                 |
| `npm run build`                     | production build (Cloudflare Worker by default)    |
| `NITRO_PRESET=vercel npm run build` | production build for Vercel                        |
| `npm run build:docker`              | Node-server build for Docker                       |
| `npm test`                          | Vitest suite (144 tests)                           |
| `npm run lint`                      | ESLint                                             |
| `npm run go-live -- <url>`          | automated go-live smoke check against a deployment |
| `npm run qa`                        | guest + HTTP QA checks                             |

`make install`, `make up`, `make firebase-deploy` and friends are also available
via the root `Makefile`.

## Live UAT builds

These are **test builds** for trying the app and for demos. They are not
production instances — the database is a free-tier Supabase project in
`eu-west-1`, and the Vercel/Render free tiers can spin down or pause.

| Build                     | URL                             | Notes                                                                                  |
| ------------------------- | ------------------------------- | -------------------------------------------------------------------------------------- |
| **Main app (Vercel)**     | https://mitigo-seven.vercel.app | real TanStack Start SSR app; `/docs`, `/status`, `/api/public/health`                  |
| **Main app (Render UAT)** | https://mitigo-uat.onrender.com | same app on Render free; spins down when idle (first load is slow)                     |
| **Firebase SPA (Spark)**  | https://mitigo-1bba9.web.app    | standalone Firebase build (`firebase-app/`) — Firestore rules only, no Cloud Functions |

To try it immediately without an account, open `/login` and choose
**Continue as guest** — the workspace stays in your browser's local storage.

> The UAT builds currently boot in **guest mode only**: the server needs
> `SUPABASE_SERVICE_ROLE_KEY` (and `MITIGO_ENCRYPTION_KEY`) set in the host's
> environment variables before real accounts and the database work. See
> [Remaining deployment work](#remaining-deployment-work) below.

## Remaining deployment work

Short list of what is **still open** before these UAT builds become a real
deployment. Full operator checklist: [`todo.md`](todo.md); hosting steps:
[`docs/VERCEL.md`](docs/VERCEL.md), [`deployment.md`](deployment.md).

### 1. Runtime secrets (blocks real accounts on UAT)

- [ ] Add `SUPABASE_SERVICE_ROLE_KEY` to the Vercel project (Settings →
      Environment Variables → Production + Preview) and redeploy.
- [ ] Add `SUPABASE_SERVICE_ROLE_KEY` + `MITIGO_ENCRYPTION_KEY` to Render
      (`render.yaml` already declares the keys; paste the values in the
      dashboard). Health should then report `database: ok: true`.
- [ ] Keep `MITIGO_ENCRYPTION_KEY` backed up offline — losing it makes
      encrypted asset-credential notes unreadable.

### 2. Auth providers

| Provider                      | State                  | What is still needed                                                                                                                                          |
| ----------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Email OTP (numeric code)      | code shipped           | Supabase → Auth → Email provider on; custom SMTP for reliable delivery (SPF/DKIM/DMARC)                                                                       |
| Magic link                    | code shipped           | same as above                                                                                                                                                 |
| **Google sign-in**            | button shipped         | Google Cloud OAuth client (Web) → redirect `https://<PROJECT_REF>.supabase.co/auth/v1/callback` → paste client ID + secret into Supabase → Providers → Google |
| **Microsoft sign-in**         | button shipped (Azure) | Entra ID app registration → redirect `https://<PROJECT_REF>.supabase.co/auth/v1/callback` → paste client ID + secret into Supabase → Providers → Azure        |
| Passkeys / WebAuthn, TOTP 2FA | not built              | needs Supabase project support + device testing                                                                                                               |

### 3. Firebase

- [ ] Enable **Google** and **Email/Password** in Firebase Authentication →
      Sign-in method (the SPA currently shows `auth/configuration-not-found`
      because providers are not enabled yet).
- [ ] Create the Firestore database (production mode) and deploy
      `firebase-app/firestore.rules`.
- [ ] Add the app's domains to **Authentication → Settings → Authorized domains**.
- [ ] Confirm the web config in `firebase-app/.env` and the `FIREBASE_TOKEN`
      repository secret used by the deploy workflow.
- [ ] Deploy: `cd firebase-app && npm install && npm run build && cd ..` then
      `firebase deploy --only hosting,firestore:rules` (Spark $0; do not enable
      Blaze).

### 4. Supabase project setup

- [ ] Run `supabase/schema.sql` once on the new project (SQL Editor → paste →
      Run → expect “Success. No rows returned”, then 26 tables in Schema
      Visualizer). See `docs/assets/setup-supabase-*.png`.
- [ ] Authentication → URL Configuration: Site URL + redirect URLs for both
      UAT hosts (`https://mitigo-seven.vercel.app`, `https://mitigo-uat.onrender.com`).
- [ ] Custom SMTP for OTP/invite email delivery.

### 5. User collaboration — invites and routing

Already in place: `POST /api/projects/:pid/invite` (7-day token, role-bound,
email-matched), `POST /api/invites/accept`, decline/revoke endpoints, the
`/invite/$token` route and the `/share/$token` expiring view-only link.

- [ ] Send the invite email automatically once SMTP is configured (the invite
      link is created today; delivery still relies on the mailer settings).
- [ ] Verify the invite → sign-in → join flow end-to-end on the UAT domain.
- [ ] Role-bound routing after accept (land on the invited project, not the
      dashboard).
- [ ] Bulk invite (CSV) and @mention groups — see `todo.md` §11 / §14.

### 6. Domain & hosting

- [ ] Buy the domain (deferred) and point DNS at Vercel/Render; update the
      Supabase Auth URLs and the Firebase authorized domains to match.
- [ ] Decide on **one** Vercel project: `mitigo` (live above) vs `mitigo-d6v2`
      — both currently build every push.

## Deployment

See [`deployment.md`](deployment.md) for Cloudflare Workers, Docker and
Firebase guides, [`docs/VERCEL.md`](docs/VERCEL.md) for Vercel, and
[`todo.md`](todo.md) for the full configuration checklist if you run your own
instance.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)
and the file-by-file map in [`CODEBASE.md`](CODEBASE.md). Security reports go
through [`SECURITY.md`](SECURITY.md) — please do not open public issues for
vulnerabilities. Changes are tracked in [`CHANGELOG.md`](CHANGELOG.md).

## License

[MIT](LICENSE) © Mitigo contributors.
