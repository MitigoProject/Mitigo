# Go-live verification runbook

This is the operator-side companion to `todo.md` section 7. It takes a
fresh Mitigo deployment from "containers running" to "verified in
production", in order. Automated checks live in
`scripts/go-live-check.mjs`; everything that needs a human, a browser or
a real account is listed here as manual steps.

## Pre-flight (before the checklist)

1. **Migrations applied** in your Supabase SQL editor, in order (or paste
   the generated `supabase/schema.sql`, which is exactly their concatenation):
   `0000_migration.sql`, `0001_live_updates_doorbell.sql`,
   `0002_webhook_format.sql`, `0003_report_watchers.sql`,
   `0004_api_key_last_used.sql`, `0005_comment_reactions.sql`,
   `0006_webhook_signing_secret.sql`, `0007_indexes.sql`,
   `0008_feature_tables.sql`, `0009_columns.sql`,
   `0010_go_live_columns.sql`, `0011_account_activity.sql`,
   `0012_rls_lockdown.sql`, `0013_file_storage.sql`.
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
   Restart the service after any env change (`docker compose restart`,
   or redeploy your platform).
3. **Supabase Auth** (Dashboard → Authentication):
   - Site URL = your domain; redirect URLs include
     `https://YOUR_DOMAIN/**` (or the specific callback paths in
     `deployment.md`).
   - Email provider on, with custom SMTP configured (your domain, SPF +
     DKIM + DMARC) so OTP mail does not land in spam.
   - Google (and Microsoft, if wanted) providers enabled with your own
     OAuth client credentials.
4. **Firebase build** (if you run it): Google + Email/Password enabled,
   Firestore rules deployed (`firebase deploy --only hosting,firestore:rules`),
   custom domain DNS set to DNS-only (Cloudflare proxy off).

## Automated checks (run this first)

```bash
# Public checks only (TLS, pages, headers, public API):
npm run go-live -- https://yourdomain

# Full pass with an API key (create one in Settings -> API keys first):
npm run go-live -- https://yourdomain \
  --key mtg_xxx --project <project-id> --create-draft

# With a signed-in session token (Supabase access token from your
# browser session) plus a webhook test:
npm run go-live -- https://yourdomain \
  --token <access-token> --webhook-id <webhook-id>
```

Exit code 0 means every non-skipped check passed. The script verifies:
HTTPS reachability, no mixed content, all public pages and static files
(robots.txt, sitemap.xml, manifest, security.txt), security headers,
`/api/public/health`, `/api/openapi.json`, unauthenticated `/api/state`
rejection, API-key rejection on account endpoints (403), optional draft
creation with a key, and optional webhook/backup test actions.

Then work through the manual boxes below (they mirror `todo.md` §7).
Tick each box in `todo.md` as you complete it.

## Manual checklist (todo.md section 7, in order)

1. **Domain + padlock**: open `https://yourdomain` in a private window.
   Padlock valid, no console mixed-content warnings. (Script covers the
   automated half.)
2. **Email OTP sign-in**: create an account with email + OTP. Open the
   inbox *and* the spam folder once; confirm the mail came from your
   domain with your name in the From header. If it lands in spam, fix
   SPF/DKIM/DMARC before proceeding (see `todo.md` §3).
3. **Google / Microsoft sign-in**: sign in with Google (and Microsoft if
   configured). You should land on onboarding, not a redirect loop.
4. **Project + invite end-to-end**: create a project, invite a real
   teammate's email, have them accept from the invite link, and confirm
   they see the project.
5. **First finding**: file a test finding, run the CVSS calculator and a
   CVE lookup, add a comment and attach a file. Download the file back.
6. **API key**: create a key in Settings, then run the script's key
   checks (above). `/api/state` must reject the key (403); project
   endpoints must work. Delete the throwaway draft afterwards.
7. **Backup destination**: add one destination (VPS HTTPS endpoint, S3
   bucket or WebDAV), press Run, and confirm the JSON payload actually
   lands in your storage and is readable.
8. **Webhook**: add a webhook pointed at a request bin (e.g.
   webhook.site), press Test, and confirm the signed JSON arrives
   (`X-Mitigo-Signature` header present when a signing secret is set).
9. **Profile privacy**: Profile page shows your User ID masked
   (`••••••••1234`) and only reveals it on View (shipped PR #13 - verify
   once on the live instance).
10. **Firebase build**: on its domain, sign in with Google and with
    email, create a project, file a report and comment - everything
    should be live via Firestore with no console errors.
11. **Mobile pass**: DevTools device toolbar at 360px and 390px on the
    main app: navigation wraps cleanly, search is visible/reachable,
    no horizontal scrolling on dashboard and report pages.

## If something fails

- **502/503 from `/api/*`**: check server logs first (`docker compose
  logs -f mitigo`); missing Supabase env vars print a loud boot warning.
- **401 loops after sign-in**: Site URL / redirect URLs in Supabase Auth
  do not match the served domain exactly (scheme included).
- **OTP mail missing**: custom SMTP not set or SPF/DKIM failing; check
  the provider's delivery logs before re-sending codes.
- **Rollback**: redeploy the previous image tag (GHCR publishes
  `vX.Y.Z`, `vX.Y`, `latest` and `sha` tags - see
  `.github/workflows/docker-publish.yml`) or trigger your platform's
  previous deployment. Migrations are additive; rolling code back does
  not require a database rollback.
