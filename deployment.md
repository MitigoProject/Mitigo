# Deploy Mitigo for free

This guide takes you from this repository to a live Mitigo instance on free
tiers only: **your own Supabase project** for data and auth, **Cloudflare
Workers** for hosting. (A standalone Firebase build and a Docker kit are
included too; see the Firebase and Docker sections below.) Everything below
is free within the published free-tier limits (Supabase free: 500 MB
database, 1 GB file storage equivalent, 50k monthly active users;
Cloudflare Workers free: 100k requests/day).

Mitigo is a plain Vite + TanStack Start + Nitro application. There are no
third-party build presets and no hosted-service lock-in: `npm run build`
produces a Cloudflare Worker, `npm run build:docker` a Node server, and
`firebase-app/` a static SPA.

## What you need

- A GitHub account with this repo pushed (for Cloudflare's Git integration),
  or a local clone if you prefer deploying from your machine.
- A free Supabase account (supabase.com).
- A free Cloudflare account (cloudflare.com).
- Node 20+ locally only if you deploy by hand.

## Step 1: Create your own Supabase project

1. Go to supabase.com, sign in, and create a new project (free tier is fine).
   Pick a region near your users.
2. Wait for provisioning, then open **Project Settings > API** and note:
   - Project URL (`SUPABASE_URL`, e.g. `https://abcdefghijk.supabase.co`)
   - `anon` / publishable key (`SUPABASE_PUBLISHABLE_KEY`)
   - `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`) — secret, server only.
   - The project ref (`SUPABASE_PROJECT_ID`).
3. Create the schema. In the Supabase dashboard open **SQL Editor** and run,
   in order, the two migration files from this repo:
   - `drizzle/migrations/0000_migration.sql`
   - `drizzle/migrations/0001_live_updates_doorbell.sql`

   That creates every table Mitigo needs (profiles, projects, members,
   invites, assets, reports, comments, files, audit, notifications, rules,
   API keys, webhooks, backup destinations). Evidence files are stored in
   Postgres, so there is no Storage bucket to create.
4. Configure authentication in **Authentication**:
   - **Providers > Email**: enabled (sign-in links / password flows use it).
   - **URL Configuration**: set **Site URL** to your future domain, e.g.
     `https://mitigo.yourdomain.com` (or the `*.workers.dev` URL from step 3
     if you deploy there first).
   - **Redirect URLs**: add `https://<your-domain>/auth/callback` and
     `https://<your-domain>/invite/*`.

### Enable Google and Microsoft sign-in (optional, your own providers)

The login page already has **Continue with Google** and **Continue with
Microsoft** buttons wired to Supabase Auth's native OAuth providers. Each provider just
needs its client credentials entered in your Supabase project. Firebase keys
are not used: Mitigo sessions, profiles, and API tokens are built on Supabase
Auth, so Google/Microsoft are enabled directly there.

**Google**

1. In Google Cloud Console (console.cloud.google.com): create/select a
   project, go to **APIs & Services > Credentials**, and create an
   **OAuth client ID** of type **Web application**.
2. Under **Authorized redirect URIs**, add:
   `https://<PROJECT_REF>.supabase.co/auth/v1/callback`
   (your project ref is the subdomain in your `SUPABASE_URL`).
3. Copy the **Client ID** and **Client secret**.
4. In Supabase Dashboard: **Authentication > Providers > Google**. Enable it
   and paste the Client ID and Client Secret. Save.

**Microsoft (Entra ID)**

1. In the Azure Portal (portal.azure.com): **App registrations > New
   registration**. Name it e.g. `Mitigo`, account types: choose
   "Accounts in any organizational directory and personal Microsoft accounts"
   for work + personal accounts, or a single tenant for organization-only.
2. **Authentication > Add platform > Web**: redirect URI
   `https://<PROJECT_REF>.supabase.co/auth/v1/callback`.
3. **Certificates & secrets > New client secret**: copy the secret value
   (shown once).
4. Copy the **Application (client) ID** from the Overview page.
5. In Supabase Dashboard: **Authentication > Providers > Azure**. Enable it
   and paste Client ID and Client Secret. For **Tenant**: use `common` for
   work + personal accounts, or your directory (tenant) ID for
   organization-only sign-in. Save.

Nothing is pasted into this repository or chat: the four values live only in
the Supabase provider settings. If a provider is not enabled yet, its button
shows a short "not configured yet" message instead of failing silently.

## Step 2: Configure environment variables

Mitigo reads these variables (see `CODEBASE.md` for the full list):

| Variable | Where | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | build time | Supabase URL baked into the browser bundle |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | build time | anon/publishable key for the browser |
| `VITE_SUPABASE_PROJECT_ID` | build time | project ref for the browser |
| `SUPABASE_URL` | runtime secret | server-side Supabase URL |
| `SUPABASE_PUBLISHABLE_KEY` | runtime secret | server-side publishable key |
| `SUPABASE_PROJECT_ID` | runtime secret | server-side project ref |
| `SUPABASE_SERVICE_ROLE_KEY` | runtime secret | **required**; DB access for the API |
| `NVD_API_KEY` | runtime secret (optional) | higher NVD rate limits |

The repo-root `.env.example` is a copy-me template documenting every variable; fill in your own values there and never commit a real `.env`.

Important: `VITE_*` variables are read when the app is **built**, so they must
be present in the build environment, not just at runtime. The `SUPABASE_*`
server variables are read at runtime and should be stored as secrets.

If `SUPABASE_SERVICE_ROLE_KEY` is missing, every database-backed API call
returns a 500 while anonymous pages still load. That is the single most
common deployment mistake.

## Step 3: Deploy to Cloudflare Workers

The build (`npm run build`) produces a Nitro Cloudflare Worker in `.output/`
plus an obfuscated client bundle. Create a `wrangler.toml` at the repo root:

```toml
name = "mitigo"
main = ".output/server/index.mjs"
compatibility_date = "2025-01-01"

[assets]
directory = ".output/public"
binding = "ASSETS"
```

### Option A: Git integration (recommended, zero local Node)

1. In Cloudflare, go to **Workers & Pages > Create > Workers** (or
   **Import a repository** if offered) and connect this GitHub repository.
2. Build settings:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
3. Add the `VITE_SUPABASE_*` variables under **Settings > Build variables**
   (build-time) with your values from Step 1.
4. After the first build succeeds, add the runtime secrets under
   **Settings > Variables and Secrets** (or run
   `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY` locally):
   `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PROJECT_ID`,
   `SUPABASE_SERVICE_ROLE_KEY`, and optionally `NVD_API_KEY`.
5. Every push to the connected branch redeploys automatically.

### Option B: Deploy from your machine

```bash
npm ci
# create a .env with the VITE_SUPABASE_* values (see .env handling below)
npm run build
npx wrangler login
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npx wrangler secret put SUPABASE_PROJECT_ID
npx wrangler deploy --config .output/server/wrangler.json
```

`wrangler` is fetched on demand by `npx`; no global install needed. For a
local production preview before deploying, `npx wrangler dev` serves the
exact built Worker.

### Custom domain (optional, free)

Cloudflare Dashboard > your Worker > **Settings > Domains & Routes > Add
Custom Domain**. If your DNS is on Cloudflare this is two clicks; the domain
must then also be added as the Supabase **Site URL** (Step 1.4).

## Step 4: Connect things correctly (checklist)

- [ ] Supabase **Site URL** equals your deployed domain.
- [ ] Redirect URLs include `/auth/callback` (and `/invite/*`).
- [ ] `VITE_SUPABASE_*` were set **before** the build that produced the
      current deployment (rebuild after changing them).
- [ ] Runtime secrets present, especially `SUPABASE_SERVICE_ROLE_KEY`.
- [ ] Open the site, create an account, finish onboarding, create a project,
      file a test finding. If creation works end to end, you are done.

## Troubleshooting

- **Pages load but every action fails with 500**: `SUPABASE_SERVICE_ROLE_KEY`
  (or the other runtime secrets) are missing. Check
  **Workers > Settings > Variables and Secrets**, add them, redeploy.
- **Login loops back to the login page**: Supabase Site URL / redirect URLs
  do not match the deployed domain. Fix in Supabase **Authentication > URL
  Configuration**, then sign out everywhere and retry.
- **Blank page after deploy**: usually stale build-time env. Rebuild with the
  `VITE_SUPABASE_*` variables present in the build environment.
- **"Sign in required" on `/api/state` while logged in**: the browser bundle
  was built against a different Supabase project than the runtime secrets.
  Make build-time and runtime values match, rebuild, redeploy.
- **API rate limits from NVD**: add `NVD_API_KEY` (free from nvd.nist.gov).
- **Check a production deploy locally**: `npm run build` then
  `npx wrangler dev`; Worker logs stream with `npx wrangler tail`.

## Alternative: the Firebase build (`firebase-app/`)

The repo also contains a complete client-side Firebase version of Mitigo
(`firebase-app/`): Firebase Auth (Google + Email/Password), Firestore with
`firestore.rules`, realtime `onSnapshot` UI, and Firebase Hosting config in
the repo-root `firebase.json`. It needs no Cloud Functions, so it runs on the
Spark (free) plan. Build it with `cd firebase-app && npm install && npm run
build`, then deploy from the repo root with
`firebase deploy --only hosting,firestore:rules` after enabling the Google
and Email/Password providers in the Firebase console. Full steps, emulator
workflow, and the data model are in `firebase-app/README.md`.

## Docker (both apps, full command sequence)

Everything needed is in the repo: `Dockerfile` (main app, Node runtime),
`firebase-app/Dockerfile` + `firebase-app/nginx.conf` (Firebase SPA),
`docker-compose.yml` (both services), `.dockerignore` files, and
`.env.example` (every environment variable, documented).

Prerequisites: Docker with Compose v2, and your own Supabase project values
from Step 1 above (project URL, publishable key, project ref, service role
key). For the Firebase service, fill in your own `VITE_FIREBASE_*` values in
`firebase-app/.env` (see `firebase-app/.env.example`); there are no committed
defaults. Firebase Auth/Firestore work from any origin whose domain is
authorized in the Firebase console.

### Clone, configure, run everything

```bash
git clone https://github.com/alham-rizvi/Mitigo.git
cd Mitigo

cp .env.example .env
# edit .env: paste your Supabase URL, publishable key, project ref and
# service role key (VITE_* and SUPABASE_* pairs must be the same project)

docker compose up -d --build
docker compose ps
curl http://localhost:8080/api/public/health
```

You now have:

- Main Mitigo app at **http://localhost:8080** (TanStack SSR + Supabase,
  built with the obfuscated client bundle; `GET /api/public/health` is its
  Docker healthcheck)
- Firebase SPA at **http://localhost:8081** (nginx serving `firebase-app/dist`)

Day-to-day commands:

```bash
docker compose logs -f mitigo          # follow main app logs
docker compose restart mitigo          # restart one service
git pull && docker compose up -d --build   # update and rebuild
docker compose down                    # stop everything
```

### Without Compose (plain Docker)

```bash
# Main app
docker build -t mitigo .
docker run -d --name mitigo --env-file .env -p 8080:3000 --restart unless-stopped mitigo

# Firebase SPA
docker build -t mitigo-firebase ./firebase-app
docker run -d --name mitigo-firebase -p 8081:80 --restart unless-stopped mitigo-firebase
```

### Notes

- `VITE_*` values are baked in at build time. After changing them in `.env`,
  rebuild (`docker compose up -d --build`). Runtime `SUPABASE_*` values come
  from `--env-file`/Compose `env_file` and need only a restart.
- For a real domain, put any reverse proxy (Caddy, Traefik, nginx) in front
  for HTTPS termination, and add that domain to Supabase
  **Authentication > URL Configuration** (Site URL + `/auth/callback`
  redirect) and, for the Firebase SPA, to Firebase console
  **Authentication > Settings > Authorized domains**.
- The main app image runs the Nitro node-server build
  (`vite.config.docker.ts`, `npm run build:docker`) as a plain Node process
  on port 3000 — no worker runtime needed.

## Cost summary

| Piece | Free tier | Enough for |
|---|---|---|
| Supabase | 500 MB DB, 50k MAU | small teams and demos |
| Cloudflare Workers | 100k requests/day | small teams comfortably |
| GitHub | free repo | source + auto-deploy trigger |

Total: $0. Upgrade only if you outgrow the free limits.

## Security considerations

See `SECURITY.md` for the full policy: responsible disclosure, in-scope components, the codebase's built-in controls (server authorization, SSRF guard, encrypted/masked secrets, CSV formula protection, rate limits, security headers, Firestore rules), and a secure deployment checklist.

Quick rules:

- **Never commit `.env`** - it is gitignored; `.env.example` is the committed template with placeholder values only
- **Keep secrets server-side** - `SUPABASE_SERVICE_ROLE_KEY` must never be exposed to the browser; `VITE_*` / Firebase web config values are public client identifiers by design
- **HTTPS in front of Docker deployments** - put a reverse proxy with TLS in front of the compose services
- **Firebase rules are the boundary** - deploy `firestore.rules` together with the SPA so membership checks are enforced server-side by Firestore
- **Rotate any key that was ever pasted into a chat, screenshot, or public issue**

## 2026-12-30 update: guest mode and public pages removed

Guest login ("Continue as guest" / resume) and the "Explore public projects"
page were removed: the landing get-started actions now go straight to
Create account / Sign in, and every workspace needs a real account. The
guest engine (`src/mitigo/guest.js`) and its tests were deleted. The
sanitized public API endpoints (`/api/public/projects`, `/api/public/health`,
`/api/public/stats`, `/api/public/cve/:id`) remain machine-readable
endpoints.

**Repo hygiene for public release**: added `SECURITY.md` (responsible
disclosure + checklist), a root `Makefile` and `.nvmrc` (Node 22) plus
`engines` in `package.json`, a documented `.env.example`, and a refreshed
`CODEBASE.md`. `.env` stays gitignored; `.env.example` carries placeholders
only.

## 2026-12-30 update: guest mode restored (public pages stay removed)

Guest login is back: the landing page has a **Continue as guest** button and
the sign-in page offers Continue as guest / resume by guest ID. Guest
workspaces are stored only in the browser (localStorage, roughly 5 MB) under
a guest ID; they never touch the server, so **no extra env vars or migrations
are needed** and Docker/Cloudflare deployments are unchanged. The "Explore
public projects" page stays removed - what returns is only the local guest
workspace plus the guestAccess rule on public project summaries
(`/api/public/projects`). Operators who want zero guest usage can simply not
link to it; there is no server-side toggle. The same update restyles `/docs`
to a GitBook-like theme (Inter font, no operator action) and expands the
in-app guide to 145 topics covering every shipped feature.

## 2026-12-30 update: plain build, no hardcoded config

All preset packages and vendor-specific files are removed: the build now uses plain
`@tanstack/react-start` + `nitro/vite` + Tailwind/tsconfig-paths plugins in
`vite.config.ts` / `vite.config.docker.ts` (identical output layout), the
unused vendor auth stub and preview-storage broker are deleted (Supabase
auth now uses plain localStorage), and `bun.lock`/`bunfig.toml` are gone -
npm (`package-lock.json`) is the lockfile of record. A real `.env` that was
tracked in git was untracked and `.env` is now gitignored; the Firebase build
reads its config only from `VITE_FIREBASE_*` environment variables (no
committed project defaults). See `todo.md` for the full operator checklist
(domain, DNS, dashboard configuration) and the future-feature roadmap.

## Go-live verification

After deploying (any target), run the automated §7 checks against the
live domain and then walk the manual boxes in order:

```bash
npm run go-live -- https://yourdomain
# with an API key:
npm run go-live -- https://yourdomain --key mtg_xxx --project <project-id> --create-draft
```

The full runbook - pre-flight (migrations 0000-0009 applied, env,
Supabase Auth providers/redirects, custom SMTP), every manual box from
`todo.md` section 7 (OTP inbox+spam, Google/Microsoft sign-in, invite
end-to-end, API key curl checks, backup destination Run, webhook Test
at a request bin, Firebase domain test, mobile pass) and rollback
notes - lives in [`docs/GOLIVE.md`](docs/GOLIVE.md).

Docker images are also published to GHCR on version tags
(`vX.Y.Z` -> `ghcr.io/alham-rizvi/mitigo:<tag>` and
`ghcr.io/alham-rizvi/mitigo-firebase:<tag>`) by
`.github/workflows/docker-publish.yml`; PRs build both images without
pushing (`.github/workflows/docker-build.yml`).

## Free public UAT (Render)

One-click deploy of the main app on Render's free tier (Docker):

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/alham-rizvi/Mitigo)

1. Merge the branch containing `render.yaml`, then click the button above (or go to render.com -> New -> Blueprint and point it at this repo).
2. Render reads `render.yaml`, builds the `Dockerfile`, and prompts for the env vars. **All of these are needed for the real multi-user app** (the server refuses to serve gated routes without them):
   - `SUPABASE_URL` - `https://<project-ref>.supabase.co`
   - `SUPABASE_PUBLISHABLE_KEY` - the publishable/anon key (**required by `auth-middleware.ts` on every request**; leaving it blank makes every gated route 500)
   - `SUPABASE_SERVICE_ROLE_KEY` - secret; the API reads/writes the DB with it
   - `MITIGO_ENCRYPTION_KEY` - `openssl rand -hex 32` (64 hex chars); encrypts credential notes at rest
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` - build-time, baked into the browser bundle (Render passes env vars as Docker build args, so these reach `npm run build:docker`)
   - optional `MITIGO_MAIL_FROM` / SMTP or Resend for invite + digest email

   Leave the Supabase pair blank only if you want a **guest-mode demo** (`Continue as guest`, data in localStorage). Leave the VITE_ pair blank for a guest-mode-only demo: the app boots without Supabase and **Continue as guest** works, while email/OAuth sign-in shows a not-configured message.
3. You get a public URL like `https://mitigo-uat.onrender.com`. Free services spin down when idle and cold-start in about a minute; the `/api/public/health` health check keeps Render honest about deploys.
4. Add `https://mitigo-uat.onrender.com/auth/callback` to Supabase Auth redirect URLs (and set it as the Site URL for a demo-only project).

For a guest-mode-only walkthrough you can leave the Supabase values empty - the app boots in guest mode with data stored in each visitor's browser. Fill them to run the real multi-user app against your Supabase project.

**Existing Render service:** if `mitigo-uat` was created before these keys existed, open the service -> **Environment** and add the missing ones (`SUPABASE_PUBLISHABLE_KEY` is the one that is usually missed), then **Manual Deploy -> Deploy latest commit** so the `VITE_*` build args are re-baked.

**Keep-awake and live-refresh workflows:** Render free services spin down after ~15 minutes idle, and a deployment can sit on an older commit. Two scheduled workflows handle both:

- `.github/workflows/keep-uat-awake.yml` pings the UAT `/api/public/health` endpoint **once a minute for five minutes** every five minutes. GitHub Actions does not honour an every-minute cron (`* * * * *` is treated as roughly once every five minutes), so the cron is `*/5` and the minute-by-minute pings happen inside the job. A cold wake takes about a minute; the job retries each minute. Set a repository variable `UAT_URL` if your service URL differs from `https://mitigo-uat.onrender.com`.
- `.github/workflows/refresh-live.yml` runs every five minutes and, once a minute inside the job, checks whether the Vercel production deployment is on the current `main` commit, redeploys from `main` when it is behind (or the deployment reports missing server settings), and dispatches `keep-uat-awake` when Render is asleep. It needs the repository secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`; without them it only reports. Optional variables: `VERCEL_URL`, `UAT_URL`, `FIREBASE_URL`.

Note GitHub may delay scheduled runs and auto-disables scheduled workflows after 60 days without repository activity. Observed on this repo on 2026-12-31: the keep-awake workflow, on the old every-10-minutes cron, ran only **twice in seven hours** (00:33 and 19:25 UTC), which is why the free Render instance was asleep when people opened it. GitHub's scheduler throttles busy repos and newly added workflows, so a cron is best-effort, not a guarantee of "every minute". For a real every-minute guarantee point a free external uptime monitor (UptimeRobot, cron-job.org, Better Stack, etc.) at `https://mitigo-uat.onrender.com/api/public/health` and at `https://mitigo-seven.vercel.app/api/public/health`; the workflows stay as the in-repo fallback and the redeploy path.

**A healthy-looking site can still be missing its backend secret.** If `SUPABASE_SERVICE_ROLE_KEY` is absent from the host, pages load and sign-in works, but every database-backed API call fails — `GET /api/public/health` answers `"status":"degraded"` with `database.ok:false`, and, on current builds, `misconfigured:true` plus the `missing` variable names. `/api/public/invite/<token>` returns `503` (database unreachable) rather than a misleading `404`. Check `/status` or `curl <site>/api/public/health` first whenever "the links are invalid" or "nothing saves".
