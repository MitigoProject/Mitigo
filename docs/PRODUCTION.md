# Production-grade local setup (Supabase + your own machine)

Run the real Mitigo app (TanStack Start SSR + the `/api/*` backend, data and
auth in Supabase) on your own machine. The app is not hosted publicly any more:
the Vercel, Render, Firebase App Hosting and Docker targets were removed from
this repository.

**Stack**

| Piece           | What runs                                                                       | Where                         |
| --------------- | ------------------------------------------------------------------------------- | ----------------------------- |
| App + API       | Mitigo (SSR Node server via `npm run dev`, or `.output/` after `npm run build`) | Your machine, port 5173       |
| Database + Auth | Postgres, Auth, Realtime, Storage                                               | Your own **Supabase** project |

---

## Before you start (one-time, in dashboards)

### 1. Supabase: create the schema

Open your Supabase project -> **SQL Editor -> New query**, paste the entire
contents of [`supabase/schema.sql`](../supabase/schema.sql) (it is every
`drizzle/migrations/*.sql` file, in order) and click **Run**.

It creates 27 tables, 35 indexes, the RLS policies, and the private
`attachments` Storage bucket (`0013_file_storage.sql`). Every statement is
idempotent (`if not exists` / `drop if exists`), so it is safe to re-run after
pulling new migrations. To regenerate the file after a migration change:

```bash
node scripts/build-schema-sql.mjs
```

If you only want the newest migration on an existing project, run
`drizzle/migrations/0013_file_storage.sql` on its own in the SQL editor. Without
it, uploads above roughly 2 MB still work through the inline path but cannot
exceed the API request ceiling; with it, attachments up to 25 MB go straight
from the browser to Storage.

### 2. Supabase: authentication

In **Authentication**:

- **Providers -> Email**: enable.
- **URL Configuration**: set **Site URL** to `http://localhost:5173` and add
  redirect URLs:
  - `http://localhost:5173/auth/callback`
  - `http://localhost:5173/invite/*`
- Optional: Google / Microsoft providers (see `deployment.md`, step 1).

Anonymous pages load without this, but sign-in and any database call fail
until the schema (step 1) exists and the URLs match.

### 3. Local environment

```bash
cp .env.example .env
# fill the VITE_SUPABASE_* and SUPABASE_* pairs from Supabase > Project Settings > API
# add SUPABASE_SERVICE_ROLE_KEY (secret, server only)
# add MITIGO_ENCRYPTION_KEY from: openssl rand -hex 32
```

Without `SUPABASE_SERVICE_ROLE_KEY` the pages still load but every `/api/*` call
returns 500; the server logs a clear warning at boot.

---

## Verify

```bash
npm run dev                                    # http://localhost:5173
curl http://localhost:5173/api/public/health    # expect "status":"ok"
npm test                                       # Vitest suite
npm run qa                                     # guest, collab, security QA
```

Then open the app, create an account with an email code, create a project, and
file a test finding. If that works end to end you are done.

---

## Building the same code

| Target            | Command           | Output            |
| ----------------- | ----------------- | ----------------- |
| Local dev server  | `npm run dev`     | SSR on port 5173  |
| Build             | `npm run build`   | `.output/`        |
| Preview the build | `npm run preview` | serves `.output/` |

`vite.config.ts` picks the Nitro preset from `NITRO_PRESET`, defaulting to
`cloudflare-module`. Nothing in the repo assumes a particular target any more;
if you ever need one, set `NITRO_PRESET` yourself.

## Troubleshooting

| Symptom                                         | Cause / fix                                                                         |
| ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| Pages load, every action returns 500            | `SUPABASE_SERVICE_ROLE_KEY` not set in `.env` (step 3).                             |
| Sign-in loops back to login                     | Supabase **Site URL / redirect URLs** don't match `http://localhost:5173` (step 2). |
| Wallet endpoint works but health shows degraded | `api.osv.dev` / `nvd.nist.gov` blocked by your network, or no `NVD_API_KEY`.        |
| Blank page after a build                        | Stale build-time env: rebuild with the `VITE_SUPABASE_*` values present in `.env`.  |
