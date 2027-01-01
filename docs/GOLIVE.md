# Go-live verification runbook

This is the operator-side companion to `todo.md` section 4. It takes a
fresh Mitigo install from "running locally" to "verified end to end", in
order. Everything that needs a human, a browser or a real account is listed
here as manual steps.

## Pre-flight (before the checklist)

1. **Migrations applied** in your Supabase SQL editor, in order (or paste
   the generated `supabase/schema.sql`, which is exactly their concatenation):
   `0000_migration.sql`, `0001_live_updates_doorbell.sql`,
   `0002_webhook_format.sql`, `0003_report_watchers.sql`,
   `0004_api_key_last_used.sql`, `0005_comment_reactions.sql`,
   `0006_webhook_signing_secret.sql`, `0007_indexes.sql`,
   `0008_feature_tables.sql`, `0009_columns.sql`,
   `0010_go_live_columns.sql`, `0011_account_activity.sql`,
   `0012_rls_lockdown.sql`, `0013_file_storage.sql`,
   `0014_file_storage_driver.sql`.
   The app degrades gracefully without 0007-0011, but 0012 (RLS lockdown on
   the tables added after the original grant loop) should always be applied:
   without it the browser publishable key can reach those tables through
   PostgREST. 0013 creates the private `attachments` Storage bucket and makes
   `files.b64` optional, so uploads up to 25 MB go straight from the browser
   to Storage instead of through the API. Without 0013, attachments over about
   3 MB cannot be uploaded (the API request ceiling is the limit).
2. **Environment**: `.env` filled from `.env.example`, including a long
   `MITIGO_ENCRYPTION_KEY` (`openssl rand -hex 32`) backed up offline.
   Optional blocks worth setting before go-live:
   - **Mail** (`MITIGO_SMTP_HOST`/`_PORT`/`_USER`/`_PASS`/`_SECURE`, or
     `MITIGO_RESEND_API_KEY`, plus `MITIGO_MAIL_FROM`). Without it, invites
     and digests stay in-app only and are never emailed.
   - **Passkeys** (`MITIGO_PASSKEYS=true`): enable WebAuthn in Supabase Auth
     first (Dashboard → Authentication → Sign In / Providers).
   - **Storage limits** (`MITIGO_STORAGE_PROJECT_MB`, `MITIGO_STORAGE_OWNER_MB`,
     `MITIGO_STORAGE_TOTAL_MB`): optional overrides of the server ceilings,
     default 50 MB per project / 100 MB per owner / 900 MB per deployment
     (5120 MB with the Tigris driver, 9000 MB with Backblaze B2).
     They are enforced by the API and cannot be raised from project settings;
     nothing is deleted for being over a ceiling.
   - **Fair-use ceilings** (`MITIGO_DAILY_REPORTS_PER_USER` default 30,
     `MITIGO_SIGNUPS_PER_IP_PER_DAY` default 4, plus `MITIGO_REPORT_CAP_ALLOWLIST`
     and `MITIGO_SIGNUP_ALLOWLIST` for comma separated addresses or `@domain`
     entries). Both windows are rolling 24 hours and drafts count towards the
     report cap. Guest workspaces are capped at 3 per browser in the client.
     None of these numbers appear in the app UI: the refusals explain what ran
     out and what to do, and the numbers live in the docs only.
     For the sign-up cap there are two layers:

     - **In the repo (`vercel.json`)** - a WAF route rule that denies
       `/api/auth/signup-check` to automated clients (a `user-agent` match on
       bot, crawler, curl, wget, python, axios and similar). It ships with the
       deployment, needs no dashboard click, and only touches that one path.
       Vercel's `vercel.json` supports only the `deny` and `challenge` actions,
       so the count limit cannot live there.
     - **In the dashboard (one minute, optional)** - Firewall -> Custom rules:
       path equals `/api/auth/signup-check`, then **Rate limit**, 4 requests per
       24 hours counted by IP, action Default (429) or Deny. That is the same
       number as `MITIGO_SIGNUPS_PER_IP_PER_DAY`; keep the two in step, or raise
       both if a team signs up from one shared address.

     The account itself is created by the browser against Supabase Auth, which
     Vercel cannot see: the app-level check in the signup form is the gate for
     the count (the API answers 429 with a plain-language message when the cap
     is reached, and the login form shows it), and the edge rules are the
     backstop against hammering.

   - **Attachment storage** (Supabase holds the database and user data only;
     attachment bytes belong in object storage). Pick one driver:
     - **Tigris** (recommended, 5 GB free, no egress charge):
       `MITIGO_STORAGE_DRIVER=tigris` plus `TIGRIS_ACCESS_KEY_ID`,
       `TIGRIS_SECRET_ACCESS_KEY`, `TIGRIS_BUCKET` and (optionally)
       `TIGRIS_ENDPOINT`, which defaults to `https://t3.storage.dev`. The
       region is always `auto`. Tigris rejects path-style URLs, so the bucket
       is addressed as `https://<bucket>.t3.storage.dev` and the bucket name
       must not contain a dot. Keys start with `tid_` / `tsec_` and stay
       server-only.
     - **Backblaze B2**: `MITIGO_STORAGE_DRIVER=b2` together with `B2_KEY_ID`,
       `B2_APP_KEY`, `B2_BUCKET`, `B2_ENDPOINT` and `B2_REGION`, using a
       bucket-scoped application key (never a master key).
     - **Both together (recommended)**: set `MITIGO_STORAGE_DRIVER=b2` and
       also fill in the four `TIGRIS_*` settings. B2 is then the primary and
       Tigris is the overflow bucket: new uploads go to B2 until it has used
       its allowance (9000 MB), then spill into Tigris (another 5120 MB), for
       a 14.1 GB deployment ceiling. Each file records the bucket that holds
       it (`files.storage_driver`, migration `0014_file_storage_driver.sql`), so
       reads and deletes always go to the right store. Nothing is moved between
       buckets and the per-project / per-owner ceilings do not change. The
       public health endpoint shows the stack
       (`storage: { driver: "b2", stack: ["b2","tigris"] }`).
       A driver only activates when all of its settings are present; until then
       uploads keep using the legacy Supabase Storage bucket, and
       `/api/public/health` names the missing settings. Only new uploads go to
       the object store; attachments already in Supabase Storage stay readable
       where they are. Before switching on, add a bucket CORS rule allowing
       `s3_put,s3_get,s3_head,s3_delete` from the app origin, then confirm one
       test upload works. Restart the dev server after any env change.

       In the Backblaze web console the CORS setting is NOT inside the bucket's
       "Update Bucket" dialog (that dialog only has name, private/public,
       Bucket Info and default encryption). Close that dialog and use the
       **CORS Rules** link on the bucket's row on the **Buckets** page
       (<https://secure.backblaze.com/b2_buckets.htm>). In the CORS Rules
       pop-up choose "Share everything in this bucket with exactly one origin"
       and enter your app origin (for example `https://your-app.vercel.app`), then under **Apply CORS
       rules to** pick **S3 Compatible API** (or **Both**) - a rule saved only
       for the B2 Native API does not cover the S3 presigned PUT the browser
       makes. Click **Update CORS Rules**; changes take about a minute. The
       console's canned rules cover one origin only, so for both production and
       `localhost` use the custom JSON below through the `b2` CLI instead.

       ```json
       [
         {
           "corsRuleName": "mitigo-browser-upload",
           "allowedOrigins": ["https://your-app.vercel.app", "http://localhost:5173"],
           "allowedOperations": ["s3_put", "s3_get", "s3_head", "s3_delete"],
           "allowedHeaders": ["*"],
           "exposeHeaders": ["etag"],
           "maxAgeSeconds": 3600
         }
       ]
       ```

       The same rule from a terminal, using the Backblaze `b2` CLI:

       ```
       b2 bucket update --cors-rules '[{"corsRuleName":"mitigo-browser-upload","allowedOrigins":["https://your-app.vercel.app","http://localhost:5173"],"allowedOperations":["s3_put","s3_get","s3_head","s3_delete"],"allowedHeaders":["*"],"exposeHeaders":["etag"],"maxAgeSeconds":3600}]' mitigo-attachments allPrivate
       ```

       The web console's one-origin shortcut is enough for production alone;
       the custom JSON is what adds `localhost` for development as well.
3. **Supabase Auth** (Dashboard → Authentication):
   - Site URL = `http://localhost:5173`; redirect URLs include
     `http://localhost:5173/auth/callback` and `http://localhost:5173/invite/*`.
   - Email provider on, with custom SMTP configured so OTP mail does not land
     in spam.
   - Google (and Microsoft, if wanted) providers enabled with your own OAuth
     client credentials.

## Automated checks (run this first)

```bash
npm test            # Vitest suite
npm run build       # production build must succeed
npm run qa          # guest, collab and security QA scripts (dev server running)
```

`npm run qa` expects `npm run dev` on port 5173. There is no deployed-check
script any more; the hosting targets it verified were removed.

## Database backups and restore

Supabase Free projects have no automatic backups and no point-in-time
recovery, so the operator owns the safety net. `.github/workflows/db-backup.yml`
closes that gap: it runs at 03:17 UTC daily (and on demand from the Actions
tab), dumps the Postgres database with `pg_dump` in custom format, encrypts the
file when a passphrase is set, uploads it to a private Filebase bucket
(S3-compatible, 5 GB free tier, path-style URLs, region `auto`), and keeps the
newest 8 files.

The full setup, the restore steps and what the dump does and does not cover
are in [`docs/DATABASE-BACKUP.md`](DATABASE-BACKUP.md). In short:

1. Create a private bucket at <https://console.filebase.com> (Buckets -> New
   bucket; the free plan allows one) and copy the account's key pair from
   <https://console.filebase.com/keys> (Filebase issues one key pair per
   account, there is no Create button).
2. Copy the Supabase **Session pooler** connection string (Connect -> Session
   pooler, port 5432). The direct `db.<ref>` host is IPv6-only and unreachable
   from GitHub runners; the transaction pooler (6543) cannot run `pg_dump`.
3. Add repository secrets: `SUPABASE_DB_URL`, `FILEBASE_KEY_ID`,
   `FILEBASE_SECRET_KEY`, `FILEBASE_BUCKET` and (recommended)
   `BACKUP_PASSPHRASE`. Optional: `FILEBASE_ENDPOINT`, `FILEBASE_PREFIX`,
   variable `DB_BACKUP_KEEP`.
4. Run **Database backup** by hand once and confirm the file appears in the
   bucket. Then let the schedule take over.

Then work through the manual boxes below (they mirror `todo.md` section 4).
Tick each box in `todo.md` as you complete it.

## Manual checklist (todo.md section 4, in order)

1. **Boot**: open `http://localhost:5173` in a private window. The app loads
   with no console errors and no mixed-content warnings.
2. **Email OTP sign-in**: create an account with email + OTP. Open the
   inbox _and_ the spam folder once; confirm the mail came from your
   configured sender. If it lands in spam, fix before proceeding (see
   `todo.md` section 1).
3. **Google / Microsoft sign-in**: sign in with Google (and Microsoft if
   configured). You should land on onboarding, not a redirect loop.
4. **Project + invite end-to-end**: create a project, invite a real
   teammate's email, have them accept from the invite link, and confirm
   they see the project.
5. **First finding**: file a test finding, run the CVSS calculator and a
   CVE lookup, add a comment and attach a file. Download the file back.
6. **API key**: create a key in Settings and call the API with curl.
   `/api/state` must reject the key (403); project endpoints must work.
   Delete the throwaway key afterwards.
7. **Backup destination**: add one destination (VPS HTTPS endpoint, S3
   bucket or WebDAV), press Run, and confirm the JSON payload actually
   lands in your storage and is readable.
8. **Webhook**: add a webhook pointed at a request bin (e.g.
   webhook.site), press Test, and confirm the signed JSON arrives
   (`X-Mitigo-Signature` header present when a signing secret is set).
9. **Profile privacy**: Profile page shows your User ID masked
   (`••••••••1234`) and only reveals it on View (shipped PR #13 - verify
   once on the live instance).
10. **Mobile pass**: DevTools device toolbar at 360px and 390px on the
    main app: navigation wraps cleanly, search is visible/reachable,
    no horizontal scrolling on dashboard and report pages.

## If something fails

- **502/503 from `/api/*`**: check the dev server terminal first; missing
  Supabase env vars print a loud boot warning.
- **401 loops after sign-in**: Site URL / redirect URLs in Supabase Auth
  do not match the address you opened exactly (scheme, host and port).
- **OTP mail missing**: custom SMTP not set or SPF/DKIM failing; check
  the provider's delivery logs before re-sending codes.
- **Rollback**: `git checkout` the previous commit and restart
  `npm run dev`. Migrations are additive; rolling code back does not require
  a database rollback.
