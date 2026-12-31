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
  <a href="docs/GUIDE.md"><img alt="Guide topics" src="https://img.shields.io/badge/guide-163%20topics-84cc16" /></a>
  <a href="CHANGELOG.md"><img alt="Changelog" src="https://img.shields.io/badge/changelog-keep%20a%20changelog-blue" /></a>
</p>

---

## What it is

Mitigo tracks every vulnerability from first report to verified closure. Triage,
fix, retest and approval stay moving against SLA, with evidence and a
hash-chained audit trail.

A finding follows one clear path:

`Draft → Reported → Triaged → Assigned → In Progress → Fixed → Revalidation requested → Closure requested → Closed`

with side exits for risk acceptance, duplicates and false positives. Project
settings decide who may move a finding at each step.

## Screenshots

<p align="center">
  <img src="docs/assets/dashboard.png" alt="Dashboard" width="820" />
</p>
<p align="center"><sub><b>Dashboard</b>: reported this month, open now, overdue SLA, closed, average time to fix, and what needs attention.</sub></p>

|                                                                                                                                                                                          |                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Workspace navigation](docs/assets/workspace-nav.png) **Workspace navigation**: one drawer for Dashboard, Reports, Projects, Assets and Analytics, plus Team, Account and quota panels. | ![Finding](docs/assets/finding.png) **Finding page**: status pipeline, severity and CVSS, impact, steps to reproduce, developer chat, fix and close, ask for revalidation. |

![Analytics](docs/assets/analytics.png)
<sub><b>Analytics</b>: severity distribution, mean time to close, SLA burndown, asset heatmap, OWASP and CWE coverage.</sub>

![Dashboard trends](docs/assets/dashboard-trends.png)
<sub><b>Trends</b>: reported vs patched, open by severity, age of open findings, top vulnerability types, time to close by severity.</sub>

![Risk at a glance](docs/assets/risk-glance.png)
<sub><b>Risk at a glance</b>: reported vs patched over the month and live SLA health.</sub>

## Features

- **Rich findings**: Markdown with headings, tables and code, proof of concept
  evidence, attachments, CVSS 3.1 and 4.0 scoring, custom fields, templates.
- **Live CVE intelligence**: OSV, CISA KEV, NVD and EPSS lookups while you write,
  plus a Recent vulnerabilities feed you can search by product or keyword.
- **Personal appearance**: accent colour, font family, text size, dark, light or
  system theme, compact density and date formats, saved to your account.
- **Four tracker views**: table, Kanban board, graph with blast radius and hubs,
  and timeline. Saved filters, bulk triage, personal queues.
- **Workflow and roles**: 10 built-in roles, 16 permissions, custom roles,
  required fields per status, SLA rules with business-day calendars, two-person
  closure approval, revalidation and retest evidence.
- **Reporting**: executive dashboard, MTTR and SLA burndown, severity trends,
  heatmaps, OWASP and CWE coverage, branded PDF export, CSV and SARIF import,
  expiring public share links.
- **Collaboration**: developer chat separate from internal notes, comment
  reactions, watchers, project announcements, invites, approval quorum.
- **Integrations**: API keys with scopes and expiry, signed webhooks for Slack,
  Teams and Discord, backups to S3, WebDAV or your own server, audit log,
  health and status page, OpenAPI document.
- **Guest mode**: try a workspace with no account at all. Everything stays in
  your browser.

The app ships with a **163 topic guide** at `/docs`.

## Try the test builds

These are demo and testing builds, not production deployments. Free hosting can
be slow on the first load after a quiet period.

| Build             | Link                            |
| ----------------- | ------------------------------- |
| Main app (Vercel) | https://mitigo-seven.vercel.app |
| Main app (Render) | https://mitigo-uat.onrender.com |
| Firebase edition  | https://mitigo-1bba9.web.app    |

No account needed: open `/login` and choose **Continue as guest**.

## Quick start

Requires **Node 20+** (22 recommended).

```sh
git clone https://github.com/alham-rizvi/Mitigo.git
cd Mitigo
cp .env.example .env     # fill in your own Supabase project values
npm install
npm run dev
```

Or with Docker (main app on port 8080, Firebase edition on port 8081):

```sh
docker compose up -d --build
```

No keys, tokens or credentials are committed to this repository. Include your
own values in `.env`, and never commit that file.

## Tech stack

| Layer             | Choice                                                          |
| ----------------- | --------------------------------------------------------------- |
| UI                | React with TanStack Start (server rendered) and TanStack Router |
| Styling           | Tailwind CSS                                                    |
| Charts and graphs | SVG and D3                                                      |
| Backend           | Nitro server routes, Supabase (Postgres, Auth, Realtime)        |
| Documents         | pdfmake for PDF export                                          |
| Tests             | Vitest                                                          |
| Hosting           | Cloudflare Workers, Vercel, Render, Docker, Firebase            |

## Project structure

```
src/
  routes/      Pages: landing, sign in, invite, share links, guide,
               status, and the signed in workspace screens
  mitigo/      App logic: pages, state, charts, metrics, scoring,
               roles, import and export, encryption, mail
  integrations/ Supabase clients and auth middleware
  server/      Server entry
  test/        Test suite

supabase/      Database schema
drizzle/       Incremental database migrations
firebase-app/  Standalone Firebase edition
docs/          Guide, deployment notes and screenshots
scripts/       Checks and QA helpers
```

## Scripts

| Command                | Purpose                          |
| ---------------------- | -------------------------------- |
| `npm run dev`          | Development server               |
| `npm run build`        | Production build                 |
| `npm run build:docker` | Build for Docker                 |
| `npm test`             | Test suite                       |
| `npm run lint`         | Lint                             |
| `npm run go-live`      | Check a deployment before launch |

`make install`, `make up` and `make firebase-deploy` are also available.

## What's next

- Google and Microsoft sign in: buttons are ready, provider setup pending.
- Email one time codes and magic links: ready, needs a mail sender on the live builds.
- Invite emails sent automatically, and landing on the invited project after accepting.
- Firebase edition: turn on the sign in providers and publish the database rules.
- Custom domain.

The full list lives in [`todo.md`](todo.md).

## Documentation

- [`docs/GUIDE.md`](docs/GUIDE.md): the in app guide source
- [`deployment.md`](deployment.md): deployment instructions
- [`CODEBASE.md`](CODEBASE.md): file by file map of the code
- [`CHANGELOG.md`](CHANGELOG.md): release history
- [`SECURITY.md`](SECURITY.md): how to report a vulnerability

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Please report security issues
privately through [`SECURITY.md`](SECURITY.md) instead of opening a public
issue.

## License

[MIT](LICENSE) © Mitigo contributors.
