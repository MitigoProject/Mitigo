# Mitigo

[![CI](https://github.com/alham-rizvi/swift-shield-launchpad/actions/workflows/ci.yml/badge.svg)](https://github.com/alham-rizvi/swift-shield-launchpad/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)


**Report, fix, retest, close.** A vulnerability management workspace for
pentesters, developers, and project managers: Markdown findings with CVSS
3.1/4.0 scoring, live CVE intelligence (OSV, CISA KEV, NVD), D3 graph and
timeline views, a server-enforced workflow and permissions engine, API keys,
webhooks, and backups to storage you control.

Workspaces need a real account (email OTP, OAuth or magic link), or a
browser-local **guest workspace** (no account, stored only in this browser).
There is no public project browsing page.

## Repository layout

| Path | What |
|---|---|
| `src/` | Main app: TanStack Start (SSR React) + Supabase, API in `src/mitigo/api.server.js` |
| `firebase-app/` | Standalone Firebase SPA build (Firestore Security Rules, no Cloud Functions) |
| `Dockerfile`, `docker-compose.yml` | Container deployment for both apps |
| `CODEBASE.md` | File-by-file map of the codebase |
| `deployment.md` | Step-by-step deploy guides (Cloudflare, Docker, Firebase) |
| `SECURITY.md` | Vulnerability reporting policy and secure-deployment checklist |
| `todo.md` | Operator to-do list: domain, DNS, dashboard configuration, future features |

## Quick start

Requires Node 20+ (22 recommended, see `.nvmrc`).

```sh
git clone https://github.com/alham-rizvi/swift-shield-launchpad.git
cd swift-shield-launchpad
cp .env.example .env     # fill in YOUR OWN Supabase values (never commit .env)
npm install
npm run dev              # http://localhost:3000 (or your Vite port)
```

Or with Docker (both apps: main on `:8080`, firebase-app on `:8081`):

```sh
docker compose up -d --build
```

No API keys, tokens, or project credentials are hardcoded anywhere in this
repository - all configuration comes from environment variables documented in
`.env.example` (root) and `firebase-app/.env.example`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build (Cloudflare Worker + obfuscation) |
| `npm run build:docker` | Node-server build for Docker |
| `npm test` | Vitest suite |
| `npm run lint` | ESLint |

`make install`, `make up`, `make firebase-deploy` and friends are also
available via the root `Makefile`.

## Deployment

See `deployment.md` for Cloudflare Workers, Docker, and Firebase Hosting
guides, and `todo.md` for the full configuration checklist (domain purchase,
DNS records, Supabase/Firebase dashboard settings) if you are running your
own instance.
