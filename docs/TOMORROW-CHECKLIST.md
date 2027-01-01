# Infrastructure day: storage on Tigris, health that stays up

**Rule for the day: no new user-facing features.** Only fixes, configuration,
CI gates and codebase health. One PR at a time, `npm test` + `npm run build`
green on every one.

State at the start: `main` has the P1 gates (prettier pass, lint, typecheck,
route-catalog `--check`) and the Dependabot queue is closed. Production runs on
Vercel at `https://mitigo-seven.vercel.app`.

**Two decisions taken for this day:**

1. **Tigris (5 GB, free)** is a first-class attachment store. It is now the
   recommended driver: set `MITIGO_STORAGE_DRIVER=tigris` with
   `TIGRIS_ACCESS_KEY_ID`, `TIGRIS_SECRET_ACCESS_KEY`, `TIGRIS_BUCKET`
   (endpoint defaults to `https://t3.storage.dev`, region is always `auto`).
   Backblaze B2 stays supported. With Tigris the deployment total defaults to
   5120 MB.
2. **Supabase holds the database and the user data only** (auth, profiles,
   projects, findings). It is no longer the home for attachment bytes. The
   legacy `attachments` bucket stays readable so old files keep downloading,
   but every new upload goes to Tigris.

---

## P0 - Storage: move attachments to Tigris and prove it (~45 min)

Do these in order. Each one is a single check, not a project.

- [ ] **Create the Tigris bucket.** In the Tigris console (or `fly storage
      create`), create one private bucket for attachments. **The bucket name
      must not contain a dot** - Tigris addresses buckets in the hostname
      (`https://<bucket>.t3.storage.dev`, path-style URLs are rejected with a
      403), and a dot breaks the TLS wildcard.
- [ ] **Create the access key.** One key scoped to that bucket only. The key
      id starts with `tid_`, the secret with `tsec_`. Never put the master
      key in the app.
- [ ] **Set the bucket CORS rule.** Tigris has no CLI for this in our docs;
      set it in the bucket's CORS settings, or with the S3 API. Allow
      origins `https://mitigo-seven.vercel.app` and `http://localhost:5173`
      (exact, no trailing slash), methods `PUT`, `GET`, `HEAD`, `DELETE`,
      headers `*`, expose `etag`.

      ```json
      [
        {
          "AllowedOrigins": ["https://mitigo-seven.vercel.app", "http://localhost:5173"],
          "AllowedMethods": ["PUT", "GET", "HEAD", "DELETE"],
          "AllowedHeaders": ["*"],
          "ExposeHeaders": ["ETag"],
          "MaxAgeSeconds": 3600
        }
      ]
      ```

- [ ] **Add the Vercel env vars** (Project -> Settings -> Environment
      Variables, Production and Preview, then redeploy):

      ```
      MITIGO_STORAGE_DRIVER=tigris
      TIGRIS_ACCESS_KEY_ID=tid_...
      TIGRIS_SECRET_ACCESS_KEY=tsec_...
      TIGRIS_BUCKET=<your bucket>
      TIGRIS_ENDPOINT=https://t3.storage.dev
      ```

      None of them may carry a `VITE_` prefix: they are server-only.
- [ ] **Health check on the live URL.**
      `https://mitigo-seven.vercel.app/api/health` must show
      `storage: { driver: "tigris" }` and no `misconfigured` block. If it
      shows `wanted: "tigris"` with `missing`, one of the four variables above
      is empty in Vercel.
- [ ] **Upload proof (large file).** Upload one file over 2 MB. It must
      download again. In the Tigris console the object must exist under the
      project id (not in Supabase Storage).
- [ ] **Upload proof (small file).** Upload one file under 2 MB. The base64
      path still writes the row only; download must work.
- [ ] **Old files still download.** Pick any attachment uploaded before today.
      It lives in the legacy Supabase Storage bucket and must still download -
      the server falls back to it by name.
- [ ] **Check `/api/state`.** The Storage card shows `driver: "tigris"` and
      the ceilings `50 / 100 / 5120` MB unless you overrode them.
- [ ] **No attachment blob goes to Supabase.** After the proofs, Supabase
      -> Storage -> `attachments` must have no new objects.

## P0 - Health and request path: do not go down easily (~30 min)

- [ ] **Health endpoint is never the reason an alarm fires.** Open
      `https://mitigo-seven.vercel.app/api/public/health`. It must answer
      `200` with JSON within ~6 s even when a third party (OSV, NVD) is slow:
      each probe has its own 5 s deadline and its own error path.
- [ ] **A missing setting is a note, not a 500.** With one Supabase variable
      removed on a preview deployment, `/api/public/health` must answer
      `200` with `misconfigured: true` and the variable names, not a 5xx.
- [ ] **Point an external uptime monitor at `/api/public/health`.** Alert on
      anything that is not `200` with `status: "operational"`. Use a free
      monitor at a 5-minute interval (UptimeRobot, Better Stack, or any HTTP
      check you already pay for). On Vercel Hobby the built-in cron can run
      at most once a day, so a cron is not a substitute for the monitor.
- [ ] **Keep-awake is a monitor, not a cron.** Supabase free projects pause
      after a week with no activity. The 5-minute monitor is also the
      keep-awake: confirm the Supabase project is active and that the monitor
      has at least one sample in `/api/public/health-history`.
- [ ] **Check `/status`.** The public page renders the same probes with no
      login and shows the uptime bars.

## P1 - Remaining ops items from the previous day (~30 min)

- [ ] **Supabase auth URLs** (Dashboard -> Authentication -> URL
      Configuration): Site URL `https://mitigo-seven.vercel.app`; redirect
      URLs include `https://mitigo-seven.vercel.app/auth/callback` and
      `https://mitigo-seven.vercel.app/invite/*`. Keep the localhost entries
      for `npm run dev`.
- [ ] **Migrations 0012 and 0013 applied** in the Supabase SQL editor
      (`drizzle/migrations/0012_rls_lockdown.sql`,
      `drizzle/migrations/0013_file_storage.sql`). 0013 makes `files.b64`
      optional; the object-store path needs that column to accept an empty
      string.
- [ ] **Backblaze keys.** If the B2 driver is kept as a fallback, the two keys
      pasted in chat earlier are still to be rotated. If Tigris replaces B2
      entirely, delete the B2 application key and note in `docs/GOLIVE.md`
      that only Tigris is configured.
- [ ] **Mail env (optional).** Add either `MITIGO_RESEND_API_KEY` +
      `MITIGO_MAIL_FROM`, or the five `MITIGO_SMTP_*` variables, so invites
      and password resets are emailed.
- [ ] **Leftover Vercel project.** `mitigo-d6v2`
      (`prj_cBdw0HP2EaerDvZuTu7GQPDtLlQE`) fails every PR with
      `STATIC_BUILD_NO_OUT_DIR`. Confirm it is unused, then delete it or
      disconnect its repo.
- [ ] **Branch protection on `main`.** Require the CI check and CodeQL, and
      require a PR.

## P2 - Codebase health (~2-3 h, pick the top two)

- [ ] **Split `src/mitigo/api.server.js`.** Move the attachment/storage routes
      (usage, caps, ticket, register, download, delete) into
      `src/mitigo/routes/files.server.js`. Keep the router import order
      identical; no behaviour change. The existing tests are the safety net.
- [ ] **One source of truth for limits.** `maxFilesPerReport`,
      `maxFileSizeMb` and `storageQuotaMb` defaults are written out in
      `api.server.js`, `guest.js` and `StorageCard.jsx`. Move them into
      `storage-caps.js`, which all three already import.
- [ ] **A single server error helper.** Log the route and a request id with
      the error, never the body or a token, so a production failure can be
      traced from Vercel logs.
- [ ] **Keep migrations and `supabase/schema.sql` in lockstep.** After any
      migration change run `node scripts/build-schema-sql.mjs`.
- [ ] **One green test per new bug fix.** Every fix tomorrow gets a test in
      `src/test/`, added in the same PR.
- [ ] **`checks.md` is stale.** Make it say "current count from `npm test`"
      instead of a fixed number, and add the Tigris driver boxes.

## Done when

- [ ] `https://mitigo-seven.vercel.app/api/health` reports
      `storage.driver: "tigris"` with no `missing` settings.
- [ ] A file over 2 MB uploads to Tigris and downloads, a file under 2 MB
      uploads and downloads, and one pre-switch file from Supabase still
      downloads.
- [ ] Supabase Storage has no new objects after the proofs.
- [ ] An external monitor hits `/api/public/health` every 5 minutes and has
      been green for an hour.
- [ ] `npm test`, `npm run build`, `npm run lint` and `npx tsc --noEmit` are
      green on `main`.
- [ ] The Supabase auth URLs and migrations 0012 / 0013 are confirmed.
- [ ] No feature PR was opened.

## Limits and settings sections (this round)

- [ ] `npm test`, `npm run build` and `node scripts/route-catalog.mjs --check` are green
- [ ] Confirm the four limits behave as documented and never print a number in the app:
  - 30 reports per account per rolling 24 h, drafts included (POST report answers 429 with the plain-language message)
  - 4 new accounts per client address per rolling 24 h (POST `/api/auth/signup-check` returns `allowed: false`; a returning email is always allowed)
  - 3 guest workspaces per browser (a fourth create AND a fourth resume both refuse)
  - storage-full refusals name the ceiling, keep existing files downloadable, and point at Google Drive / OneDrive links
- [ ] Optional: add the Vercel Firewall rule on `POST /api/auth/signup-check` (4 per 24 h per IP) described in `docs/GOLIVE.md`
- [ ] Optional: set `MITIGO_DAILY_REPORTS_PER_USER`, `MITIGO_SIGNUPS_PER_IP_PER_DAY`, `MITIGO_REPORT_CAP_ALLOWLIST`, `MITIGO_SIGNUP_ALLOWLIST` in the Vercel project env
- [ ] Click through the Settings section strip (6 sections) and the Project settings strip (5 sections) in the deployed preview; check a reload keeps the section (Settings keeps it in `?tab=`)
- [ ] Read `GET /api/limits` signed in and confirm `used` / `remaining` match the caps
- [ ] Docs topics "Fair-use ceilings" and "Settings, one section at a time" render at `/docs`

## B2 + Tigris stack (two buckets, one ceiling)

- [ ] Apply migration `0014_file_storage_driver.sql` (adds `files.storage_driver` and its index); the file row now records which bucket holds it
- [ ] `MITIGO_STORAGE_DRIVER=b2` plus the four `TIGRIS_*` values are set in Vercel (production + preview); the four keys are `sensitive`, never let them leak into a `VITE_` name
- [ ] `https://mitigo-seven.vercel.app/api/health` shows `storage: { driver: "b2", stack: ["b2", "tigris"] }` and no `overflowIncomplete`
- [ ] Upload a file over 2 MB: it lands in the B2 bucket (web console -> `mitigo-attachments`) and downloads again
- [ ] The Tigris bucket `mitigo-attachments-tigris` has the CORS rule (origin `https://mitigo-seven.vercel.app`, PUT/GET/HEAD/DELETE, expose `etag`) - the spill-over UI cannot upload to it until then
- [ ] The Settings -> Storage card shows the whole stack and the summed ceiling

## Database backup (pg_dump -> private Filebase bucket)

- [ ] Create a private Filebase bucket (console.filebase.com -> Buckets -> New bucket, name `mitigo-backup`, no dots; free plan allows one bucket) and copy the account's key pair (Access keys -> console.filebase.com/keys; Filebase issues one key pair per account, there is no Create button)
- [ ] GitHub -> Settings -> Secrets and variables -> Actions: add `SUPABASE_DB_URL` (Supabase Connect -> **Session pooler**, port 5432, user `postgres.<ref>`), `FILEBASE_KEY_ID`, `FILEBASE_SECRET_KEY`, `FILEBASE_BUCKET`
- [ ] Recommended: add `BACKUP_PASSPHRASE` (encrypts the dump with openssl AES-256-CBC + PBKDF2 before upload; keep it in a password manager, separately)
- [ ] Optional: variable `DB_BACKUP_KEEP` (default 8), secrets `FILEBASE_PREFIX` (default `mitigo-db`) and `FILEBASE_ENDPOINT` (default `https://s3.filebase.io`)
- [ ] Actions -> Database backup -> Run workflow: the job greens, `pg_restore --list` passed, and the object `mitigo-db/mitigo-db-<timestamp>.dump(.enc)` is in the bucket
- [ ] Restore drill: restore that file with `pg_restore` into a throwaway Supabase project (steps in `docs/DATABASE-BACKUP.md`), open a project and a finding, then delete the throwaway project
- [ ] Confirm the daily 03:17 UTC run is green the next morning and that the previous night's file is still there
