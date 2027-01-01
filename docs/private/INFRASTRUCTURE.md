# Mitigo production infrastructure

**Internal. Do not share.**

This is the complete map of where Mitigo runs and where its data lives. It
names every host, service, account and bucket, and states what depends on what.
No credential, project ref, database id or deployment id is written here: those
values live only in the password manager and the provider dashboards.

Last verified: 2027-01-01, against `main` at `0984f50` and the production health
endpoint.

---

## 1. Topology

```mermaid
flowchart TB
  subgraph User["User's browser"]
    B["Mitigo SPA + SSR"]
  end

  subgraph Hosting["Vercel Hobby (project: mitigo)"]
    EDGE["Edge"]
    FN["Serverless Functions<br/>Nitro handler for /api/* and SSR"]
    EDGE --> FN
  end

  subgraph Data["Supabase (one project, free tier)"]
    PG[("Postgres<br/>27 public tables + RLS<br/>auth.users")]
    AUTH["Supabase Auth<br/>OTP + Google + Microsoft"]
    LEGACY[("Legacy attachment bucket<br/>attachments</br/>Supabase Storage")]
  end

  subgraph Storage["Object storage stack - 14.1 GB live, +10 GB IDrive e2 window ready"]
    B2[("Backblaze B2<br/>primary - 9000 MB<br/>bucket mitigo-attachments<br/>region us-east-005")]
    TG[("Tigris<br/>overflow - 5120 MB<br/>bucket mitigo-attachments-tigris<br/>endpoint t3.storage.dev")]
    E2[("IDrive e2<br/>bucket mitigo-attachments<br/>region us-west-4, 10 GB free<br/>NOT WIRED YET - third bucket")]
  end

  subgraph Backup["Nightly database backup"]
    GH["GitHub Actions<br/>db-backup.yml, 03:17 UTC"]
    FB[("Filebase<br/>private bucket mitigo-backup<br/>5 GB free, one key pair")]
  end

  subgraph External["Third-party APIs called by the server"]
    OSV["OSV.dev"]
    NVD["NVD API"]
    CISA["CISA KEV"]
    EPSS["EPSS"]
    MAIL["SMTP / Resend"]
  end

  B -->|HTTPS| EDGE
  B -->|presigned PUT / GET<br/>attachments| B2
  B -->|spill-over presigned PUT / GET| TG
  B -.->|"once wired: third bucket"| E2
  B -->|"auth, realtime, PKCE"| AUTH
  FN -->|service-role REST| PG
  FN -->|auth admin| AUTH
  FN -->|usage sum, driver pick<br/>files.storage_driver| PG
  FN -->|presigned URLs, HEAD verify, DELETE| Storage
  FN -->|webhooks, backup destinations<br/>user-configured| External
  FN -->|CVE lookups, cached| External
  FN -->|health probes| PG
  GH -->|pg_dump via Session pooler| PG
  GH -->|SigV4 PUT, encrypted| FB
```

Notes on the diagram:

- The browser talks to Supabase directly for **auth and realtime only**. It
  never holds a service-role key; it holds the publishable key, which RLS limits.
- The browser uploads attachment bytes **directly** to B2 or Tigris with a
  presigned URL minted by the API server. The bytes never pass through the
  Vercel function body.
- The server (`/api/*`, `src/mitigo/api.server.js`) talks to Postgres with the
  service-role key. Every permission and quota decision is made there.
- Backup is a separate path: GitHub Actions dumps Postgres and writes to
  Filebase. It does not touch Vercel, B2 or Tigris.

---

## 2. Hosts and services

### 2.1 Application host: Vercel Hobby

| Property                                  | Value                                                                                                                                                                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project name                              | `mitigo`                                                                                                                                                                                                                                               |
| Plan                                      | Hobby (free) - 1 concurrent build, daily cron limit, function timeout 300 s                                                                                                                                                                            |
| Production domain                         | `mitigo-seven.vercel.app` (default alias); keep the project name so links in docs stay valid                                                                                                                                                           |
| Build command                             | `NITRO_PRESET=vercel npm run build` (set in the project settings)                                                                                                                                                                                      |
| Install command                           | `npm ci`                                                                                                                                                                                                                                               |
| Output                                    | `.vercel/output`                                                                                                                                                                                                                                       |
| Node                                      | 26.x on the platform, `engines >= 20`, `.nvmrc` 22 for local dev                                                                                                                                                                                       |
| Region                                    | `iad1`                                                                                                                                                                                                                                                 |
| Source                                    | every push to `main`; PRs get preview deployments                                                                                                                                                                                                      |
| Framework                                 | none (TanStack Start, Nitro server entry `src/server.ts`)                                                                                                                                                                                              |
| Edge WAF in the repo                      | `vercel.json` - one `routes` rule that **denies** `/api/auth/signup-check` when `user-agent` matches bots/crawlers/curl/python/axios (`mitigate.action: deny`; `vercel.json` supports only deny and challenge, so the count limit is a dashboard rule) |
| Dashboard rate limit (optional, one rule) | Firewall -> Custom rules: path equals `/api/auth/signup-check`, Rate limit 4 per 24 h keyed by IP, action Default 429 or Deny; keep equal to `MITIGO_SIGNUPS_PER_IP_PER_DAY`. Hobby allows one rate-limit rule                                         |

Runtime environment variables (names only; values in the Vercel dashboard):

| Group                                           | Variables                                                                                                                                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase (public)                               | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`                                                                                                                                           |
| Supabase (server, secret)                       | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`                                                                                                                        |
| Encryption                                      | `MITIGO_ENCRYPTION_KEY` (64 hex chars; required at boot; back it up offline)                                                                                                                   |
| Attachment driver                               | `MITIGO_STORAGE_DRIVER=b2` (primary), plus the four `TIGRIS_*` names below, plus the four `IDRIVE_E2_*` names when e2 is added                                                                 |
| Backblaze B2                                    | `B2_KEY_ID`, `B2_APP_KEY` (secret), `B2_BUCKET`, `B2_ENDPOINT`, `B2_REGION`                                                                                                                    |
| Tigris                                          | `TIGRIS_ACCESS_KEY_ID`, `TIGRIS_SECRET_ACCESS_KEY` (secret), `TIGRIS_BUCKET`, `TIGRIS_ENDPOINT`                                                                                                |
| IDrive e2 (set in Vercel, Production + Preview) | `IDRIVE_E2_ACCESS_KEY_ID`, `IDRIVE_E2_SECRET_ACCESS_KEY` (secret), `IDRIVE_E2_BUCKET=mitigo-attachments`, `IDRIVE_E2_ENDPOINT=https://s3.us-west-4.idrivee2.com`, `IDRIVE_E2_REGION=us-west-4` |
| Storage ceilings (optional)                     | `MITIGO_STORAGE_PROJECT_MB` (50), `MITIGO_STORAGE_OWNER_MB` (100), `MITIGO_STORAGE_TOTAL_MB` (sum of driver allowances)                                                                        |
| Fair-use caps (optional)                        | `MITIGO_DAILY_REPORTS_PER_USER`, `MITIGO_SIGNUPS_PER_IP_PER_DAY`, `MITIGO_REPORT_CAP_ALLOWLIST`, `MITIGO_SIGNUP_ALLOWLIST`                                                                     |
| Mail (optional)                                 | `MITIGO_SMTP_HOST`, `MITIGO_SMTP_PORT`, `MITIGO_SMTP_USER`, `MITIGO_SMTP_PASS`, `MITIGO_SMTP_SECURE`, or `MITIGO_RESEND_API_KEY`; `MITIGO_MAIL_FROM`                                           |
| Auth features (optional)                        | `MITIGO_AUTH_CODE_FLOW`, `MITIGO_PASSKEYS`                                                                                                                                                     |

The canonical list and their defaults are in `.env.example`; the app also
reports missing settings on `GET /api/public/health` (`misconfigured`/`missing`,
names only, never values).

### 2.2 Database and auth: Supabase (one project, free tier)

| Property           | Value                                                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan               | Free - 500 MB database, project pauses after 7 days of inactivity, no PITR, no daily backups                                                                                                  |
| Postgres           | 17                                                                                                                                                                                            |
| Schema             | 27 `public` tables, every one with RLS enabled and `anon`/`authenticated` revoked; only `service_role` reads them                                                                             |
| Migrations         | `drizzle/migrations/0000` through `0014`; `supabase/schema.sql` is their generated concatenation (`node scripts/build-schema-sql.mjs`)                                                        |
| Auth               | email OTP, Google, Microsoft (Azure); WebAuthn passkeys optional                                                                                                                              |
| Storage            | one legacy private bucket (`attachments`), read through short-lived signed URLs; new uploads go to B2/Tigris (and the stack spills into IDrive e2 once that is wired)                         |
| Connection strings | **Session pooler** (port 5432) for dumps and migrations; **transaction pooler** (6543) is for the app's REST calls only, never for `pg_dump`; the direct `db.` host is IPv6-only on free tier |
| Realtime           | used for the live-updates doorbell (Postgres changes + `realtime.messages`)                                                                                                                   |

The project ref, database password and keys are in the password manager and the
Supabase dashboard. Do not write them here.

### 2.3 Attachment storage: Backblaze B2 + Tigris (+ IDrive e2 window)

Three S3-compatible buckets are supported behind one ceiling. `MITIGO_STORAGE_DRIVER=b2`
names the primary; B2 and Tigris are configured in production, so the live stack
is `["b2", "tigris"]`. IDrive e2 is wired in the code (`src/mitigo/idrive.server.js`,
driver name `idrive`) but its keys are not in Vercel yet, so it is not part of
the live stack until those four env vars are set.

| Bucket                      | Provider     | Allowance | Region          | Role                                                                                                                         |
| --------------------------- | ------------ | --------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `mitigo-attachments`        | Backblaze B2 | 9000 MB   | `us-east-005`   | Primary: every new upload goes here until its allowance is used                                                              |
| `mitigo-attachments-tigris` | Tigris       | 5120 MB   | `auto` (global) | Overflow: receives uploads once B2 is full                                                                                   |
| `mitigo-attachments`        | IDrive e2    | 10000 MB  | `us-west-4`     | Wired: vars set in Vercel; needs the bucket CORS rule (`docs/IDRIVE-CORS.md`) and a redeploy to join the stack behind Tigris |

How uploads flow (see also the sequence in section 3):

1. Browser asks `POST /api/reports/:ref/files/ticket`.
2. The server sums `files.size` for the whole deployment and calls
   `pickUploadDriver()` (`src/mitigo/storage-stack.js`): it walks the stack in
   order and picks the first bucket whose cumulative allowance still fits the
   incoming file. If the total would exceed the stack ceiling (14120 MB with
   B2 + Tigris; 24120 MB once e2 is wired), the ticket is refused with the
   storage-full message (no numbers shown to the user).
3. The server returns a presigned **PUT** URL (900 s) and the driver name.
4. The browser PUTs the bytes to the bucket directly, and reports the object
   path back to `POST /api/reports/:ref/files` (register).
5. The register handler HEADs the object in that driver's bucket to measure the
   real size (the client cannot lie), then inserts the `files` row with
   `storage_driver` set to `b2`, `tigris` or `idrive`.

Reads and deletes follow the row's `storage_driver` column, not the active
setting. Rows from before that column existed have `''` and are walked across
the stack and then the legacy Supabase bucket (nothing needed backfilling).

Per-project ceiling: 50 MB. Per-owner ceiling: 100 MB. Deployment ceiling:
the sum of the stack's allowances (9000 + 5120 = 14120 MB / 14.1 GB now;
9000 + 5120 + 10000 = 24120 MB / 23.6 GB with e2 wired). All three are
enforced in `src/mitigo/storage-caps.js`; project settings can't raise them.

CORS the buckets must allow (browser uploads):

- B2: origin `https://mitigo-seven.vercel.app`, operations `s3_put`, `s3_get`,
  `s3_head`, `s3_delete`, headers `*`, expose `etag`, max age 3600, applied to
  the S3 Compatible API. In the B2 console this is the **CORS Rules link on the
  bucket's row on the Buckets page**, not inside "Update Bucket".
- Tigris: a CORS rule on the bucket with the same origin, `GET`/`PUT`/`HEAD`/
  `DELETE`, headers `*`, expose `ETag`.
- IDrive e2 (when wired): same origin, `GET`/`PUT`/`HEAD`/`DELETE`, headers `*`,
  expose `ETag`. The endpoint is the cluster host from the console
  (`https://<cluster>.idrivee2-NN.com`); buckets are path-addressed.

Both buckets are **private**: all access is signed (presigned URLs, or the
server's own SigV4 HEAD/DELETE). Server credentials are bucket-scoped, never
master keys.

### 2.4 Database backup: GitHub Actions -> Filebase

| Property      | Value                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Workflow      | `.github/workflows/db-backup.yml`                                                                                                 |
| Schedule      | 03:17 UTC daily, plus manual `workflow_dispatch`                                                                                  |
| Dump          | `pg_dump --format=custom --compress=9 --no-owner --no-privileges`, then `pg_restore --list` to verify                             |
| Encryption    | optional `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` when `BACKUP_PASSPHRASE` is set; the plain file is deleted before upload |
| Upload        | `scripts/db-backup-put.mjs` (node:crypto SigV4, no npm install)                                                                   |
| Destination   | Filebase, private bucket `mitigo-backup`, endpoint `https://s3.filebase.io`, region `auto`, path-style, prefix `mitigo-db`        |
| Retention     | newest `DB_BACKUP_KEEP` (default 8) kept, older files pruned after each successful upload                                         |
| Free-tier fit | 5 GB storage / 1 bucket / one key pair per account; a dump of this database is single-digit MB                                    |

GitHub repository secrets: `SUPABASE_DB_URL` (Session pooler), `FILEBASE_KEY_ID`,
`FILEBASE_SECRET_KEY`, `FILEBASE_BUCKET`, `BACKUP_PASSPHRASE`. Optional:
`FILEBASE_PREFIX`, `FILEBASE_ENDPOINT`, and the variable `DB_BACKUP_KEEP`.

The passphrase is stored **only** in the owner's password manager. Without it
the `.enc` files cannot be decrypted. There is no way to recover it from GitHub.

### 2.5 Source and CI

| Property          | Value                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Repository        | `github.com/MitigoProject/Mitigo` (public, proprietary licence since PR #88)                                              |
| CI                | `.github/workflows/ci.yml` - lint, typecheck, route-catalog check, tests, production build on push to `main` and on PRs |
| CodeQL            | `.github/workflows/codeql.yml` - push, PR, weekly cron                                                                  |
| Dependabot        | npm weekly, GitHub Actions weekly                                                                                       |
| Branch protection | none on `main` (a known gap; see section 5)                                                                             |

### 2.6 Third-party services the app calls at runtime

| Service                                                   | Used for                   | Key needed?            | Notes                                    |
| --------------------------------------------------------- | -------------------------- | ---------------------- | ---------------------------------------- |
| OSV.dev                                                   | vulnerability lookups      | no                     | public API, cached in-process            |
| NVD                                                       | CVE detail                 | optional `NVD_API_KEY` | raises rate limits                       |
| CISA KEV                                                  | known-exploited catalogue  | no                     | public                                   |
| EPSS                                                      | exploit prediction score   | no                     | public                                   |
| SMTP / Resend                                             | invites, digests, OTP mail | yes, optional          | without it mail stays in-app only        |
| User-configured webhooks                                  | outbound event delivery    | per user               | SSRF-guarded by `src/mitigo/netguard.js` |
| User-configured backup destinations (HTTPS / S3 / WebDAV) | user backups               | per user               | same SSRF guard                          |

---

## 3. Request and storage sequence

```mermaid
sequenceDiagram
  autonumber
  participant U as Browser
  participant A as Vercel API (/api/*)
  participant DB as Supabase Postgres
  participant B2 as Backblaze B2
  participant TG as Tigris
  participant GH as GitHub Actions
  participant FB as Filebase

  U->>A: POST /api/reports/:ref/files/ticket
  A->>DB: sum(files.size) for the deployment
  A->>A: pickUploadDriver(used, incoming)
  alt B2 allowance still has room
    A-->>U: presigned PUT to B2 + driver "b2"
    U->>B2: PUT file bytes (15 min window)
  else B2 full, Tigris has room
    A-->>U: presigned PUT to Tigris + driver "tigris"
    U->>TG: PUT file bytes
  else B2 + Tigris full, IDrive e2 wired and has room
    A-->>U: presigned PUT to e2 + driver "idrive" (only once wired)
  else stack full
    A-->>U: 4xx, plain-language "space is full, share a link"
  end
  U->>A: POST /api/reports/:ref/files (register)
  A->>B2: HEAD object, measure real size
  A->>DB: insert files row with storage_driver
  U->>A: GET /api/files/:id
  A->>DB: read row, check permission
  A-->>U: 302 to short-lived presigned GET
  Note over GH,FB: nightly, independent of the app
  GH->>DB: pg_dump via Session pooler (5432)
  GH->>FB: PUT encrypted dump (SigV4)
```

## 4. Failure and data-loss matrix

| If this is lost                           | Impact                                                                            | Recovery                                                                                                                                                                |
| ----------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase project                          | Whole app data gone except attachments                                            | Restore the newest Filebase dump into a new project (`docs/DATABASE-BACKUP.md` section 5), re-point env, keep the same `MITIGO_ENCRYPTION_KEY`                          |
| A single attachment bucket (B2 or Tigris) | That bucket's files are gone                                                      | No cross-bucket copy exists. Restore from the provider's bucket backup if enabled; otherwise those files are lost but the metadata rows remain (downloads fail cleanly) |
| `MITIGO_ENCRYPTION_KEY`                   | Encrypted asset notes, webhook secrets, backup destination secrets are unreadable | None. Keep the key offline (password manager + printed copy)                                                                                                            |
| Filebase passphrase                       | Backups are unreadable                                                            | None. Keep it offline, separate from the Filebase keys                                                                                                                  |
| Vercel project                            | Site down, data safe                                                              | Re-import the repo, re-set the env vars, redeploy                                                                                                                       |
| GitHub repo                               | Source lost, data safe                                                            | Local clone; no automatic mirror exists                                                                                                                                 |

## 5. Known gaps (as of 2027-01-01)

- `main` has no branch protection; a force-push or direct commit is possible.
- The B2 keys and the Tigris secret that were pasted into chats/screenshots are
  unrotated (the owner chose to drop this).
- No restore drill has been run yet; the backup is therefore unproven until
  section 5 of `docs/DATABASE-BACKUP.md` is performed once.
- No uptime monitor is wired; `/api/public/health` is the endpoint to point one at.
- Free-tier Supabase pauses after 7 days of inactivity (the cron backup writes
  once a day and keeps the project active).
- Vercel Hobby allows one concurrent build; batch pushes rather than many small ones.
