# Production on Firebase App Hosting + Supabase

Ship the real Mitigo app (TanStack Start SSR + the `/api/*` backend, data and
auth in Supabase) to a public HTTPS URL, for free while you get started.

**Stack**

| Piece | What runs | Where |
|---|---|---|
| App + API | Mitigo main app (SSR Node server in `.output/`) | Firebase **App Hosting** (Cloud Run under the hood) |
| Database + Auth | Postgres, Auth, Realtime | **Supabase** project `jskzfuypxjoxidxigdjq` |
| Static SPA (optional) | `firebase-app/` demo build | Firebase **Hosting** site `mitigo-1bba9` |

You get a working URL straight away at
`https://mitigo--mitigo-1bba9.us-central1.hosted.app` (App Hosting) and
`https://mitigo-1bba9.web.app` (Hosting). Add your own domain later with a
CNAME — nothing in the code depends on the domain.

---

## Before you start (one-time, in dashboards)

### 1. Firebase: Blaze plan

App Hosting requires Blaze (pay-as-you-go). With one small backend it costs
cents per month; set a budget alert in Google Cloud.

### 2. Supabase: create the schema

Open your Supabase project **jskzfuypxjoxidxigdjq** →
**SQL Editor → New query**, paste the entire contents of
[`supabase/schema.sql`](../supabase/schema.sql) (it is every
`drizzle/migrations/*.sql` file, in order) and click **Run**.

It creates 26 tables, 65 indexes and the RLS policies, and creates the private
`attachments` Storage bucket (`0013_file_storage.sql`). It is safe to run once
on a brand-new project, and safe to re-run after pulling new migrations (every
statement is `if not exists` / idempotent). To regenerate the file after a
migration change:

```bash
node scripts/build-schema-sql.mjs
```

If you only want the newest migration on an existing project, run
`drizzle/migrations/0013_file_storage.sql` on its own in the SQL editor. Without
it, uploads above roughly 2 MB still work through the inline path but cannot
exceed the API request ceiling; with it, attachments up to 25 MB go straight
from the browser to Storage.

### 3. Supabase: authentication

In **Authentication**:

- **Providers → Email**: enable.
- **URL Configuration**: set **Site URL** to your App Hosting URL and add
  redirect URLs:
  - `https://mitigo--mitigo-1bba9.us-central1.hosted.app/**`
  - `https://mitigo-1bba9.web.app/**` (only if you use the SPA build)
  - your future custom domain, e.g. `https://mitigo.example.com/**`
- Optional: Google / Microsoft providers (see `deployment.md`, Step 1).

Anonymous pages load without this, but sign-in and any database call fail
until the schema (step 2) exists and the URLs match.

### 4. Firebase: create the App Hosting backend

Easiest: **Firebase console → Build → App Hosting → Get started**.

- Region: **europe-west4 (Netherlands)** — closest to your Supabase database
  (`eu-west-1`, Ireland). App Hosting supports `us-central1`, `us-east4`,
  `us-east5`, `asia-east1`, `asia-southeast1`, `europe-west4`.
- Repository: `alham-rizvi/Mitigo`, live branch `main`.
- Root directory: `/` (the repo root — that is where `apphosting.yaml` is).
- Runtime: Node 22.
- Enable automatic rollouts (so every push to `main` deploys).

The first build reads `apphosting.yaml`: it forces `NITRO_PRESET=firebase-app-hosting`,
bakes the `VITE_SUPABASE_*` values into the client bundle, and points the
server at your Supabase URL.

### 5. Firebase: two secrets

The server needs two values that must not live in git. Create them in
**Firebase console → App Hosting → your backend → Settings → Environment →
Add new → Secret**, or with the CLI:

```bash
firebase login
firebase apphosting:secrets:set SUPABASE_SERVICE_ROLE_KEY
# paste the service_role key from Supabase > Project Settings > API
firebase apphosting:secrets:set MITIGO_ENCRYPTION_KEY
# generate with: openssl rand -hex 32
firebase apphosting:secrets:grantaccess SUPABASE_SERVICE_ROLE_KEY
firebase apphosting:secrets:grantaccess MITIGO_ENCRYPTION_KEY
```

Then trigger a rollout (push to `main`, or **Rollout → Create rollout** in the
console). Without `SUPABASE_SERVICE_ROLE_KEY` the pages still load but every
`/api/*` call returns 500; the server logs a clear warning at boot.

---

## Verify

```bash
npm run go-live -- https://mitigo--mitigo-1bba9.us-central1.hosted.app
```

Then open the site, create an account with an email code, create a project,
and file a test finding. If that works end to end you are live.

## Custom domain later

Firebase console → App Hosting → backend → **Settings → Add custom domain**.
Firebase shows the DNS records (a CNAME for a subdomain, or A/TXT records for
an apex). Add them at your registrar, wait for the certificate, then add the
domain to Supabase **Authentication → URL Configuration** as in step 3.

---

## Other ways to build the same code

| Target | Command | Output |
|---|---|---|
| Cloudflare Workers (default) | `npm run build` | `.output/` worker |
| Firebase App Hosting | `NITRO_PRESET=firebase-app-hosting npm run build` | `.output/` + `.apphosting/bundle.yaml` |
| Docker / Render / VPS | `npm run build:docker` | `.output/server/index.mjs` (Node server) |

`vite.config.ts` picks the Nitro preset from `NITRO_PRESET`; CI and the
Dockerfile keep their presets.

`firebase-app/` is the separate **static Firestore SPA** — the only Firebase
target that runs on the **free Spark plan** (no Blaze, no card):

- free on Spark: Hosting (static, 10 GB, 360 MB/day egress), Firestore
  (1 GiB, 50K reads / 20K writes per day), Auth (50K MAU)
- **not** available on Spark: App Hosting, Cloud Run, Cloud Build, Cloud
  Functions, Cloud Storage, Secret Manager — they all require Blaze

Deploy it with `firebase deploy --only hosting,firestore:rules,firestore:indexes`
(or the manual workflow `.github/workflows/firebase-deploy.yml`). The web
config is read from Hosting's reserved `/__/firebase/init.json`, so there is
nothing to paste; the composite index for the dashboard query ships in
`firebase-app/firestore.indexes.json`.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Pages load, every action returns 500 | `SUPABASE_SERVICE_ROLE_KEY` not set on the backend (step 5). |
| Sign-in loops back to login | Supabase **Site URL / redirect URLs** don't match the served URL (step 3). |
| Build fails: missing `package-lock.json` | App Hosting needs the lockfile; `package-lock.json` is committed at the root. |
| Wallet endpoint works but health page shows degraded | `api.osv.dev` / `nvd.nist.gov` blocked by the sandbox, or no `NVD_API_KEY`. |
| `firebase deploy` uploads nothing for Hosting | `firebase.json` must use `"public"`, not `"publicDir"` (fixed in this repo). |
