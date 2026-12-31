# Full production manual

Everything needed to run Mitigo as a real, public site: database, auth, keys,
guest accounts, mail, domains, backups and monitoring. Work top to bottom once;
after that the site keeps itself up to date on every push to `main`.

This is the **complete** path. If you only want the shortest route to a working
URL, `docs/PRODUCTION.md` is the condensed version; `docs/GOLIVE.md` is the
checklist to tick off on the day you go live.

---

## 0. What you will end up with

| Piece | Runs on | Notes |
| --- | --- | --- |
| App + `/api/*` backend | Vercel (`mitigo` project) or Firebase App Hosting | SSR Node server; every push to `main` redeploys |
| Database + auth + realtime | Supabase project `jskzfuypxjoxidxigdjq` | Postgres, Auth, Realtime |
| Static Firebase SPA (optional) | Firebase Hosting `mitigo-1bba9` | `firebase-app/` demo build, Firestore |
| Mail (optional) | SMTP or Resend | invites and digests; without it they stay in-app |

Guest mode works with **no** account and **no** server: it is a local trial
capped at **3 projects and 20 reports** per guest workspace. A real account has
no such cap.

---

## 1. The two things I need from you before I can finish the setup

I can drive Supabase and Vercel through the connected apps, but two values are
secrets only you can produce. **Do not paste them into chat** - put them where
the platform reads them, or hand them to me only if you have no other way.

### 1a. Supabase access with the right project

Right now the connected Supabase account can only see one unrelated project
(`zqeaiazqrthfooyfnbtm`, in the Vercel-integration org). It cannot see the app's
project `jskzfuypxjoxidxigdjq`.

Fix: in Arena, reconnect the Supabase connector using the account/organisation
that owns `jskzfuypxjoxidxigdjq`. Once I can reach it, everything in section 2
and 3 becomes automated on my side.

### 1b. `SUPABASE_SERVICE_ROLE_KEY`

Only the Supabase dashboard shows it: **Project Settings → API keys**. Newer
projects label it the **secret key** and show `sb_secret_…`; older ones label it
`service_role` and show a JWT starting `eyJ`. Both work - the server reads
`SUPABASE_SERVICE_ROLE_KEY` and falls back to `SUPABASE_SECRET_KEY`, and it
sends the new opaque `sb_secret_` keys as the `apikey` header only (never as a
bearer token). Set it as an environment variable in your hosting panel (Vercel
Project → Settings → Environment Variables, or Firebase App Hosting secrets -
see section 4). It must never be committed, pasted in a ticket or put in a
client-side variable.

### Optional keys (tell me which you want, and I will wire them)

| Key | What it turns on |
| --- | --- |
| `MITIGO_ENCRYPTION_KEY` | **required** - encrypts asset credentials and backup secrets at rest. `openssl rand -hex 32`. I can generate one for you; back it up offline (losing it makes existing encrypted values unreadable). |
| `MITIGO_RESEND_API_KEY` + `MITIGO_MAIL_FROM` | email invites and digests via Resend |
| `MITIGO_SMTP_HOST`/`_PORT`/`_USER`/`_PASS`/`_SECURE` + `MITIGO_MAIL_FROM` | the same over your own SMTP |
| `NVD_API_KEY` | raises the CVE lookup rate limit (optional) |
| `MITIGO_PASSKEYS=true` | reserved: passkey sign-in is not implemented in this build, so setting it has no effect |

---

## 2. Database setup (Supabase)

### 2.1 Create the schema

Supabase dashboard → **SQL Editor → New query**, paste all of
`supabase/schema.sql`, click **Run**. That file is exactly the 13 files in
`drizzle/migrations/` concatenated in order (`node scripts/build-schema-sql.mjs`
regenerates it after a migration change).

It creates 27 tables, 35 indexes, the triggers, functions and the RLS policies.
**Safe to run on a brand-new project.** On an existing project, run only the
migrations you have not applied yet (they are all written to be re-runnable).

Migrations in order:

| File | What it adds |
| --- | --- |
| `0000_migration.sql` | core tables + RLS on them, revoke browser roles |
| `0001_live_updates_doorbell.sql` | realtime refresh triggers |
| `0002_webhook_format.sql` | webhook format column |
| `0003_report_watchers.sql` | report watchers |
| `0004_api_key_last_used.sql` | `api_keys.last_used_at` |
| `0005_comment_reactions.sql` | comment reactions |
| `0006_webhook_signing_secret.sql` | webhook signing secret |
| `0007_indexes.sql` | hot-path indexes |
| `0008_feature_tables.sql` | orgs, share links, login events, announcements, health probes, webhook deliveries, report versions, passkeys |
| `0009_columns.sql` | trash, approvals, edit tracking, API key expiry/scope/IP, audit hash chain |
| `0010_go_live_columns.sql` | `reports.comments_disabled`, `reports.scope`, `assets.owner_name`, `assets.credentials_enc` |
| `0011_account_activity.sql` | `activity_events` (per-account activity log) |
| `0012_rls_lockdown.sql` | RLS + revoke for every table added after `0000` |

`0012` matters: without it the publishable (anon) key can reach the newer
tables through PostgREST. Do not skip it.

### 2.2 Verify the schema (I run these through the connector)

- every table exists
- every table has RLS enabled and `anon`/`authenticated` revoked
- `report_watchers` specifically (it had no RLS before `0012`)
- the API answers on a real request (the two-account QA in section 6)

---

## 3. Auth setup (Supabase)

Dashboard → **Authentication**:

1. **Providers → Email**: enable. (OTP code and magic link both use it.)
2. **URL Configuration**:
   - **Site URL**: your production URL (e.g. `https://mitigo.example.com`)
   - **Redirect URLs**: add each of
     - `https://yourdomain/**`
     - your Vercel/Firebase preview URL(s), e.g. `https://mitigo-seven.vercel.app/**`
     - `http://localhost:3000/**` for local development
3. **Email templates and the code flow**: magic links work out of the box. The
   6-digit code only arrives if the **Magic link or OTP** and **Confirm sign
   up** templates contain `{{ .Token }}`, and on the Free plan (projects
   created on or after 2026-06-03) those templates can only be edited once
   **custom SMTP** is set up. Until then the login page hides the code option
   (`codeFlow: false` on `/api/auth/providers`) and sends a magic link. After
   SMTP plus the template edit, set `MITIGO_AUTH_CODE_FLOW=true` and redeploy.
4. **Security**: refresh-token rotation on (the app tolerates either).
5. **OAuth providers** (optional): enable any provider in
   Authentication > Sign In / Providers and paste your own client ID and
   secret. Redirect URI is always
   `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. The login page renders
   every provider `/api/auth/providers` reports in its `oauth` list, so a
   provider added in Supabase appears there with no code change. Supported in
   the button catalog: Google, Microsoft (Azure), GitHub, GitLab, Bitbucket,
   Apple, LinkedIn, Discord, Facebook, Twitch, X (Twitter), Slack, Spotify,
   Notion, Kakao, Keycloak, Zoom, WorkOS, Figma. Each provider needs its own
   OAuth app in that provider's console; Apple and X in particular also need
   a verified domain or a paid developer tier.
6. **Anonymous sign-ins**: leave off - guest mode is 100% local, it does not
   use Supabase anonymous users.

Recommended password/auth settings: minimum password length 10, leaked-password
protection on (if your plan has it).

---

## 4. Hosting and environment variables

Set these in the hosting panel's environment settings for **production** (and
preview if you want branch previews to work - preview deploys need the same
set):

| Variable | Secret? | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | no | `https://jskzfuypxjoxidxigdjq.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | no | `sb_publishable_…` |
| `SUPABASE_SERVICE_ROLE_KEY` | **yes** | from Supabase dashboard; the server also accepts `SUPABASE_SECRET_KEY` (the newer `sb_secret_…` name) |
| `MITIGO_ENCRYPTION_KEY` | **yes** | 64 hex chars, `openssl rand -hex 32` |
| `VITE_SUPABASE_URL` | build-time | same URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | build-time | same publishable key |
| `VITE_SUPABASE_PROJECT_ID` | build-time | `jskzfuypxjoxidxigdjq` |
| `MITIGO_MAIL_FROM` etc. | yes/no | optional mail, section 5 |

`VITE_*` values are baked into the browser bundle and are public by design;
everything else must stay server-side.

**Vercel:** Project → Settings → Environment Variables (mark the two secrets
as *Sensitive*). The build uses `NITRO_PRESET=vercel npm run build` per
`vercel.json`.

**Firebase App Hosting:** secrets via
`firebase apphosting:secrets:set NAME` and `apphosting.yaml` already lists the
public variables. See `docs/PRODUCTION.md` steps 2-4.

**Docker/Render/VPS:** `render.yaml` prompts for every variable; for a manual
server copy `.env.example` to `.env` and fill it.

**Current Vercel state (checked):** `mitigo` has the Supabase URL/keys and
`VITE_*` set, but `SUPABASE_SERVICE_ROLE_KEY` is **missing** and
`MITIGO_ENCRYPTION_KEY` is present with an **empty** value. That is why
`/api/public/health` reports `misconfigured:true`. The `mitigo-d6v2` project
has **no env vars at all** - give it the same set if previews should work.

After changing env vars, **redeploy** (Vercel: Deployments → Redeploy; Firebase:
create a rollout).

---

## 5. Mail (optional)

Without mail configured, invites and digests are in-app only and never emailed.

- **Resend:** set `MITIGO_RESEND_API_KEY` and `MITIGO_MAIL_FROM`
  (e.g. `Mitigo <no-reply@yourdomain>`). Verify the sending domain in Resend
  (SPF/DKIM).
- **SMTP:** set `MITIGO_SMTP_HOST`, `_PORT`, `_USER`, `_PASS`, `_SECURE`
  (`true` for 465, `false` for 587/STARTTLS) and `MITIGO_MAIL_FROM`.
- In Supabase Auth, set **custom SMTP** to your provider too, so the OTP and
  magic-link mails come from your domain (otherwise they come from Supabase's
  default sender and often land in spam). The built-in Supabase sender allows
  only 2 auth emails per hour project-wide, so real sign-ups need custom SMTP.
- Email one-time-code sign-in stays off until the templates contain
  `{{ .Token }}` (see section 3, step 3). Once custom SMTP is live, edit both
  templates and set `MITIGO_AUTH_CODE_FLOW=true`.

---

## 6. Go-live verification

Run these after the env vars are set and the deploy is live.

```bash
npm test                                   # 40 files / 266 tests
npm run qa:guest                           # 51 checks
npm run qa:collab                           # 57 checks (two accounts)
npm run qa:security                         # 15 checks (two accounts, confidentiality)
npm run go-live -- https://yourdomain      # deployed checks (needs a reachable site)
npm run qa:http -- https://yourdomain      # page + header sweep
```

`go-live` needs the site reachable from where you run it. If you run it in a
sandbox with no outbound network it will fail at the first `fetch` - run it from
your machine or CI.

Manual two-account check (the confidentiality one):

1. Sign in as Alice, create a project, an asset and a finding.
2. In a second browser (or a private window) sign in as Bob.
3. Bob must not see Alice's project, its reports, its audit log, its evidence
   manifest, its share-link tokens or its invite tokens anywhere.

Then the guest check:

4. In a private window continue as guest; create 3 projects (the 4th must be
   refused with a message pointing at an account) and 20 reports (the 21st
   refused). Editing an existing report still works.
5. Switch to a second guest account: it has its own quota and cannot see the
   first guest's project.

---

## 7. Guest accounts: what they are and their limits

- Guest workspaces live entirely in this browser's `localStorage`; they never
  touch the server or the database.
- **Limits:** 3 projects, 20 reports per guest account (enforced on create,
  clone and report creation; the message points at creating an account).
- **Isolation:** two guest accounts in the same browser cannot see each other's
  projects, audit rows, invites or tokens (tested in `qa-security`).
- **Persistence:** a guest ID (`GUEST-XXXXXX`) is the only key to the workspace
  in that browser. Clearing site data deletes it.
- They are a trial path; tell users to sign up for real work.

---

## 8. Backups and disaster recovery

- **Supabase:** take a manual backup / enable point-in-time recovery on a paid
  plan. Free projects can export with `pg_dump` using `DATABASE_URL`
  (documented in `.env.example`, used by `drizzle.config.ts`).
- **Encryption key:** back up `MITIGO_ENCRYPTION_KEY` offline. Values encrypted
  with it cannot be decrypted without it. Rotation: keep the old key running,
  re-save each asset credential and backup destination, then swap the key.
- **Repo:** every deploy is a commit on `main`; roll back by redeploying an
  earlier commit/deployment (Vercel: Deployments → Promote; Firebase: roll
  back a rollout).

---

## 9. Monitoring, uptime and cost

- **Health:** `GET /api/public/health` is the health endpoint. It reports each
  service plus `misconfigured`/`missing` when a required env var is absent.
- **Uptime:** the repo's `keep-uat-awake` and `refresh-live` workflows keep the
  UAT and live deployments fresh; point an external monitor at
  `/api/public/health` if you want an alarm.
- **Rate limits** (per IP / per account, from `RATE_POLICY`): gate 600, pubx
  60, pub 300, invite 10, join 30, write 120, state 120, cve 120, health 30,
  test 20 per minute. They protect CPU and the Supabase bill; the Explore page
  shows the table and a bounded burst test.
- **Cost:** Supabase free tier + Vercel Hobby (non-commercial) is free to start.
  App Hosting needs Blaze (cents/month for a small backend - set a budget alert).
- **Logs:** Vercel → Deployments → Functions logs; Firebase → App Hosting logs;
  the server logs a clear warning at boot when a required env var is missing.

---

## 10. Security checks already in the repo

Nothing here needs re-doing, but know it is enforced so you can trust it:

- 14 test files cover authorization, sessions, robots/headers and config, plus
  the 111-route endpoint sweep (anonymous, stranger, confidentiality marker, no
  500s) and the role matrix (8 roles × 14 gated actions).
- Migration `0012` closes the anon-key access to newer tables.
- `firebase-app/firestore.rules`: profiles are owner-only; member lookup by
  email goes through `emailDirectory` with `list: false`.
- Security headers (CSP, HSTS, X-Frame-Options, COOP, Referrer-Policy,
  Permissions-Policy) are set by the runtime server, both Nitro builds,
  `firebase.json` and the docker `nginx.conf`; a test keeps the CSP identical
  across all of them.
- `npm audit` is clean; Dependabot alerts were closed with `overrides`.
- Every GitHub workflow declares a least-privilege `permissions:` block.

---

## 11. Checklist you can tick off

- [ ] Supabase connector reconnected to the account that owns `jskzfuypxjoxidxigdjq`
- [ ] `supabase/schema.sql` applied (27 tables, 35 indexes, RLS on)
- [ ] `0012_rls_lockdown.sql` applied (or the schema already includes it)
- [ ] Auth: email enabled, Site URL + redirect URLs set, rotation on
- [ ] `SUPABASE_SERVICE_ROLE_KEY` set on the hosting project (not committed)
- [ ] `MITIGO_ENCRYPTION_KEY` set (64 hex chars) and backed up offline
- [ ] `VITE_*` vars set on production and preview
- [ ] redeployed after the env change
- [ ] `/api/public/health` returns `status: operational` and no `misconfigured`
- [ ] mail configured (if wanted) + Supabase custom SMTP
- [ ] `npm run go-live -- https://yourdomain` passes
- [ ] two-account manual check passes (section 6)
- [ ] guest limits behave (3 projects / 20 reports)

---

## 12. When you are available

Give me the Supabase reconnect (section 1a) and tell me the mail/passkey choice
(section 1b). From there I will run section 2 and 3 through the connectors,
set/verify the env vars on Vercel, confirm `/api/public/health` is clean, and
run the verification pass. No keys in chat: put `SUPABASE_SERVICE_ROLE_KEY` in
the hosting panel's environment settings yourself (or the connector, once it
can see the project).
