# Mitigo: full infrastructure, configuration and limits reference

**Purpose.** This is a single, self-contained brief you can hand to another engineer
or another AI agent. It describes everything about the deployed Mitigo site: what
runs where, every environment variable, how auth works request by request, the
whole API surface, the database structure, the complete limit model (users,
sign-ups, storage, guests, rate limits), and how to verify the deployment.

**State of the world it describes:** repository `alham-rizvi/Mitigo`, branch
`main` after PR #69 (commit `c28d654`, 2026-12-31). Live production URL
`https://mitigo-seven.vercel.app`. Supabase project `jskzfuypxjoxidxigdjq`
(EU-West Ireland, region `eu-west-1`, Free plan, created 2026-09-25).

---

## 1. What the product is

Mitigo is a security-finding (vulnerability report) manager:

- Projects contain **assets** (systems in scope) and **reports/findings** (each with
  a project-unique reference like `MTG-0001`).
- Findings move through a status workflow, carry severity plus CVSS 3.1/4.0
  scoring, Markdown narrative (impact, steps, PoC, remediation), attachments,
  comments, and an append-only audit log.
- Roles and permissions are enforced **server-side** on every request.
- A full in-app guide (165 topics) is served at `/docs`.
- It also has a local-only **guest mode**: a complete workspace in the browser,
  no account, no server.

---

## 2. Runtime topology

```
Browser (React, TanStack Start SSR + hydrated SPA)
   |
   |-- relative fetch() to /api/*  ------> Nitro server handler (src/mitigo/api.server.js)
   |                                           |  single catch-all route: src/routes/api/$.ts
   |                                           |  runs on Vercel Functions (Node), Hobby plan
   |                                           |
   |                                           +--> Supabase Postgres (service-role key, bypasses RLS)
   |                                           +--> Supabase Auth (getUser for bearer tokens)
   |                                           +--> Supabase Storage (private "attachments" bucket)
   |                                           +--> outbound: OSV / NVD / CISA KEV / EPSS, webhooks, mail
   |
   |-- Supabase client SDK (publishable key) --> Supabase Auth (OAuth, OTP, session)
                                                Supabase Realtime (websocket doorbell)
                                                Supabase Storage signed uploads (large files)
```

| Piece | Where it runs | Notes |
| --- | --- | --- |
| App + `/api/*` | Vercel project `mitigo` (team `team_zB5AKwq9jFpWE60pMaUnOyFu`), `vercel.json` sets `framework: null`, build `NITRO_PRESET=vercel npm run build`, output `.vercel/output` | Every push to `main` redeploys |
| Database, Auth, Realtime, Storage | Supabase project `jskzfuypxjoxidxigdjq` | Free plan |
| Static Firebase SPA | Firebase Hosting site `mitigo-1bba9` (`firebase-app/`, own package.json + Firestore rules) | Optional parallel build, not used by the main site |
| UAT | Render `mitigo-uat` (`render.yaml`, Dockerfile, free plan) | Spins down after inactivity |

Node 22 is pinned (`.nvmrc`, Dockerfile base image `node:22-alpine`). The Docker
build uses `vite.config.docker.ts` (Nitro `node-server` preset); the Vercel build
uses the default `vite.config.ts` (Nitro cloudflare-module preset, deployed as a
Vercel function).

---

## 3. Environment variables

Copy `.env.example` to `.env` for local work. `VITE_`-prefixed values are
**build-time and public** (they ship in the browser bundle). Everything else is
server-only and must never be committed or exposed to the client.

| Variable | Secret | Read by | Value / purpose |
| --- | --- | --- | --- |
| `SUPABASE_URL` | no | server | `https://jskzfuypxjoxidxigdjq.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | no | server | `sb_publishable_…` (new-style opaque key) |
| `SUPABASE_SERVICE_ROLE_KEY` | **yes** | server | service-role / `sb_secret_…`. If both are set, this name wins; the code also accepts `SUPABASE_SECRET_KEY` |
| `MITIGO_ENCRYPTION_KEY` | **yes** | server | 64 hex chars (`openssl rand -hex 32`). Encrypts asset credential notes, backup-destination secrets, webhook signing secrets and backup passphrases (AES-256-GCM, scrypt v2). Losing it makes existing ciphertext unreadable |
| `VITE_SUPABASE_URL` | build-time | browser bundle | same URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | build-time | browser bundle | same publishable key |
| `VITE_SUPABASE_PROJECT_ID` | build-time | browser bundle | `jskzfuypxjoxidxigdjq` |
| `MITIGO_SMTP_HOST` / `_PORT` / `_USER` / `_PASS` / `_SECURE` | **yes** | server | optional SMTP transport for invites and digests |
| `MITIGO_RESEND_API_KEY` | **yes** | server | alternative mail transport |
| `MITIGO_MAIL_FROM` | no | server | e.g. `Mitigo <no-reply@yourdomain>` |
| `MITIGO_AUTH_CODE_FLOW` | no | server | `true` enables the 6-digit email code button (requires `{{ .Token }}` in Supabase email templates) |
| `MITIGO_PASSKEYS` | no | server | reserved, no effect: passkey sign-in is not implemented in this build |
| `NVD_API_KEY` | **yes** | server | optional, raises NVD rate limits for CVE lookup |

Supabase's new key model: `sb_publishable_…` and `sb_secret_…` are opaque strings,
not JWTs. The server client sends an opaque key as the `apikey` header and removes
any `Authorization: Bearer` header that would equal it.

Behaviour with missing config: without `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`
the browser client falls back to a stub that resolves "no session", so guest mode
works and sign-in is disabled with a clear message. `/api/public/health` reports
`misconfigured: true` and the list of missing required variables.

---

## 4. Auth: how a request is authenticated, step by step

### 4.1 Sign-in methods (what the login page offers)

The login page asks `GET /api/auth/providers` and renders exactly what that returns:

```json
{ "email": true, "google": true, "microsoft": false, "passkeys": false,
  "signup": true, "known": true, "oauth": ["google"], "codeFlow": false }
```

That endpoint reads Supabase's `GET /auth/v1/settings` server-side with the
publishable key, caches the answer for 60 seconds, and maps
`external` provider flags to Mitigo ids. Currently live:** email + Google**.

- `oauth` is the ordered list of enabled providers. Button catalog (19):
  google, microsoft, github, gitlab, bitbucket, apple, linkedin, discord,
  facebook, twitch, twitter, slack, spotify, notion, kakao, keycloak, zoom,
  workos, figma. Supabase identity names differ for three of them:
  `azure` -> microsoft, `linkedin_oidc` -> linkedin, `slack_oidc` -> slack.
- `codeFlow` is true only when `MITIGO_AUTH_CODE_FLOW=true`. Until then the page
  shows "Email me a sign-in link" only; when true it shows "Email me a code".
- `signup` is `disable_signup !== true`, so turning sign-up off in the Supabase
  dashboard is respected by the UI.
- The page shows a "Recommended: sign in with Google or GitHub" hint over the
  provider buttons (naming only the ones actually enabled) and uses real brand
  marks, including the GitHub SVG.

How each provider signs in: `supabase.auth.signInWithOAuth({ provider, options:
{ redirectTo: <origin>/auth/callback } })`. After the provider redirects back,
`src/routes/auth.callback.tsx` (client-only, `ssr: false`) calls
`supabase.auth.exchangeCodeForSession(code)` and navigates to the safe `next`
path stored in `sessionStorage` (`/dashboard` or the user's home project).

Email sign-in: `signInWithOtp({ email, options: { shouldCreateUser: true,
emailRedirectTo: <origin>/auth/callback } })` for magic link, and
`verifyOtp({ email, token, type: 'email' })` for the 6-digit code. Requests are
throttled client-side with a 60-second resend timer; a 429 from Supabase maps to
"Too many requests. Wait a minute and try again."

### 4.2 Session on the server: what every `/api/*` request goes through

`src/routes/api/$.ts` forwards GET/POST/PATCH/DELETE to `handleApi(request)` in
`src/mitigo/api.server.js`, in this exact order:

1. **Parse the path** and match it against the 114 registered routes
   (`on(method, pattern, handler, { public })`). No match -> `404 {"error":"Not found"}`.
2. **Coarse per-IP gate BEFORE auth and BEFORE reading the body:** 600 requests
   per minute per IP (`x-forwarded-for`, fallback `unknown`). This exists so a
   flood of garbage tokens cannot make the server call Supabase Auth on every
   request (cheap CPU/bill burn). Over the limit -> `429`.
3. **Resolve the credential** from `Authorization: Bearer <token>`:
   - Token starting `mtg_` is a **project API key**. The server hashes it
     (SHA-256), looks up `api_keys.token_hash`, checks expiry, IP allowlist and
     the project's `allowApiKeys` rule, then sets the effective user to the
     key's creator and pins `keyProject` to the key's project. `last_used_at`
     is updated at most once every 5 minutes.
   - Anything else is treated as a **Supabase session JWT** and verified with
     `supabaseAdmin.auth.getUser(token)`.
   - No token, invalid token, invalid key -> for a private route, `401
     {"error":"Sign in required"}` (or `403` for a scoped/expired key). For a
     route registered `public: true`, the request continues as anonymous.
   - First sign-in per hour records a row in `login_events` (ip hash, user
     agent, device label).
4. **Read the JSON body** (POST/PATCH/DELETE only). Body text over 4,000,000
   characters -> `413 {"error":"Request is too large"}`. Unparseable -> `400`.
5. **Load the profile** (created on first sight via `ensureProfile`).
6. **Per-route rate limits** (in-memory, per process):
   invite accept 10/min per IP, joins 30/min, POST `*/test|*/run` 20/min per
   account, connectors 120/min per IP, `/api/health` 30/min, public routes
   300/min per IP, `/api/public/*` 60/min per IP, writes
   (`POST /api/reports/*` or `/api/projects/*`) 120/min per account, `/api/state`
   120/min per account. Over -> `429`.
7. **API-key scoping**: a key cannot call account endpoints (`/api/state`,
   `/api/me*`, `/api/auth/*`), cannot create projects/orgs/announcements, and
   can only touch its own project. Scope `read` allows GET only; scope `comment`
   allows GET and POST.
8. **Project write guards**: if a write targets a project that is archived
   (`rules.admin.archived`) -> `403`. If it is inside a maintenance window and
   the caller is not a manager -> `403`.
9. **Run the handler.** Domain checks happen inside each handler (role
   permissions, workflow rules, quotas).
10. **Account activity**: successful state-changing calls on mapped routes add
    an `activity_events` row for the signed-in user (kind, target, time).
11. **Response**: JSON with `Cache-Control: private, no-store`,
    `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
    Errors are `HttpError` -> `{ error }` with its status; anything else logs and
    returns `500 {"error":"Server error - please try again"}`.

### 4.3 Session on the client

`store.jsx` boots by racing `supabase.auth.getSession()` against a 3-second
timeout:

- session present -> sets the user id, `GET /api/me` and `GET /api/state`, clears
  any guest session, applies appearance preferences and subscribes to
  `onAuthStateChange` (sign-out clears state, sign-in re-boots).
- no session but a guest session exists -> boots the guest workspace from
  `localStorage`.
- neither -> login page.

Signing out everywhere is `POST /api/me/signout-everywhere` (calls Supabase
admin sign-out with scope `global`).

### 4.4 Supabase Auth configuration that must hold

- **Site URL** and **Redirect URLs**: the production URL plus Vercel preview
  URLs plus `http://localhost:3000/**`. OAuth redirect URI for every provider is
  always `https://jskzfuypxjoxidxigdjq.supabase.co/auth/v1/callback`.
- **Email provider** on. **Anonymous sign-ins** off (guest mode is local only
  and never creates Supabase anonymous users).
- **Templates**: the 6-digit code needs `{{ .Token }}` in both the "Magic link or
  OTP" and "Confirm sign up" templates. Free-plan projects created on or after
  2026-06-03 can only edit templates after custom SMTP is configured.
- Built-in Supabase mailer limit: **2 auth emails per hour per project**, which
  is why real sign-ups need custom SMTP (Resend free tier is enough).
- Refresh-token rotation may be on or off; the client tolerates either.

---

## 5. The API surface (114 routes)

10 are public (no session needed), 104 require authentication. Format column:
route pattern, auth, purpose.

### Public

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/openapi.json` | OpenAPI 3.1 spec |
| GET | `/api/auth/providers` | enabled sign-in methods (cached 60 s) |
| GET | `/api/public/health` | health probe for `/status` and uptime monitors |
| GET | `/api/public/health-history` | recent probe rows |
| GET | `/api/public/stats` | aggregate, non-identifying counters |
| GET | `/api/public/projects` | sanitized public project list (visibility-gated) |
| GET | `/api/public/projects/:id` | sanitized project summary, 404-oracle-free |
| GET | `/api/public/invite/:token` | invite link description (no secrets) |
| GET | `/api/public/share/:token` | printable share-link summary |
| GET | `/api/public/cve/:id` | OSV + KEV + EPSS lookup |

### Authenticated (grouped, 104 routes)

**Account and backup destinations (23).** `GET/PATCH /api/me`,
`GET /api/me/profile`, `/api/me/login-history`, `/api/me/activity`,
`/api/me/security-signals`, `/api/me/sessions`,
`POST /api/me/signout-everywhere`, `POST /api/auth/signout-everywhere`,
`POST /api/me/export`, `POST /api/me/delete`, `POST /api/me/digest/test`,
`GET /api/passkeys`, `GET /api/rate-limit/policy`, `GET /api/health`,
`POST /api/notifications/read-all`, `POST /api/notifications/:id/read`,
`GET/POST /api/me/connections`, `PATCH/DELETE /api/me/connections/:id`,
`POST /api/me/connections/:id/test`, `POST /api/me/connections/:id/run`.

**Projects, membership and sharing (27).** `POST /api/projects`,
`PATCH /api/projects/:pid`, `/transfer`, `/invite`, `/join` (GET + POST),
`/roles` (POST, PATCH `/:id`, DELETE `/:id`), `/members/:id` (PATCH, DELETE),
`/invites/:id/approve|reject|decline`, `DELETE /api/invites/:id`,
`POST /api/invites/accept`, `/watchers` (GET + POST), `/clone`,
`/archive-toggle`, `/branding` (GET + POST), `/compliance/:framework`,
`/share-links` (GET + POST), `DELETE /api/share-links/:id`,
`POST /api/projects/:pid/digest/send`.

**Reports and lifecycle (26).** `POST /api/projects/:pid/reports`,
`PATCH /api/reports/:ref`, `DELETE /api/reports/:ref`,
`POST /api/reports/:ref/restore`, `/fix`, `/closure`, `/revalidation`,
`/reval-result`, `/approve`, `/reject`, `/side`, `/assign`, `/severity`,
`/watch`, `/share`, `/comments`, `/comments/:cid/react`,
`/comments/:cid/edit`, `DELETE /api/reports/:ref/comments/:cid`, `/actions`,
`/versions` (GET + POST), `GET /api/projects/:pid/versions/:ref`,
`GET /api/projects/:pid/reports/:ref/versions`.

**Attachments (3).** `POST /api/reports/:ref/files` (inline base64, up to 2 MB),
`POST /api/reports/:ref/files/ticket` (signed direct-to-storage upload ticket),
`POST /api/reports/:ref/files/register` (record metadata after the direct
upload). `GET /api/files/:id` (302 to a one-minute signed URL for stored
objects, inline body for legacy rows), `DELETE /api/files/:id` and
`GET /api/projects/:pid/evidence-zip` live in the group below.

**Settings, rules, integrations (7).** `PATCH /api/projects/:pid/rules`,
`POST /api/projects/:pid/keys`, `DELETE /api/keys/:id`,
`POST /api/webhooks`, `DELETE /api/webhooks/:id`, `POST /api/webhooks/:id/test`,
`GET /api/projects/:pid/webhooks/:id/deliveries`.

**Assets (4).** `POST /api/projects/:pid/assets`, `PATCH/DELETE /api/assets/:id`,
`POST /api/projects/:pid/assets-import`.

**Audit, exports, importers, connectors, orgs, announcements (13).**
`GET /api/audit` (`?limit=` up to 10000, default 2000),
`GET /api/projects/:pid/audit`, `GET /api/projects/:pid/evidence-zip`,
`GET /api/files/:id`, `DELETE /api/files/:id`,
`POST /api/importers/nuclei|burp|dependabot`, `GET /api/connectors/cve/:id`,
`/recent`, `/latest`, `GET/POST /api/orgs`, `POST /api/orgs/:id/archive`,
`GET/POST /api/announcements`.

**State (1).** `GET /api/state`.

**`GET /api/state`** is the single hydration payload: the signed-in user's
projects, members, assets, reports (newest first), report history, comments,
files (metadata only, never bodies), custom roles, rules, invites, join
requests, audit rows (role-gated), notifications (last 100), watchers, webhook
metadata, organisations, announcements, API-key metadata,
`storage: { byProject: { pid: { bytes, quotaMb, maxFileSizeMb } }, totalBytes }`.

---

## 6. Data model

27 tables in `supabase/schema.sql` (which is the 14 migration files in
`drizzle/migrations/` concatenated; regenerate with
`node scripts/build-schema-sql.mjs`). 35 indexes. RLS enabled on every table and
`anon`/`authenticated` revoked from all of them, so the browser publishable key
reaches nothing through PostgREST; only the service-role key used by the API
server can read or write.

| Table | Holds |
| --- | --- |
| `profiles` | one row per account: name, email, job role, org, timezone, skills, avatar, theme, `prefs` JSON (appearance, home project, notification toggles, quiet hours, backup connection metadata), `onboarded` |
| `projects` | id, name, description, prefix, owner_id, org_id, archived, created_at |
| `members` | project membership: user_id, role (built-in or `custom` + custom_role), status, invited_at |
| `custom_roles` | per-project named permission sets |
| `invites` | email invites and open join links, with role, expiry, status, token hash |
| `assets` | systems in scope; `credentials_enc` is AES-256-GCM ciphertext |
| `reports` | findings: ref_id, title, severity, status, narrative fields, CVSS, details JSON, approvals JSON, deleted_at (trash), comments_disabled, scope |
| `report_history` | status transitions with who and when |
| `comments` | comments, internal notes, action items; threads via parent_id; reactions JSON |
| `files` | attachment metadata: name, mime, size, uploaded_by, `storage_path` (new) or inline `b64` (legacy, now nullable) |
| `notifications` | in-app notifications: text, report_id, kind, read |
| `audit` | append-only, hash-chained log: project_id, who, action, item, prev_hash, hash |
| `rules` | per-project settings as a JSON `data` blob (see section 8) |
| `api_keys` | name, prefix, `token_hash` (never the key), scopes, expires_at, allowed_ips, last_used_at |
| `webhooks` | url, events, format, encrypted signing secret |
| `sla_log` | SLA breach records |
| `report_watchers`, `project_watchers` | follow notifications |
| `organizations` | project grouping, colour, archived |
| `share_links` | hashed token, expiry, sanitized printable summary |
| `login_events` | per-account sign-in history: kind, ip hash, device label |
| `activity_events` | per-account activity log with date/time |
| `announcements` | workspace or project notices |
| `health_probes` | uptime history behind `/status` |
| `webhook_deliveries` | per-attempt delivery log with status and error |
| `report_versions` | snapshots for report restoration |
| `passkeys` | table present, feature not implemented in this build |

**Storage objects.** Attachment binaries live in the private Supabase Storage
bucket `attachments` (created by `0013_file_storage.sql`, `file_size_limit`
26,214,400 bytes = 25 MiB). Object keys are
`<project_id>/<report_id>/<file_id>-<safe_name>`. No storage policies exist, so
the browser publishable key cannot read or write the bucket; only the server's
service-role key mints URLs.

---

## 7. Limits: the complete model

### 7.1 Users, sign-ups and seats

| Question | Answer |
| --- | --- |
| Is there a cap on how many people can sign up? | **No application-level cap.** Supabase is the identity provider; sign-ups are bounded only by the Supabase plan and mail capacity. |
| Supabase Free plan ceiling | **50,000 monthly active users**, 500 MB database, 1 GB file storage, 5 GB egress, 2 projects, no backups. Pro ($25/mo) raises this to 100,000 MAU, 8 GB disk, 100 GB storage, daily backups. |
| Sign-up soft gate | `/api/auth/providers` exposes `signup` from `disable_signup`, so flipping "Allow new users to sign up" off in Supabase hides the sign-up path in the UI. |
| Per-project members | Unlimited. 10 built-in roles (Owner, Project Manager, Security Lead, Pentester, QA / Retester, Developer, DevOps, Auditor, Client, Viewer) plus per-project custom roles. |
| Per-project owners | Exactly one owner of record (`projects.owner_id`, transferable). |
| Rate ceilings per user | 120 writes/min, 120 state polls/min, 30 health checks/min, 20 connection tests/runs/min. |
| Request ceiling | 600 requests/min per IP before auth, 300/min for public routes, 60/min for `/api/public/*`. |

So: the platform itself imposes no seat count; the real ceilings are the
Supabase plan (50k MAU on Free) and the per-minute rate limits above.

### 7.2 Storage limits

| Dimension | Default | Range / enforcement |
| --- | --- | --- |
| Per-file attachment size | **25 MB** | Project rule `maxFileSizeMb`; 0 means the 25 MB default; **hard ceiling 25 MB** (clamped server-side) |
| Files per finding | 10 | Rule `maxFilesPerReport`; 0 means 10; up to 50 |
| Per-project storage quota | off (`0`) | Rule `storageQuotaMb`; 0 = no total cap; cap 10,240 MB. Enforced at ticket issue, at upload register and on inline uploads; the error names the MB left |
| Guest per-project storage | **25 MB** | `GUEST_LIMITS.maxStoragePerProjectMb`; overridable per project by a rule, but guests are also bounded by browser storage (~5 MB) |
| Inline upload path | up to 2 MB of raw file (≈2.7 MB base64) per request | The API rejects bodies over 4,000,000 characters with 413 |
| Direct upload path | 2 MB to 25 MB | Browser PUTs to Supabase Storage with a signed ticket, so Vercel's 4.5 MB request-body limit does not apply |
| Backup payload files | 20 MB total per backup | Separate from project quotas |
| Avatar | 300 KB | |
| Database blob cost | Legacy inline rows store base64, which is ~4/3 the file size | New rows keep only metadata in Postgres |

Vercel Functions accept request bodies up to **4.5 MB** by default (20 MiB in
public beta, requiring fluid compute + Performance 4 GB memory + a project env
flag). That is the reason for the two-tier upload design; do not assume a larger
body reaches the handler.

### 7.3 Guest mode limits

`GUEST_LIMITS = { maxProjects: 3, maxReports: 20, maxGuestAccounts: 3, maxStoragePerProjectMb: 25 }`

- **3 guest workspaces per browser** (enforced in `createGuestSession`; the login
  page shows `n/3 guest accounts used` and disables the add button at 3).
- **3 projects** and **20 findings** per guest account, enforced on create, clone
  and report creation.
- **25 MB of attachments per guest project**, 25 MB per file, and the practical
  ceiling is the browser's ~5 MB localStorage.
- Guest data lives entirely in this browser under `mitigo-guest-data` with a
  session pointer in `mitigo-guest-session`. Nothing is uploaded. Invites work
  between guest accounts in the same browser.
- Not available to guests: invite links to other devices, API keys, webhooks,
  backups, real-time collaboration.
- A guest ID (`GUEST-XXXXXX`) is the only key to the workspace; clearing site
  data destroys it.

### 7.4 Other limits worth knowing

- Invite accept 10/min per IP, joins 30/min per IP (against brute-force).
- CVE lookup 120/min per IP; results cached.
- Audit export `limit` up to 10,000 rows per request (default 2,000).
- Notifications returned in state: last 100. Audit rows in state: role-gated,
  newest rows. Login history: last 50. Webhook deliveries: last 50.
  Report versions: last 20.
- Comments up to 4,000 characters, report title 200 characters, project name 80,
  announcement text 500, audit item 120.

---

## 8. Project rules (the `rules.data` JSON blob)

Defaults come from `defaultRules()` in `api.server.js` and are mirrored in
`guest.js` and `store.jsx`.

| Group | Fields |
| --- | --- |
| SLA | `sla` per severity (days), `businessDaysSla`, `slaWarn`, `slaWarnDays`, `slaHolidays`, `escalateOverdue`, `staleFixedWarnDays` |
| Workflow | `whoCanReport` (Pentesters / Any member), `autoAssign`, `revalWho`, `revalCooldownDays`, `retestMandatory`, `commitRequired`, `evidenceRequired`, `approveBy`, `approvalQuorum`, `requireAssigneeBeforeFix`, `preventSelfApprove`, `customStatuses`, `requiredByStatus`, `autoAssignRules` |
| Reporting | `required` (list of mandatory fields per report), `scheme` (CVSS 4.0 / 3.1), `severityFromCvss`, `allowDrafts`, `templates`, `customFields` |
| Attachments | `maxFileSizeMb` (default 25), `maxFilesPerReport` (default 10), `storageQuotaMb` (default 0), `criticalEvidenceMb` |
| Retention | `retentionDays`, `retentionClosedDays`, `retentionAuditDays`, `staleDraftDays` |
| Access | `access`: `visibility` (private / signed_in / public), `guestAccess`, `confidentiality` (public / internal / confidential; confidential forces private, internal caps at signed_in), `joinPolicy` (invite / link / request) |
| Integrations | `allowApiKeys`, `allowWebhooks` |
| Branding/digests | `branding` (name, colour, footer, logoUrl), `digest` (to, every, lastSent), `landingPage`, `autoJoinDomain`, `tags` |
| Admin | `admin.archived`, `maintenanceUntil`, `timezone`, `defaultAssigneeId` |

The rules PATCH endpoint clamps every numeric field: `maxFileSizeMb` 0..25,
`maxFilesPerReport` 0..50, `storageQuotaMb` 0..10240, `retentionDays` 0..3650,
`approvalQuorum` 1..10, and so on.

---

## 9. Security posture (as built)

- **Authorization** is computed server-side: 16 permissions
  (`view`, `create_report`, `edit_report`, `assign`, `comment`, `change_status`,
  `retest`, `approve_closure`, `delete_report`, `manage_assets`,
  `manage_members`, `manage_settings`, `manage_integrations`, `edit_rules`,
  `export`, `view_audit`) mapped to 10 built-in roles in `src/mitigo/roles.js`,
  identical in the API server and the guest engine.
- **RLS + revoked grants** on all 27 tables (migration `0012` and the
  verification block in `schema.sql` fail loudly if any table lacks RLS).
- **Encryption at rest**: AES-256-GCM v2 with scrypt-derived keys for asset
  credential notes, backup secrets, webhook signing secrets, backup passphrases.
- **SSRF guard** (`netguard.js`) on every outbound webhook and backup URL,
  including redirect hops and cloud metadata addresses.
- **Audit hash chain**: each row carries `prev_hash` and `hash`.
- **Rate limits** described above, deliberately in-memory per instance.
- **Headers** (set in `src/server.ts` and mirrored in `firebase.json` and
  `firebase-app/nginx.conf`): `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: SAMEORIGIN`, `Cross-Origin-Opener-Policy:
  same-origin-allow-popups`, `Strict-Transport-Security: max-age=31536000;
  includeSubDomains`, and a CSP of
  `default-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none';
  frame-ancestors 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'
  'unsafe-inline'; img-src 'self' data: blob: <supabase>; media-src 'self'
  blob:; font-src 'self' data:; connect-src 'self' <supabase> <wss supabase>`.
  `unsafe-inline` is needed for the inline hydration bootstrap and inline style
  attributes; React escapes rendered values and Markdown renders through an
  allowlist.
- **Cache policy**: hashed `/assets/*` immutable for a year; HTML
  `no-cache`; API responses `private, no-store`.
- **Secrets** live only in the hosting panel as Sensitive variables.

---

## 10. Verification and tests

45 test files, 313 tests (`npm test`). The in-app guide has 165 topics
(`/docs`). QA scripts:

```bash
npm run qa:guest      # 51 checks, full guest lifecycle
npm run qa:collab     # 57 checks, two accounts collaborating
npm run qa:security   # 15 checks, cross-account confidentiality
npm run go-live -- https://yourdomain   # deployed checks (needs network)
npm run qa:http -- https://yourdomain   # page + header sweep
```

The QA scripts lift the per-browser guest cap in-process (they create more than
3 workspaces); the cap itself is covered by `src/test/guest.test.ts`.

Coverage highlights: the 114-route endpoint sweep (anonymous, stranger,
confidentiality marker, no 500s), the role matrix (roles x gated actions),
session handling, security headers, config coverage, docs content, storage
upload endpoints (`src/test/file-storage.test.ts`), the Storage card
(`src/test/storage-card.test.tsx`) and the login page providers
(`src/test/auth-login-providers.test.tsx`).

---

## 11. Deployment checklist (reproducing this site)

1. **Supabase**: new project -> SQL Editor -> paste `supabase/schema.sql` ->
   Run. It creates 27 tables, 35 indexes, triggers, RLS policies and the private
   `attachments` bucket.
2. **Supabase Auth**: Site URL + Redirect URLs (`https://yourdomain/**`, preview
   URLs, `http://localhost:3000/**`); email provider on; anonymous sign-ins off;
   optional OAuth providers with redirect URI
   `https://<ref>.supabase.co/auth/v1/callback`; custom SMTP so OTP mail works
   (built-in mailer is capped at 2 emails/hour).
3. **Env**: set the table in section 3 on the host; mark
   `SUPABASE_SERVICE_ROLE_KEY` and `MITIGO_ENCRYPTION_KEY` sensitive; redeploy.
4. **Build/deploy**: Vercel uses `vercel.json`; Docker uses `Dockerfile` +
   `vite.config.docker.ts`; Render uses `render.yaml`. Health check path:
   `/api/public/health`.
5. **Verify**: `/api/auth/providers` returns the expected enabled set;
   `/api/public/health` reports no `misconfigured`; the two-account
   confidentiality check in section 10 passes.

---

## 12. Open operator items at the time of writing

1. **Apply `drizzle/migrations/0013_file_storage.sql`** (or re-run the
   regenerated `supabase/schema.sql`) in the Supabase SQL editor. Until then the
   `attachments` bucket does not exist and uploads over ~2 MB cannot pass the
   API request ceiling; inline uploads up to 2 MB still work.
2. **Vercel env**: confirm `SUPABASE_SERVICE_ROLE_KEY` and
   `MITIGO_ENCRYPTION_KEY` are set to real values in production (an empty
   `MITIGO_ENCRYPTION_KEY` was observed earlier and blocks encrypted fields and
   marks health as misconfigured).
3. **Supabase mailer**: without custom SMTP only 2 auth emails/hour are sent
   project-wide. Domain + SMTP (Resend is the cheapest built-in path) is needed
   for real sign-up volume, and unlocks the 6-digit code flow by allowing the
   `{{ .Token }}` template edit.
4. **GitHub / other OAuth providers**: switch them on in Supabase with the
   client ID, secret and the redirect URI above; no code change is needed.
5. **Backups**: Free plan has none; either run `pg_dump` manually, use the in-app
   backup destinations (Settings -> Storage -> Set up cloud storage), or upgrade
   to Pro.
