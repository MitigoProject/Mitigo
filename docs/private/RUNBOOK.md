# Mitigo operations runbook

**Internal. Do not share.** This is the day-two manual: how to ship a change,
how to rotate a key, how to restore from backup, and what to check when
something breaks. Every credential is named, never printed; the values are in
the password manager and the provider dashboards.

## 1. Daily (2 minutes)

- Open Actions -> **Database backup**. Yesterday's 03:17 UTC run should be green.
  If red, open the job and read the one-line error (section 6 has the map).
- Open `https://mitigo-seven.vercel.app/api/public/health`. It should be
  `status: operational` with `storage.stack: ["b2", "tigris"]` and no
  `misconfigured` / `missing` list.
- Nothing else is required. The app has no cron jobs, no worker processes and
  no background queue to babysit.

## 2. Shipping a change

1. Work on a branch (never commit straight to `main`; it is unprotected, so the
   discipline is yours).
2. Run the local gates: `npm test`, `npm run build`, `npm run lint`,
   `npx tsc --noEmit`, `node scripts/route-catalog.mjs --check`.
3. If you added a migration: add the SQL under `drizzle/migrations/`, run
   `node scripts/build-schema-sql.mjs` (regenerates `supabase/schema.sql`), add
   the filename to the list in `docs/GOLIVE.md`, and apply it in the Supabase
   SQL editor before deploying code that reads the new column.
4. Open the PR, let CI and CodeQL finish, merge with `gh pr merge <n> --merge`.
5. Vercel deploys `main` automatically. Watch the deployment reach READY, then:
   - `https://mitigo-seven.vercel.app/api/public/health` - `operational`
   - one real sign-in, one finding open, one attachment download.

### Edge firewall (`vercel.json` + one dashboard rule)

- `vercel.json` carries one WAF route: it **denies** `/api/auth/signup-check`
  for automated clients (a `user-agent` regex on bot/crawl/curl/wget/python/
  node-fetch/axios/okhttp/scrapy/headless). It ships with the deployment, so a
  revert is a commit; nothing else in the app is matched.
- Vercel's `vercel.json` only supports the `deny` and `challenge` actions. The
  **count** limit (4 per 24 h per IP) is a single dashboard rule, which is
  editable without a deploy: Firewall -> Custom rules -> path is
  `/api/auth/signup-check` -> Rate limit -> 24 h / 4 requests / key IP ->
  action Deny (or the default 429).
- If the dashboard rule is set to Deny, the API never runs for the fifth
  attempt and the browser gets a bare 403; the sign-in form still shows its
  generic "try again later" line. Set it to the default **429** instead and the
  form shows the same plain message the API produces.
- A blocked attempt is not a sign-in problem: returning accounts are still
  refused by the edge rule if their IP is over the count, so raise the limit or
  add an allowlist entry (`MITIGO_SIGNUP_ALLOWLIST`) before a team launch.
- Delete the `routes` entry in `vercel.json` to remove the bot deny; delete the
  dashboard rule to remove the count.

### Rolling back

- Any previous commit can be re-deployed from the Vercel dashboard
  (Deployments -> older deployment -> Promote to Production). No rebuild needed.
- Migrations are additive; rolling code back does not need a database rollback.
  If a migration must be undone, apply the inverse SQL by hand in the SQL editor.

### Vercel limits to design around (Hobby)

- One concurrent build: batch pushes; a second push while a build is running
  queues or gets skipped.
- Function timeout 300 s, max body size is the platform limit (keep uploads as
  presigned direct-to-bucket, as the code already does).
- Cron can run at most once per day; the app has no Vercel cron (backups live
  in GitHub Actions).

## 3. Rotating a key

Rotate one secret at a time and verify after each. All env changes in Vercel
require a redeploy to take effect (Deployments -> Redeploy on the latest
production deployment).

### 3.1 Supabase service role key

1. Supabase Dashboard -> Project Settings -> API -> reset the service role /
   secret key. Copy the new value.
2. Vercel project `mitigo` -> Settings -> Environment Variables: update
   `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`, whichever is set) for
   Production and Preview. Save.
3. Redeploy production. Check `/api/public/health` and sign in.
4. The old key stops working as soon as Supabase revokes it.

### 3.2 Backblaze B2 application key

1. In B2, create a new application key restricted to the bucket
   `mitigo-attachments` (never a master key).
2. Update `B2_KEY_ID` and `B2_APP_KEY` in Vercel, redeploy, upload one test
   file, download it, then delete the old key in B2.
   The key that was pasted in chat earlier is still live: rotate it when you
   have a quiet minute.

### 3.3 Tigris access key

1. In the Tigris console, create a new key pair; update
   `TIGRIS_ACCESS_KEY_ID` and `TIGRIS_SECRET_ACCESS_KEY` in Vercel; redeploy;
   verify a spill-over upload (fill a test bucket, or temporarily set
   `MITIGO_STORAGE_DRIVER=tigris` in Preview only). Revoke the old pair.
   The secret pasted in chat earlier is still live; the owner chose to ignore it.

### 3.4 Filebase key pair (database backup)

Filebase allows **one key pair per account**. Open
`https://console.filebase.com/keys`, copy the new pair, update
`FILEBASE_KEY_ID` and `FILEBASE_SECRET_KEY` in GitHub repository secrets, then
run the backup workflow by hand and confirm the object lands.

### 3.5 `MITIGO_ENCRYPTION_KEY`

Rotating this key makes existing encrypted values unreadable. To rotate:
keep the old key running, re-save every asset credential note and backup
destination secret (each re-encrypts with the current key), then swap the key in
Vercel and redeploy. Back up the key offline first.

### 3.6 Database password / `SUPABASE_DB_URL`

Reset in Supabase -> Database -> Settings, then update the `SUPABASE_DB_URL`
secret in GitHub (Session pooler string, port 5432) and run the backup workflow
by hand to confirm.

## 4. Restore the database

Full steps with commands: `docs/DATABASE-BACKUP.md` section 5. The shape:

1. Download the newest `mitigo-db/mitigo-db-<timestamp>.dump.enc` from the
   Filebase bucket `mitigo-backup`.
2. Decrypt:
   `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in <file>.enc -out restore.dump -pass env:BACKUP_PASSPHRASE`.
3. `pg_restore --no-owner --no-privileges --single-transaction --dbname "<session pooler url of the new project>" restore.dump`
4. Re-point the Vercel env vars at the new Supabase project, keep
   `MITIGO_ENCRYPTION_KEY` unchanged, redeploy.
5. Attachments are not in the dump; they stay in B2 / Tigris and the `files`
   rows still point at them (`files.storage_driver`).

**Do the drill once a quarter.** A backup nobody has restored is a hope, not a
backup.

## 5. Storage operations

### 5.1 "Storage is full" refuses uploads

- `GET /api/state` (signed in) shows the deployment's used bytes, the stack and
  the total ceiling. Users never see numbers; operators do.
- To free space: delete old findings/attachments, or raise
  `MITIGO_STORAGE_TOTAL_MB` only if the underlying buckets really have room.
- There is no rebalancing between B2 and Tigris. Deleting a file frees its
  bucket's allowance by the size of that row (`files.size`).
- IDrive e2 is the third bucket (`src/mitigo/idrive.server.js`, driver name
  `idrive`, 10000 MB allowance). The five `IDRIVE_E2_*` vars are set in the
  Vercel project (Production + Preview): `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`,
  `BUCKET=mitigo-attachments`, `ENDPOINT=https://s3.us-west-4.idrivee2.com`,
  `REGION=us-west-4`. Once the bucket CORS rule is saved (`docs/IDRIVE-CORS.md`)
  and a deploy runs, the stack is `["b2", "tigris", "idrive"]` and the ceiling
  24120 MB.
  - `IDRIVE_E2_ENDPOINT` is the cluster host from the e2 console
    (Access Keys -> Endpoint); `IDRIVE_E2_REGION` must be the bucket's own
    region (`us-west-4` here) — SigV4 is scoped by it.
  - Remove the vars to go back to two buckets; nothing needs migrating because
    each row already records which bucket holds it.
- To add a fourth bucket later: copy `idrive.server.js`, register it in
  `DRIVER_CONFIG`/`OBJECT_DRIVERS`/`DRIVER_ALLOWANCE_MB` in
  `src/mitigo/storage-stack.js`, add its entry to `OBJECT_STORE` and
  `DRIVER_ENV` in `src/mitigo/api.server.js`, add its env names to
  `.env.example`, and add its origin to the CSP in `src/server.ts` + `vite.config.ts`.

### 5.2 An upload fails in the browser

1. The ticket succeeded but the PUT failed: almost always bucket CORS
   (section 2.3 of `INFRASTRUCTURE.md`) or a presigned URL older than 15
   minutes. Retry from the file picker.
2. Ticket refused: the stack ceiling or the 50 MB per-project / 100 MB per-owner
   ceiling. The message says which without numbers; `/api/state` shows the exact
   figures to you.

## 6. Incident quick reference

| Symptom                                                    | First check                                        | Likely cause                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `/api/public/health` shows `degraded`, database probe down | Supabase dashboard project status                  | free-tier pause after 7 days idle, or platform incident                                |
| Health shows `misconfigured` / `missing`                   | Vercel env vars for the named variable             | a secret was deleted or a deploy lost an env                                           |
| Sign-in loops back to login                                | Supabase Auth -> URL Configuration                 | site URL / redirect URLs do not match `https://mitigo-seven.vercel.app`                |
| Attachment upload fails with CORS text                     | B2 CORS rule, Tigris bucket CORS                   | rule removed or app origin changed                                                     |
| Attachment download 404                                    | `files.storage_driver` of the row, bucket contents | object deleted in the bucket, or the wrong driver recorded                             |
| Database backup red                                        | the job's failing step                             | missing GitHub secret, wrong connection string (6543 or direct host), Filebase 403/404 |
| Database backup green but no object in Filebase            | bucket name in `FILEBASE_BUCKET`                   | wrong bucket, or the key belongs to a different account                                |
| `npm run build` fails on Vercel only                       | Vercel build log                                   | Node version drift, or an env var referenced at build time that only exists locally    |

## 7. Secrets inventory (names only)

| Where                                     | Names                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel project env (Production + Preview) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MITIGO_ENCRYPTION_KEY`, `MITIGO_STORAGE_DRIVER`, `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET`, `B2_ENDPOINT`, `B2_REGION`, `TIGRIS_ACCESS_KEY_ID`, `TIGRIS_SECRET_ACCESS_KEY`, `TIGRIS_BUCKET`, `TIGRIS_ENDPOINT` (+ optional caps/mail/auth names from `.env.example`) |
| GitHub repository secrets                 | `SUPABASE_DB_URL`, `FILEBASE_KEY_ID`, `FILEBASE_SECRET_KEY`, `FILEBASE_BUCKET`, `BACKUP_PASSPHRASE`, optionally `FILEBASE_PREFIX`, `FILEBASE_ENDPOINT`; variable `DB_BACKUP_KEEP`                                                                                                                                                                                                                 |
| Password manager only                     | `MITIGO_ENCRYPTION_KEY` offline copy, `BACKUP_PASSPHRASE`, Supabase database password, provider console logins, B2/Tigris/Filebase key pairs                                                                                                                                                                                                                                                      |

## 8. Who does what

| Role                              | Who                        | Can                                                                     |
| --------------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| Owner                             | `alham-rizvi`              | everything: Vercel, Supabase, B2, Tigris, Filebase, GitHub, this folder |
| Collaborator (added by the owner) | named GitHub collaborators | read the repo and this folder; deploy rights only if added to Vercel    |
| Application users                 | the organisation's members | use the app; they have no access to any of the infrastructure above     |

Nothing in the application grants access to this folder, to the buckets, or to
the database: users only reach the app through `/api/*` with a session or an
API key, and every permission is enforced server-side.
