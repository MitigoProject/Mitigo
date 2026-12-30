# Security policy

## Supported versions

Mitigo is developed in the open on the `main` branch of this repository.
Security fixes land on `main` first and are released from there. Older
commits and forks are not separately maintained, so please run a recent
`main` (or a tagged release, once available) to receive fixes.

## Reporting a vulnerability

Please report security issues privately, never as public issues:

- Preferred: GitHub private vulnerability reporting for this repository
  (Security tab > Report a vulnerability), or
- Open a regular issue asking for a private contact channel, without
  describing the vulnerability, and the maintainer will follow up.

Include: affected component (web app, API, Firebase build, Docker image),
steps to reproduce, impact, and any proof of concept. Real exploit details
stay private until a fix is available.

Response targets (best effort, volunteer project): acknowledgement within a
few days, triage and fix timeline shared with the reporter, and a public
advisory after the fix ships. There is no paid bug bounty.

## Scope

In scope:

- Authentication and session handling (Supabase Auth, Firebase Auth build)
- Authorization in the API layer and in Firestore Security Rules
- Project access and confidentiality model (visibility ceilings, audit log)
- File upload/download, exports and backups (secret handling)
- Outbound request safety (webhooks, backup destinations, CVE connectors)
- The Docker images and deployment examples in this repo

Out of scope:

- Issues requiring physical access to a victim's device or browser profile
- Social engineering, phishing content hosted outside Mitigo
- Vulnerabilities in third-party services Mitigo depends on (Supabase,
  Firebase, Cloudflare, OSV/NVD) with no Mitigo-specific impact; report
  those to the respective vendors
- Denial of service against public free-tier infrastructure limits
- Automated scanner output without a working proof of concept, and
  missing-header/best-practice findings on an instance whose reverse
  proxy or DNS the operator misconfigured (fix the deployment, then
  re-test)
- Problems in the operator's own domain, DNS, email (SPF/DKIM/DMARC), or
  registrar account; these are deployment configuration, documented in
  `todo.md`
- Public client identifiers: Supabase publishable keys and Firebase web
  app config values (`apiKey`, `appId`, ...) are not secrets by design.
  The security boundary is the server authorization layer and the
  Firestore Security Rules, never the obscurity of those values
- Reports against expired/abandoned domains or subdomains that point at
  Mitigo but are no longer controlled by the project

## Credential posture

- The repository contains **no hardcoded API keys, tokens, or passwords**.
  Every credential is read from environment variables (see `.env.example`
  templates); real `.env` files are gitignored and must never be committed.
- If a real `sb_secret_…` service-role key, database password, or OAuth
  client secret is ever committed or pasted anywhere public, treat it as
  compromised: rotate it immediately in the provider dashboard. Auth
  publishable keys remain public by design, but rotating them is cheap
  insurance after any accidental exposure.

## Security features in this codebase

- Every permission and workflow rule is enforced server-side in
  `src/mitigo/api.server.js`, including for API-key calls; the browser is
  never trusted for authorization decisions.
- Invite acceptance is bound to the invited email; Owner role grants and
  Owner-member changes are Owner-only.
- Asset credentials, backup secrets and webhook URLs are encrypted or
  masked server-side and only returned to roles that need them. Field
  encryption is AES-256-GCM with scrypt-derived keys (N=32768) from
  `MITIGO_ENCRYPTION_KEY` (use a long random key, e.g. `openssl rand -hex
  32`; short keys trigger a loud boot warning). Ciphertexts are versioned
  (`v2.…`); legacy rows remain readable so key derivation can be upgraded
  without data loss. Rotate by re-saving secrets under the new key (steps
  in `.env.example`).
- SSRF guard (`src/mitigo/netguard.js`) on all outbound URLs: HTTPS only,
  credentials in URLs rejected, private/reserved/link-local/metadata
  ranges and intranet names blocked, DNS resolution re-checked.
- CSV exports neutralize spreadsheet formula injection; Markdown rendering
  is escape-first with scheme-restricted links.
- Per-isolate rate limits on invites, tests, connectors and public
  endpoints; request body size cap; API keys stored as SHA-256 hashes.
- Response hardening: `X-Content-Type-Options: nosniff`, strict referrer
  policy, permissions policy, and `Cross-Origin-Opener-Policy` at the
  server entry; JSON APIs always `private, no-store`.
- Production client bundles ship without sourcemaps. Obfuscation is optional
  (`node scripts/obfuscate.mjs` after a build) and OFF by default: mangling the
  bundle previously broke hydration on the deployed site.
  Note: obfuscation slows down copying; it is not encryption and not a
  substitute for the controls above.
- The Firebase build (`firebase-app/`) does all data access from the client
  SDK, secured by `firestore.rules`: membership-gated reads, manager-gated
  member changes, immutable report identity fields and comments.

## Secure deployment checklist

- Keep secrets server-side only: `SUPABASE_SERVICE_ROLE_KEY`, database
  passwords, Firebase service-account keys. The `VITE_*` / web API keys are
  public client identifiers by design; the rules and API checks are the
  boundary.
- Never commit `.env` files (`.env.example` is the template; `.env` is
  gitignored). Rotate any key that was ever pasted into a chat, screenshot,
  or public issue.
- In Supabase: set the Site URL to your real domain and add only your own
  domains as redirect URLs. Enable only the OAuth providers you use.
- In Firebase: deploy `firestore.rules` with the app
  (`firebase deploy --only hosting,firestore:rules`) and restrict the web
  API key by HTTP referrer in Google Cloud Console if you want an extra
  layer on top of the rules.
- Put HTTPS in front of Docker deployments (reverse proxy) and keep image
  rebuilds current: `docker compose up -d --build` after pulling fixes.
- Back up your database on your own schedule; Mitigo's built-in backup
  destinations send snapshots to storage you control.

## Acknowledgments

Reporters who follow responsible disclosure are credited in the fix commit
and release notes, unless they prefer to stay anonymous. Thank you for
helping keep Mitigo and its users safe.
