# Changelog

All notable changes to Mitigo are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- IDrive e2 as the third attachment bucket: `MITIGO_STORAGE_DRIVER=idrive`
  (allowance 10000 MB) or simply configure `IDRIVE_E2_*` behind B2/Tigris and
  the stack spills into it (B2 -> Tigris -> IDrive e2, 24120 MB combined).
- `vercel.json` edge WAF rule: denies automated clients on
  `POST /api/auth/signup-check` before the function runs. The per-IP count
  (4 per 24 h) stays a one-rule dashboard setting; docs updated.
- Server failures now log `api error id=<id> METHOD /path code message` and
  answer with `{ error, requestId, retryable }` plus an `X-Request-Id` header,
  so a report can be matched to the log line.

### Changed

- `src/mitigo/api.server.js` shed its attachment surface: the five file routes
  and the storage ceiling helpers now live in `src/mitigo/routes/storage.server.js`
  and register on the router through one call, so route order and behaviour are
  unchanged (the generated 116-route catalog is identical).
- `scripts/route-catalog.mjs` reads every module in `src/mitigo/routes` as well
  as `api.server.js`, and the catalog is sorted by path then method so moving a
  route between files is not a diff.
- Project file-limit defaults (`maxFileSizeMb` 25, `maxFilesPerReport` 10,
  `storageQuotaMb` 0) live once in `src/mitigo/storage-caps.js`
  (`PROJECT_FILE_DEFAULTS`) and are imported by the API, guest mode, project
  settings and the report editor instead of being repeated.
- `checks.md` no longer pins a test count, and it gained a storage check list.

- Trash and restore for reports and projects, with automatic version
  snapshots on delete and manual snapshots from the report page.
- Approval quorum for closures, threaded comments, internal notes, comment
  editing/deletion, action items, and creator-or-manager share links with
  expiry (new public `/share/:token` page).
- Project watchers, organisations, workspace announcements (banner in the
  app shell), project cloning and archiving.
- API key expiry, scopes (full/read/comment) and per-key IP allowlist.
- Hash-chained audit log, webhook delivery log with per-attempt records,
  and an `audit` webhook event for SIEM forwarding.
- Login history, server-side account export, and self-service deletion
  requests.
- SMTP/Resend mailer with per-user email notification preferences and
  on-demand user/project digests.
- Compliance evidence packs (SOC 2, ISO 27001, PCI) generated from live
  data in Project settings.
- Burp XML, Nuclei JSONL and Dependabot alerts importers, plus bulk asset
  CSV import.
- Analytics: MTTR trends, SLA burndown, asset heatmap data, CWE coverage,
  dormant findings, retest pass rates, period comparison, and duplicate
  suggestions on the report page.
- Holiday-aware business-day SLAs, stale-draft reminders, retention
  auto-deletion, and per-project maintenance windows.
- OpenAPI 3.1 document at `/api/openapi.json` with a playground in the API
  Center. Persisted health-probe history behind the status page.
- Open-source readiness: MIT licence, contribution guide, code of conduct,
  issue/PR templates, Dependabot, and CI.

### Removed

- Public-hosting targets: `vercel.json`, `render.yaml`, `apphosting.yaml`,
  `firebase.json`, `.firebaserc`, `firebase-app/`, `Dockerfile`,
  `docker-compose.yml`, `.dockerignore`, `vite.config.docker.ts`, the
  `docker-build`, `docker-publish`, `firebase-deploy`, `keep-uat-awake` and
  `refresh-live` workflows, and the `go-live` and `qa:http` scripts. Mitigo is
  now run locally against your own Supabase project; see `deployment.md`.

### Fixed

- Webhook delivery no longer follows redirects blindly: each redirect hop
  is re-validated against the SSRF guard before fetching.
- @mention handling in comments (profile lookup bug) and stricter
  permission checks on share links and announcements.

### Operator actions required

- Apply migrations `0007_indexes.sql`, `0008_feature_tables.sql` and
  `0009_columns.sql` (plus `0003`-`0006` if not yet applied). The app
  degrades gracefully until they are applied.
- Optional: set `MITIGO_SMTP_*` (or `MITIGO_RESEND_API_KEY`) and
  `MITIGO_MAIL_FROM` to enable email; set `MITIGO_PASSKEYS=true` after
  enabling WebAuthn in Supabase Auth.

## [0.1.0] - 2026-12-30

First public development baseline: vulnerability tracker with CVSS scoring,
CVE intelligence (OSV, KEV, EPSS, NVD), workflow rules, SLA escalation,
webhooks with HMAC signing, encrypted backup destinations, guest mode,
Firebase standalone build, and Docker deployment. See the in-app guide at `/docs` for
the full feature history.
