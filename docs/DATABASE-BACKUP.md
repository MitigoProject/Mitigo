# Database backups and restore

Supabase Free projects have **no automatic backups and no point-in-time
recovery**. The database is the whole app: users, profiles, projects, findings,
audit logs, API keys, storage metadata. This page is the full setup for the
nightly backup that closes that gap, and the steps to restore from it.

The backup is a GitHub Actions workflow (`.github/workflows/db-backup.yml`).
It runs at **03:17 UTC every day**, dumps the Postgres database with `pg_dump`
in custom format, optionally encrypts the file, and uploads it to a **private
Filebase bucket** (S3-compatible, 5 GB free tier). It keeps the newest
`DB_BACKUP_KEEP` files (default 8, about a week) and deletes older ones.

The workflow never writes to the database. Running it by hand from the Actions
tab is safe at any time.

---

## 1. Create the Filebase bucket

1. Sign up at <https://console.filebase.com> (free plan: 5 GB storage, 1
   bucket, free S3 egress, 100,000 Class A and 1,000,000 Class B operations
   per month - a nightly database dump uses a few dozen operations a month).
2. **Buckets -> New bucket**. Name it something private and unique across
   all Filebase accounts, for example `mitigo-db-backups-yourname`. Access:
   **Private**. Bucket names are lowercase letters, numbers and dashes, no
   dots. The free plan allows one bucket.
3. **Access keys**. Filebase issues **one key pair per account** and there is
   no "Create key" button: open <https://console.filebase.com/keys> (or
   **Access keys** in the left navigation) and copy the **access key id** and
   **secret access key** that are already there. Treat the secret like a
   password: it has full read-write access to every bucket on the account.
   Do not put these in `.env` or the app's Vercel project: the backup runs
   from GitHub Actions, so they belong in GitHub secrets below.

Endpoint and region, for reference (the workflow uses these defaults, so you
do not set them unless Filebase changes them):

| Setting    | Value                                                |
| ---------- | ---------------------------------------------------- |
| Endpoint   | `https://s3.filebase.io`                             |
| Region     | `auto`                                               |
| Addressing | path style (`https://s3.filebase.io/<bucket>/<key>`) |
| Signature  | AWS Signature Version 4                              |

---

## 2. Copy the Supabase connection string

1. Supabase Dashboard -> your project -> **Connect** (top bar).
2. Choose **Session pooler**. It looks like:

   ```text
   postgresql://postgres.<project-ref>:<database-password>@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```

3. Replace `<database-password>` with the database password (Dashboard ->
   **Database -> Settings -> Reset database password** if you do not have it).
   Percent-encode characters such as `@`, `#`, `?` and space.

Why this string and not the other two:

- **Direct connection** (`db.<project-ref>.supabase.co`) is **IPv6-only** on
  the Free plan. GitHub-hosted runners are IPv4-only, so it is unreachable.
- **Transaction pooler** (port **6543**) hands each transaction to whichever
  backend is free; `pg_dump` needs one session from start to finish and fails
  or hangs through it.
- **Session pooler** (port **5432**) is IPv4 and holds one session. That is
  the one.

---

## 3. Add the repository secrets

GitHub -> your repository -> **Settings -> Secrets and variables -> Actions ->
New repository secret**. Add these three:

| Secret                | Value                                            |
| --------------------- | ------------------------------------------------ |
| `SUPABASE_DB_URL`     | the Session pooler connection string from step 2 |
| `FILEBASE_KEY_ID`     | Filebase access key id from step 1               |
| `FILEBASE_SECRET_KEY` | Filebase secret access key from step 1           |

Recommended, for encryption:

| Secret              | Value                                                                                                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_PASSPHRASE` | a long random passphrase. With it set, the dump is encrypted (AES-256-CBC, PBKDF2, 200,000 iterations) before upload and the plain file is deleted. Store it in a password manager, **separately** from the Filebase keys. Without it the dump is stored as-is in the private bucket. |

Optional, under **Settings -> Secrets and variables -> Actions -> Variables**:

| Variable                     | Default                  | Meaning                                        |
| ---------------------------- | ------------------------ | ---------------------------------------------- |
| `DB_BACKUP_KEEP`             | `8`                      | how many backups to keep; `0` keeps everything |
| `FILEBASE_BUCKET` (secret)   | required                 | the bucket name                                |
| `FILEBASE_PREFIX` (secret)   | `mitigo-db`              | folder inside the bucket                       |
| `FILEBASE_ENDPOINT` (secret) | `https://s3.filebase.io` | only if Filebase changes it                    |

`SUPABASE_DB_URL` contains your database password: treat it like the
service-role key. Never paste it into a workflow file, a commit, or a chat.

---

## 4. Run it once by hand

Actions -> **Database backup** -> **Run workflow**. The job:

1. installs `postgresql-client-17` (the server is Postgres 17; `pg_dump`
   refuses to dump a newer server than itself),
2. checks that `SUPABASE_DB_URL` is a session-pooler URL (it fails fast with
   the exact fix if it sees port 6543 or the direct `db.` host),
3. dumps the database in custom format and verifies the file lists with
   `pg_restore --list`,
4. encrypts it when `BACKUP_PASSPHRASE` is set,
5. uploads it through `scripts/db-backup-put.mjs` (a small `node:crypto` SigV4
   signer; no AWS CLI, no `npm install`),
6. prunes older backups beyond `DB_BACKUP_KEEP`.

When the run is green, open the Filebase console -> your bucket and confirm
`mitigo-db/mitigo-db-<timestamp>.dump` (or `.dump.enc`) is there. From then on
the schedule takes over.

If the run fails, the job log names one thing to fix: a missing secret, the
wrong connection string, an access-denied bucket, or a bucket-not-found name.

---

## 5. Restore

### Restore into a brand-new Supabase project

1. Create the new project at <https://database.new> and give it a minute to
   come up. Note its region and database password.
2. Download the backup from Filebase (or use `aws s3 cp` with the Filebase
   endpoint) and, if it is `.enc`, decrypt it:

   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
     -in mitigo-db-<timestamp>.dump.enc -out restore.dump \
     -pass env:BACKUP_PASSPHRASE
   ```

3. Restore with `pg_restore` against the new project's **Session pooler**
   string:

   ```bash
   pg_restore --no-owner --no-privileges --single-transaction \
     --dbname "postgresql://postgres.<new-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres" \
     restore.dump
   ```

4. Re-run `supabase/schema.sql` only if the dump predates a migration you
   need; the dump already contains every table, so a normal restore needs
   nothing else.
5. Point the app at the new project: update `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`
   and `SUPABASE_SERVICE_ROLE_KEY` in `.env` (and the Vercel project env, if
   you host it there). Do **not** change `MITIGO_ENCRYPTION_KEY`: the encrypted
   values in the dump (`assets.credentials_enc`, backup destination secrets,
   webhook signing secrets) can only be read with the same key.
6. Sign in and check a project, a finding with an attachment, and the audit
   log. Attachments themselves are not in the dump: they live in Backblaze B2
   / Tigris (or the legacy Supabase Storage bucket), and the `files` rows still
   point at them (`files.storage_driver`).

### What the dump covers and what it does not

| Covered                                                                                                                                                                                                           | Not covered                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Every `public` table: profiles, projects, members, reports, report history, comments, files (metadata), audit, rules, API keys (hashes), webhooks, share links, login events, passkeys, activity events, versions | Attachment bytes (they live in B2 / Tigris, not Postgres) |
| `auth.users` (Supabase's own users table, inside the database)                                                                                                                                                    | Supabase Auth settings, OAuth client IDs and secrets      |
| Triggers, functions and RLS policies                                                                                                                                                                              | Supabase project settings, API keys, custom SMTP          |
|                                                                                                                                                                                                                   | `MITIGO_ENCRYPTION_KEY` - back it up offline, separately  |

---

## 6. Checking a backup really restores

A dump that finishes without an error can still be unreadable. The workflow
already runs `pg_restore --list` on every file it uploads. Once a quarter,
do a full drill: restore the newest backup into a throwaway Supabase project
(section 5), open a project and a finding, then delete the throwaway project.
That drill is the only proof a restore works.

---

## Without Filebase

The same workflow works with any S3-compatible bucket. Change the endpoint
and region secrets, and point the key id / secret at that provider's bucket:

- **Cloudflare R2** (10 GB free): endpoint `https://<account-id>.r2.cloudflarestorage.com`, region `auto`.
- **Backblaze B2**: endpoint `https://s3.<region>.backblazeb2.com`, region is the bucket's region.
- **Tigris**: endpoint `https://t3.storage.dev`, region `auto`.

Keep the bucket private in every case, and keep the passphrase password in a
separate place from the bucket keys.
