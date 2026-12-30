# Deploy the real Mitigo app on Vercel (free Hobby tier)

Vercel runs the **real** TanStack Start SSR app (38 routes + the `/api/*`
backend) as a single Vercel Function — no Docker, no server to babysit, no
cold-start sleep like Render. `vercel.json` at the repo root wires it up:

```json
{
  "framework": null,
  "buildCommand": "NITRO_PRESET=vercel npm run build",
  "installCommand": "npm ci",
  "outputDirectory": ".vercel/output"
}
```

`NITRO_PRESET=vercel` makes Nitro emit the Vercel Output API v3 bundle
(`.vercel/output/functions/__server.func`). Locally that build already works:
`/`, `/login` and `/docs` return 200 SSR HTML, `/api/public/health` returns
JSON.

## 1. Import the repo

1. https://vercel.com/new → **Import** `alham-rizvi/Mitigo`.
2. Framework preset: **Other** (`vercel.json` sets `framework: null`).
3. Leave build/install/output as the defaults — they come from `vercel.json`.

## 2. Environment variables

Project → **Settings → Environment Variables** (Production + Preview):

| Key | Value |
|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | publishable/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (secret) |
| `MITIGO_ENCRYPTION_KEY` | `openssl rand -hex 32` (64 hex chars) |
| `VITE_SUPABASE_URL` | same as `SUPABASE_URL` (baked at build time) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | same as `SUPABASE_PUBLISHABLE_KEY` |
| `VITE_SUPABASE_PROJECT_ID` | `<project-ref>` |
| `MITIGO_MAIL_FROM` | optional (invites/digests) |

The `VITE_*` values are read at **build** time, so they must be set before the
first deploy. The rest are read at runtime by the function.

## 3. Supabase Auth URLs

Supabase → **Authentication → URL Configuration**:

- **Site URL**: `https://<project>.vercel.app`
- **Redirect URLs**: add `https://<project>.vercel.app/auth/callback`
- Providers → Email (and Google / Microsoft if you want them)

## 4. Region

Functions run in `iad1` (US East) by default. Your Supabase database is
`eu-west-1` (Ireland), so set the function region to **`dub1`**
(Project → Settings → Functions → Region) for lower latency to Postgres.

## What "free" means here (read this)

The Hobby tier is generous — **1M function invocations, 100 GB transfer,
4,000 GB-hours memory per month**, 200 projects, HTTPS + custom domain — but
two terms matter for a business tool:

- **Hobby is for personal, non-commercial use only** (Vercel Terms of Service
  §4). A commercial deployment needs Pro ($20/user/month).
- **Hobby-trial content may be used for AI model training** (Terms §3); a paid
  Pro plan opts out by default.

If Mitigo is a product you sell, budget for Pro or use Firebase App Hosting /
Render accordingly.

## Custom domain

Project → **Settings → Domains → Add** → enter your domain, add Vercel's DNS
records (A `76.76.21.21` for the apex, or CNAME `cname.vercel-dns.com` for a
subdomain), then repeat step 3 with the new URL.

## Connected project (this repo)

The project `mitigo` is already created on the Hobby team and linked to
`alham-rizvi/Mitigo` (`main` → production):

- Project ID: `prj_V00kBY8qP5BoC9IyjBflWZxAb8zw`
- Build command: `NITRO_PRESET=vercel npm run build`
- Install command: `npm ci`
- Output directory: `.vercel/output`
- Region: `iad1` (default) — switch to `dub1` if the DB is `eu-west-1`
- Env vars set (Production/Preview/Development): `SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY`, `MITIGO_ENCRYPTION_KEY` (sensitive),
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `VITE_SUPABASE_PROJECT_ID`.

Still required for a fully working backend: `SUPABASE_SERVICE_ROLE_KEY`
(Supabase dashboard → Project Settings → API keys → `service_role`).

### First deploy (test) — 2026-12-30

- Deployment `dpl_4q93YyYpkJTzBL4wYZbauMJ6t3uu` — `READY` in 33 s, built from
  `main` @ `639a3cc`, region `iad1`.
- Live: https://mitigo-seven.vercel.app (also
  `mitigo-alhams-projects-66fb3b93.vercel.app`).
- Verified: `/` 200 SSR, `/login` 200, `/docs` 200 (151 topics),
  `/api/public/projects` 200 `{"projects":[]}`, `/api/public/health` 200
  `degraded` (`database ok:false` — expected until
  `SUPABASE_SERVICE_ROLE_KEY` is added).
- Git auto-deploy is **off** for this project (`createDeployments: disabled`),
  so new pushes to `main` do not deploy by themselves — trigger a deployment
  explicitly (Vercel UI → Redeploy, or the Vercel API).
