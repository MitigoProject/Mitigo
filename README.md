<p align="center">
  <img src="docs/assets/logo.png" alt="Mitigo" width="140" />
</p>

<h1 align="center">Mitigo</h1>

<p align="center">
  <b>Report, fix, retest, close.</b><br/>
  A vulnerability management workspace for pentesters, developers, and project managers.
</p>

<p align="center">
  <a href="https://github.com/MitigoProject/Mitigo/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/MitigoProject/Mitigo/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="License: Proprietary" src="https://img.shields.io/badge/license-proprietary-red.svg" /></a>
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
- **Migi, the assistant**: optional and off until you add a free provider key.
  Paste a Burp request, a curl command or a terminal transcript and it drafts the
  report; ask it about the guide and it answers from the shipped docs. It only
  proposes (empty fields fill, a change to a written field is a struck-through
  diff you accept), never renames a finding, never saves, and refuses prompt
  injection, jailbreaks and any request to print a secret. `npm run qa:ai` runs
  the adversarial harness.
- **Guest mode**: try a workspace with no account at all. Everything stays in
  your browser.

The app ships with a **170 topic guide** at `/docs`.

## Quick start

This app is meant to be run locally against your own Supabase project. No
public hosting is required or shipped.

Requires **Node 20+** (22 recommended).

```sh
git clone https://github.com/MitigoProject/Mitigo.git
cd Mitigo
cp .env.example .env     # fill in your own Supabase project values
npm install
npm run dev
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
| Hosting           | Local (Nitro server), your own Supabase project                 |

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
docs/          Guide, setup notes and screenshots
scripts/       Checks and QA helpers
```

## Scripts

| Command         | Purpose                                             |
| --------------- | --------------------------------------------------- |
| `npm run dev`   | Development server                                  |
| `npm run build` | Production build                                    |
| `npm test`      | Test suite                                          |
| `npm run lint`  | Lint                                                |
| `npm run qa`    | Guest, collab, security and AI-injection QA scripts |

`make install`, `make dev`, `make build` and `make test` wrap the same commands.

## What's next

- Google and Microsoft sign in: buttons are ready, provider setup pending.
- Email one time codes and magic links: ready, needs a mail sender configured.
- Invite emails sent automatically, and landing on the invited project after accepting.

The full list lives in [`todo.md`](todo.md).

## Documentation

- the in-app guide at `/docs` (source in `src/mitigo/docs-content-*.js`)
- [`deployment.md`](deployment.md): local setup instructions
- [`CODEBASE.md`](CODEBASE.md): file by file map of the code
- [`CHANGELOG.md`](CHANGELOG.md): release history
- [`SECURITY.md`](SECURITY.md): how to report a vulnerability

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Please report security issues
privately through [`SECURITY.md`](SECURITY.md) instead of opening a public
issue.

## License

[Proprietary](LICENSE) © Alham Rizvi. All rights reserved. Copying, reuse or redistribution of this project, in whole or in part, requires written permission.
