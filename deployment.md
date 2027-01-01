# Run Mitigo locally

Mitigo is a local-first app: you run it on your own machine against **your own
Supabase project**. There is no public hosting target in this repository any
more. The old Vercel, Render, Firebase Hosting and Docker deploy files were
removed on purpose.

Everything below works on free tiers: Supabase free allows 500 MB of database,
1 GB of file storage, 50,000 monthly active users, and 2 projects.

## What you need

- Node 20+ (22 recommended, see `.nvmrc`) and npm.
- A free Supabase account (supabase.com).
- Optional: Google or Microsoft OAuth credentials, if you want those sign-in
  buttons to work.

## Step 1: Create your own Supabase project

1. Go to supabase.com, sign in, and create a new project (free tier is fine).
2. Wait for provisioning, then open **Project Settings > API** and note:
   - Project URL (`SUPABASE_URL`, e.g. `https://abcdefghijk.supabase.co`)
   - `anon` / publishable key (`SUPABASE_PUBLISHABLE_KEY`)
   - `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`), secret, server only.
   - The project ref (`SUPABASE_PROJECT_ID`).
3. Create the schema. In the Supabase dashboard open **SQL Editor** and run
   `supabase/schema.sql` in one go. It is re-runnable: every statement uses
   `if not exists` or `drop ... if exists`, so running it twice is safe. It
   creates every table, index, policy and trigger Mitigo needs, and finishes
   with a verification block that fails loudly if any table is left without
   row level security.

   If you prefer incremental files, apply the numbered files in
   `drizzle/migrations/` in order instead. `supabase/schema.sql` is the exact
   concatenation of them (a test asserts this).

   Evidence files up to 2 MB travel inline with the request; larger uploads
   (up to 25 MB per file) go straight to Supabase Storage through a signed
   upload ticket. Create the `mitigo-files` storage bucket if the schema does
   not already have one.

4. Configure authentication in **Authentication**:
   - **Providers > Email**: enabled (sign-in codes and magic links use it).
   - **URL Configuration**: set **Site URL** to `http://localhost:5173`.
   - **Redirect URLs**: add `http://localhost:5173/auth/callback` and
     `http://localhost:5173/invite/*`.

### Enable Google and Microsoft sign-in (optional, your own providers)

The login page has **Continue with Google** and **Continue with Microsoft**
buttons wired to Supabase Auth's native OAuth providers. Each provider just
needs its client credentials entered in your Supabase project.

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

`cp .env.example .env` and fill in your own values. Never commit `.env`; it is
gitignored.

| Variable                        | Where             | Purpose                                             |
| ------------------------------- | ----------------- | --------------------------------------------------- |
| `VITE_SUPABASE_URL`             | build time        | Supabase URL baked into the browser bundle          |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | build time        | anon/publishable key for the browser                |
| `VITE_SUPABASE_PROJECT_ID`      | build time        | project ref for the browser                         |
| `SUPABASE_URL`                  | runtime           | server-side Supabase URL                            |
| `SUPABASE_PUBLISHABLE_KEY`      | runtime           | server-side publishable key                         |
| `SUPABASE_PROJECT_ID`           | runtime           | server-side project ref                             |
| `SUPABASE_SERVICE_ROLE_KEY`     | runtime, secret   | **required**; DB access for the API                 |
| `MITIGO_ENCRYPTION_KEY`         | runtime, secret   | `openssl rand -hex 32`; encrypts stored credentials |
| `NVD_API_KEY`                   | runtime, optional | higher NVD rate limits                              |

The repo-root `.env.example` documents every variable the code reads; a test
asserts no variable is missing from it.

Important: `VITE_*` variables are read when the app is **built** (or when the
dev server starts), so they must be in `.env` before you start or rebuild.
If `SUPABASE_SERVICE_ROLE_KEY` is missing, every database-backed API call
returns a 500 while anonymous pages still load. That is the single most
common setup mistake.

## Step 3: Start the app

```sh
git clone https://github.com/MitigoProject/Mitigo.git
cd Mitigo
cp .env.example .env     # fill in your own Supabase project values
npm install
npm run dev              # http://localhost:5173
```

Check that it is alive:

```sh
curl http://localhost:5173/api/public/health
```

A healthy answer has `"status":"ok"` and `database.ok: true`. If you see
`"degraded"` with `database.ok: false`, your `SUPABASE_*` values are wrong or
the schema has not been applied yet.

Other commands:

| Command           | Purpose                                                            |
| ----------------- | ------------------------------------------------------------------ |
| `npm run dev`     | Development server on port 5173                                    |
| `npm run build`   | Production build into `.output/`                                   |
| `npm run preview` | Serve the built output                                             |
| `npm test`        | Vitest suite                                                       |
| `npm run lint`    | ESLint                                                             |
| `npm run qa`      | Guest, collab and security QA scripts against a running dev server |

`make install`, `make dev`, `make build`, `make test`, `make lint` and
`make clean` wrap the same commands.

## Step 4: Connect things correctly (checklist)

- [ ] Supabase **Site URL** is `http://localhost:5173`.
- [ ] Redirect URLs include `http://localhost:5173/auth/callback` and
      `/invite/*`.
- [ ] `supabase/schema.sql` has been applied in the SQL editor.
- [ ] `.env` has both the `VITE_SUPABASE_*` and the `SUPABASE_*` pairs, and
      they point at the same project.
- [ ] `SUPABASE_SERVICE_ROLE_KEY` is set.
- [ ] `MITIGO_ENCRYPTION_KEY` is set to 64 random hex characters.
- [ ] `/api/public/health` reports `"status":"ok"`.
- [ ] Create an account, finish onboarding, create a project, file a test
      finding.

## Troubleshooting

- **Pages load but every action fails with 500**: `SUPABASE_SERVICE_ROLE_KEY`
  (or the other `SUPABASE_*` values) are missing from `.env`. Add them and
  restart `npm run dev`.
- **Login loops back to the login page**: the Supabase Site URL or redirect
  URLs do not match `http://localhost:5173`. Fix in Supabase
  **Authentication > URL Configuration**, then sign out and retry.
- **Blank page after a build**: usually stale build-time env. Rebuild with
  the `VITE_SUPABASE_*` variables present in `.env`.
- **"Sign in required" on `/api/state` while logged in**: the browser bundle
  was built against a different Supabase project than the server values. Make
  the `VITE_*` and `SUPABASE_*` pairs match, rebuild, restart.
- **API rate limits from NVD**: add `NVD_API_KEY` (free from nvd.nist.gov).
- **Guest workspace disappeared**: guest data lives in that browser's
  localStorage (roughly 5 MB) under a guest ID and is never sent to the
  server. Clearing site data removes it.
- **Invite links or emails are not arriving**: the Supabase mailer allows
  about 2 emails per hour on the free plan. Configure your own SMTP or
  Resend credentials in `.env` for real volume.

## Configuration notes

- Customer-facing email: set `MITIGO_MAIL_FROM` and either the SMTP or Resend
  variables in `.env`. Without them, invites and digests stay in-app only.
- Backups: the built-in backup destinations send snapshots to storage you
  control (S3, WebDAV or your own server). There is no server-side backup on
  the Supabase free plan, so schedule your own if the data matters.
- Outbound webhooks, backup destinations and CVE connectors all pass through
  the SSRF guard in `src/mitigo/netguard.js`: HTTPS only, no private or
  reserved address ranges.

## Cost summary

| Piece         | Free tier                        | Enough for                                  |
| ------------- | -------------------------------- | ------------------------------------------- |
| Supabase      | 500 MB DB, 1 GB storage, 50k MAU | small teams and demos                       |
| Local machine | n/a                              | development, testing and small internal use |

Total: $0. Upgrade only if you outgrow the free limits.

## Security considerations

See `SECURITY.md` for the full policy: responsible disclosure, in-scope
components, the codebase's built-in controls (server authorization, SSRF
guard, encrypted and masked secrets, CSV formula protection, rate limits,
security headers), and a secure setup checklist.

Quick rules:

- **Never commit `.env`**. It is gitignored; `.env.example` holds placeholders
  only.
- **Keep secrets server-side.** `SUPABASE_SERVICE_ROLE_KEY` and
  `MITIGO_ENCRYPTION_KEY` must never be exposed to the browser. `VITE_*`
  values are public client identifiers by design.
- **Do not expose the dev server to the internet.** It is a local development
  server for a single operator; there is no authentication on the dev tooling.
- **Rotate any key that was ever pasted into a chat, screenshot, or public
  issue.**

## History

The public-hosting targets (Vercel, Render, Firebase Hosting, Docker images and
the workflows that kept them awake) were removed from this repository. The
setup notes that lived here describe a local install now. Detailed records of
what those deployments did, and the in-app guide, are still readable in
the in-app guide (`/docs`) and `CHANGELOG.md`.

For deeper reference material see:

- `docs/PRODUCTION.md`, `docs/FULL-PRODUCTION.md`, `docs/GOLIVE.md`: detailed
  checklists for running against your own Supabase project.
- `CODEBASE.md`: file by file map of the code.
