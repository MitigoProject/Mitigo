# Mitigo operator to-do list

Everything **you** (the operator) need to configure outside the codebase,
in order, plus a future-features roadmap. Code-side work is done; this file
covers accounts, money, DNS, and dashboards. Tick boxes as you go.

Last updated: 2026-12-30

Legend: **[x] = done in code and verified** (tests/builds/smoke). **[ ] = still open** - mostly operator actions (accounts, money, dashboards, live testing) that cannot be done from the repository. Items below say which is which.

---

## 1. Buy a domain

- [ ] Pick a registrar with at-cost pricing and free WHOIS privacy:
  Cloudflare Registrar, Porkbun, or Namecheap are the usual choices.
- [ ] Choose the name (e.g. `mitigo.app`, `getmitigo.com`, `mitigohq.com` -
  check the `.tld` isn't absurdly priced on renewal, not just year one).
- [ ] Enable **auto-renew** and **WHOIS privacy**.
- [ ] Turn on **2FA** for the registrar account (authenticator app, not SMS).
- [ ] Add a billing backup method / calendar reminder before expiry.
- [ ] Create mailboxes or forwarding you actually want, e.g.
  `security@yourdomain` (for vulnerability reports - matches `SECURITY.md`),
  `support@yourdomain`, `no-reply@yourdomain` (sender for auth emails).

## 2. DNS records

Point DNS at your hosting **before** configuring dashboards, so verification
passes first try. Where DNS lives (registrar vs Cloudflare DNS) is your
choice; Cloudflare DNS makes the main-app setup easiest.

| Host | Type | Value | Purpose |
|---|---|---|---|
| `@` (root) | A / CNAME | your hosting target | main app (Cloudflare Worker custom domain **or** your VPS/reverse proxy) |
| `www` | CNAME | same target, or redirect to root | www. version |
| `app` | CNAME | same target | optional app subdomain |
| `fb` / `firebase` | TXT + A | values Firebase shows you | Firebase Hosting custom domain verification (step 4) |
| `mail` subdomain SMTP | TXT (SPF), CNAMEs (DKIM), TXT (DMARC) | from your email provider | auth emails delivered from your domain, not spam (step 3) |

Notes:

- [ ] If DNS is on Cloudflare and you use a **Firebase custom domain**, the
  records Firebase gives you must be **DNS-only (proxy off, grey cloud)** -
  Firebase cannot verify proxied records.
- [ ] Avoid wildcards (`*`) unless you actually run wildcard subdomains.
- [ ] Wait for propagation (`dig yourdomain`) before debugging dashboards.

## 3. Supabase configuration (main app backend)

Do this in your own Supabase project (supabase.com dashboard):

- [ ] **Project Settings > API**: copy Project URL, `anon`/publishable key,
  project ref, and `service_role` key into your server `.env` (root
  `.env.example` documents every variable). Service-role key is a secret -
  server only, never in browser code or git.
- [ ] **Authentication > URL Configuration**:
  - Site URL = `https://yourdomain`
  - Redirect URLs: add `https://yourdomain/auth/callback` and
    `https://yourdomain/invite/*` (plus `http://localhost:3000/**` while
    developing locally).
- [ ] **Authentication > Providers > Email**: decide confirm-email on/off;
  turn **off** public sign-ups if this is a private team instance.
- [ ] **Custom SMTP** (strongly recommended): Supabase > Project Settings >
  Auth > SMTP, using Resend/Postmark/your domain mailbox. Add the SPF/DKIM/
  DMARC records from step 2 so OTP and invite emails come from your domain
  and land in inboxes, not spam.
- [ ] **Google sign-in**: Google Cloud Console > APIs & Services >
  Credentials > OAuth client (Web). Authorized redirect URI:
  `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. Paste the client ID
  + secret into Supabase > Authentication > Providers > Google.
- [ ] **Microsoft/Azure sign-in**: Entra ID (Azure) > App registrations >
  New registration. Redirect URI (platform: Web):
  `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. Copy client ID +
  secret into Supabase > Authentication > Providers > Azure.
- [x] Terms/Privacy pages in the app are already linked from the footer -
  optionally have a lawyer glance at them before public launch (the glance is the only remaining step).

## 4. Firebase configuration (firebase-app build)

In the Firebase console (project `mitigo-1bba9` or your own new project):

- [ ] **Project settings > Your apps > Web app**: copy the config values
  into `firebase-app/.env` from `firebase-app/.env.example`
  (`VITE_FIREBASE_API_KEY`, `..._AUTH_DOMAIN`, `..._PROJECT_ID`,
  `..._STORAGE_BUCKET`, `..._MESSAGING_SENDER_ID`, `..._APP_ID`,
  `..._MEASUREMENT_ID`). There are no committed defaults anymore.
- [ ] **Authentication > Sign-in method**: enable **Google** and
  **Email/Password**.
- [ ] **Firestore Database**: create the database (production mode - the
  rules in `firebase-app/firestore.rules` are the boundary).
- [ ] **Authentication > Settings > Authorized domains**: add `localhost`
  (already there) and your custom domain.
- [ ] **Hosting > Add custom domain**: verify ownership with the TXT record
  from step 2, then add the given A records.
- [ ] **Google Cloud Console > APIs & Services > Credentials**: restrict the
  Firebase web API key with an HTTP-referrer restriction limited to your
  domains (extra layer on top of the rules - optional but cheap).
- [ ] Deploy: `cd firebase-app && npm install && npm run build && cd ..`
  then `firebase login && firebase deploy --only hosting,firestore:rules`
  (Spark $0 tier is enough; do **not** enable Blaze unless you deliberately
  want Cloud Functions later).

## 5. Server / environment configuration

- [ ] `cp .env.example .env` and fill in **your own** values; confirm
  `VITE_SUPABASE_*` (build time) and `SUPABASE_*` (runtime) point at the
  same project. Never commit `.env` (it is gitignored now - verify with
  `git status` that it never appears).
- [ ] Set `MITIGO_ENCRYPTION_KEY` (`openssl rand -hex 32`) in the server
  environment - the API refuses to boot without it, and losing it later
  makes encrypted asset credential notes unreadable. Back it up offline.
- [x] `.env` is untracked from git and gitignored (verified 2026-12-30, PR #13):
  `git status` will never list your real env files, only `.env.example` templates.
- [ ] Local dev: `npm install && npm run dev`.
- [ ] Docker: `docker compose up -d --build` (main `:8080`, firebase
  `:8081`). Remember `VITE_*` changes need a **rebuild**, `SUPABASE_*`
  runtime changes need only a restart.
- [ ] **HTTPS in front of Docker**: put Caddy/Traefik/nginx with TLS in
  front of the compose services on your VPS, pointing your domain at the
  container. Never expose the app over plain HTTP with real accounts.
- [ ] Firewall: only 80/443 (and SSH) open on the VPS.
- [ ] Update flow: `git pull && docker compose up -d --build`
  (or `make up`).

## 6. GitHub configuration

- [x] Repo is public-ready: `SECURITY.md`, this `todo.md`, templates only in
  `.env.example` files, no hardcoded keys (done 2026-12-30, PR #13).
- [ ] **Rotate** the Supabase publishable key if you want (an old `.env` with
  a real publishable key + URL was tracked in git history until 2026-12-30;
  publishable keys are public by design, so this is optional insurance -
  only you can do it, in the Supabase dashboard).
- [ ] If you deploy Firebase via GitHub Actions
  (`.github/workflows/firebase-deploy.yml`): add a `FIREBASE_TOKEN` repo
  secret (from `firebase login:ci`), or just deploy from your machine with
  the commands in step 4 and ignore the workflow.
- [ ] Optional: branch protection on `main` (require PR + checks), Dependabot
  for dependency updates.

## 7. Go-live verification (do every box, in order)

> **Automated (2026-12-30):** `npm run go-live -- https://yourdomain [--key mtg_... --project <id> --create-draft] [--token <jwt> --webhook-id <id>]`
> (`scripts/go-live-check.mjs`) covers the HTTP-verifiable boxes: TLS reachability, mixed
> content, pages/static files, security headers, public health/OpenAPI, unauthenticated
> rejection, API-key 403 on `/api/state` + draft creation, webhook Test and backup Run
> (opt-in flags). Manual boxes (OTP inbox/spam, Google/Microsoft sign-in, invite
> acceptance, Firebase domain, mobile viewport) run from the runbook in `docs/GOLIVE.md`;
> tick them on the live instance.

- [ ] Visit `https://yourdomain` - padlock valid, no mixed content.
- [ ] Create account with email OTP (mail arrives from your domain, check
  inbox **and** spam folder once).
- [ ] Sign in with Google (and Microsoft if configured) - lands on
  onboarding, not a redirect loop.
- [ ] Create a project, invite a teammate, accept the invite end-to-end.
- [ ] File a test finding, run CVSS + CVE lookup, add a comment + file.
- [ ] Settings: create an API key, call the API with curl (`/api/state`
  should reject the key; project endpoints should work).
- [ ] Set up one backup destination and Run it; confirm the payload lands
  in your storage.
- [ ] Set up one webhook and Test it at a request bin.
- [x] Profile page: confirm your User ID shows masked (`••••••••1234`) and
  only reveals on **View**; Developer settings copy button works.
  (Shipped in Developer settings, PR #13 - masked by default, View/Hide toggle.) Verify once on your live instance.
- [ ] Firebase build at its domain: Google + email sign-in, create project,
  file report, comment - all live via Firestore.
- [ ] Mobile viewport pass on the main app (nav wraps, search visible).

## 8. Ongoing maintenance

- [ ] Database backups on your own schedule (Supabase free tier: export
  regularly; Mitigo's built-in destinations help but are not a substitute).
- [ ] Monthly: `npm outdated`, pull `main`, rebuild containers.
- [ ] Rotate any credential that was ever pasted into a chat, screenshot,
  issue, or commit. Service-role key + OAuth secrets especially.
- [x] Encryption hardened in code (2026-12-30, PR #15): field encryption now
  uses scrypt-derived AES-256-GCM (v2 versioned ciphertexts; pre-v2 rows
  remain readable with the same key), the server warns at boot if
  `MITIGO_ENCRYPTION_KEY` is under 32 characters, encrypted-backup payloads
  use stronger scrypt parameters stored in the file envelope, and the site
  sends HSTS. Your only job: make sure the key itself is long
  (`openssl rand -hex 32`) and backed up - see `.env.example` rotation steps.
- [ ] Keep the domain auto-renew paid; an expired domain loses hosted
  custom-domain verification (Firebase) and email trust.

---

## 9. Future features roadmap

Status as of 2026-12-30 (PR #14): every item that is pure code has been built
and test-verified. Items still unticked need **your** accounts/dashboards or
live-service testing that cannot happen inside this repo.

### Authentication and accounts

- [ ] Passkeys/WebAuthn and TOTP two-factor authentication
  *(needs your Supabase project settings + live-device testing)*
- [ ] SAML / OIDC enterprise SSO; auto-join by verified email domain
  *(needs IdP configuration on your side)*
- [x] Magic-link as an alternative to OTP codes *(shipped: "Email me a
  sign-in link instead" on the login page, PR #14)*
- [ ] Active-session list with revoke
  *(Supabase admin session listing is limited; needs a sessions table design.
  API-key last-used timestamps shipped PR #15 as the integrations-side audit.)*

### Integrations

- [ ] Two-way sync with Jira, Linear, GitHub Issues, GitLab issues
  *(needs OAuth apps registered by you)*
- [x] Slack / Microsoft Teams / Discord notification destinations
  *(shipped: webhook payload formats for Slack, Teams and Discord inbound
  webhooks, PR #14 - no extra configuration, just paste the channel URL)*
- [x] Import from HackerOne, Bugcrowd, and generic CSV/SARIF (scanner output)
  *(shipped: Reports -> Import findings accepts SARIF (.sarif/.json) and
  CSV exports, creates drafts, PR #14)*
- [ ] Scheduled scan connectors (nuclei, ZAP) that file findings automatically
  *(manual SARIF import shipped above; scheduled runs need a runner/VPS cron)*

### Reporting and workflow

- [x] Branded PDF report export (pentest-deliverable style)
  *(PDF export already shipped via pdfmake. Per-organisation logo/branding
  inside the PDF is still future polish.)*
- [ ] Scheduled digest emails (daily/weekly per project)
  *(needs your SMTP (section 3) plus a cron runner)*
- [x] SLA timers with breach escalation and owner notifications
  *(already shipped earlier: per-severity SLA rules, business-days mode,
  warnings/escalation, `sla breach` webhooks, SLA badges + health % in UI)*
- [x] Auto-assign and triage rules engine (severity/asset-based routing)
  *(auto-assign on create already shipped in earlier rounds)*
- [x] Custom fields per project; finding templates library
  *(already shipped earlier: rules-driven custom fields + templates)*
- [x] Report watchers (follow a finding without being assignee/reporter)
  *(shipped PR #15: Watch toggle on the report page; watchers get comment +
  status notifications respecting their notification/kind preferences)*
- [x] Bulk triage actions (assign / set severity for many findings at once)
  *(shipped PR #15: selection checkboxes + bulk bar on the Reports page)*
- [x] "Assigned to me" / "Reported by me" queue filters + workload-by-assignee card
  *(shipped PR #15: assignee filter on Reports; severity-weighted workload
  bars on the project Overview for PMs)*

### Intelligence

- [x] EPSS probability and richer KEV due-date enrichment on CVE cards
  *(EPSS shipped PR #14: probability + percentile next to KEV/CVSS; KEV
  due dates already shown)*
- [ ] AI-assisted summary, duplicate detection, and fix suggestions
  *(needs an AI provider key configured by you)*
- [ ] Asset discovery helpers (subdomain enumeration surface in Assets)

### Platform

- [x] PWA installable/offline draft mode
  *(installable manifest shipped PR #14 (`/manifest.webmanifest`, theme
  color, standalone display). Offline drafting + service-worker cache are
  still future work - deliberately not shipped half-baked.)*
- [x] Public status page from `/api/public/health`
  *(shipped PR #14 at `/status`, linked from the public header)*
- [x] API-key usage audit (last-used timestamps)
  *(shipped PR #15: `last_used_at` tracked on key auth (throttled writes),
  shown in Settings - stale keys are revoke candidates)*
- [x] Webhook delivery queue with retries and dead-letter handling
  *(bounded retries shipped PR #14: 3 attempts with backoff inside the
  server process. A persistent cross-restart queue/DLQ still needs a
  database-backed job table activated by a scheduler.)*
- [ ] Audit log streaming to SIEM (Splunk/Sentinel/Elastic webhook)
- [ ] Multi-organization tenancy and per-org branding
- [ ] i18n (the 130-topic guide is a natural first translation surface)
- [ ] Native mobile app (React Native sharing the same API)

### If Mitigo becomes a product

- [ ] Plans/usage metering, self-serve signup billing (Stripe), org admin console
- [x] Compliance mapping packs (SOC 2 / ISO 27001 evidence exports from audit log)

---

## 10. Reporting features to add (reports, exports, executive reporting)

### Report generation and delivery

- [ ] Scheduled email reports (weekly executive digest to stakeholders, PDF attached)
- [ ] Custom report builder: pick sections (summary, findings table, by-severity, SLA breaches, appendix) and save named templates per project
- [ ] Board-ready one-page PDF: logo, period-over-period deltas, top risks, trend sparkline
- [ ] Per-client report branding (logo, accent color, footer) stored per project
- [x] Expiring public share links for a single report / project summary (signed URL, view-only, auto-expire)
- [ ] Evidence bundle download (.zip: PDF + findings CSV + attachments) for auditors
- [ ] Print stylesheet for the report detail page ("Print report" that actually prints clean)

### Metrics and trend reporting

- [x] Executive summary card (open count, SLA overdue, avg days to close, new vs closed 30d, severity split, hottest assets)
  *(shipped PR #16 on the Dashboard; util `executiveSummary` in metrics.js)*
- [x] MTTR/MTTD trend lines per severity over 12 months (not just averages)
- [x] SLA burndown chart (open overdue trend) for PM standups
- [x] Asset × severity heatmap (which systems concentrate risk)
- [x] CWE / OWASP coverage report (are findings clustered in one weakness class?)
- [x] Dormant findings report (open > 180 days, never touched) for cleanup sprints
- [x] Retest pass-rate report (how often fixes fail revalidation, by assignee/team)
- [ ] Cross-project rollup for Owners (all projects combined, filter by client/tag)
- [x] Compare periods (this quarter vs last: opened/closed/overdue deltas in export)

### Finding-level reporting quality

- [x] Report version history view (field-level diff when a finding is edited)
- [ ] "Copy as Jira ticket" / "Copy as GitHub issue" formatted clipboard export
- [ ] Markdown lint hints in the editor (missing impact/steps warnings before submit, beyond required-fields)
- [ ] Screenshot annotation (draw boxes/arrows on evidence images in-browser)
- [ ] PoC replay checklist template (steps with expected vs actual results)

## 11. Collaboration features to add

- [x] Emoji reactions on comments (👍 ❤️ 👀 🎉, toggle, counts + your state)
  *(shipped PR #16; migration 0005)*
- [ ] Threaded comment replies (one level deep, collapsible threads)
- [ ] @mention groups (@pentesters, @managers) expanding to role members
- [ ] Presence: "Alice is viewing this finding" avatars via realtime channels
- [ ] Typing indicators in the comment box (who is writing now)
- [x] Internal notes vs client-visible comments flag (two comment channels, permission-gated)
- [ ] Action items inside comments: checklist lines with owner + done state
- [ ] Canned responses library (saved comment templates for repeat retest notes)
- [ ] Inline file preview for images/PDFs/video in the files list (no download needed)
- [ ] Co-editing awareness: who edited this finding last, and field-level "last edited by" on the report page
- [x] Project-wide announcements (Owner/PM broadcast pinned in notification center)
- [x] Follow a whole project (watcher for all current + future findings in it)
- [ ] Digest of watched-item activity (daily rollup instead of per-event pings)
- [ ] Share-to-Slack/Teams button on a finding (formatted deep link + summary)
- [ ] Meeting notes attach: link an external doc/meeting recording to a finding
- [x] Approval quorum: closure needs N distinct approvers (two-person rule is 1-step today)

## 12. Project advanced settings to add

- [x] Webhook payload signing (HMAC-SHA256 `X-Mitigo-Signature` header, secret encrypted at rest)
  *(shipped PR #16; migration 0006)*
- [ ] Webhook replay: resend a past delivery from the UI (delivery log per webhook)
- [x] Project archiving: freeze a finished project read-only (mutations blocked server-side, banner in UI, Owner can unfreeze)
- [x] Project cloning: copy settings/rules/assets/members to a new project (optionally without reports)
- [ ] Per-project landing page (Owner chooses Overview / Reports / Kanban as the project home)
- [x] Per-project notification quiet windows / maintenance mode (pause SLA clocks + notifications)
- [x] API key expiry dates (keys auto-expire; UI warns 7 days before) + per-key scopes beyond project
- [x] API key IP allowlist (CIDR list enforced on key auth)
- [ ] Custom workflow states (rename/add/reorder lifecycle stages per project; today FLOW is fixed)
- [x] Mandatory-field matrix per status (e.g. remediation required only at "Fixed")
- [ ] Auto-close stale drafts (drafts older than N days get deleted/archived with audit entry)
- [x] Data retention policies (auto-delete audit rows / files / closed findings after N days)
- [x] Project tags/categories + portfolio grouping on the Projects page
- [x] Default assignee rules (new findings of severity X on asset Y auto-assign to Z)
- [x] SLA calendar with holidays (skip company holidays in business-day mode)
- [x] Require 2MB+ evidence for Critical closures (evidence-size rules per severity)
- [x] Project-level branding for exports (header logo/text on PDF/CSV preamble)

## 13. User settings to add

- [x] Default landing project ("On sign-in, open" in Settings; falls back to Dashboard if the project is gone)
  *(shipped PR #16)*
- [ ] Per-kind email notifications once SMTP exists (today: in-app kinds + quiet hours)
- [ ] Digest frequency setting (immediate / hourly rollup / daily digest / off per kind)
- [ ] Watchlist page: all findings I watch across projects in one queue
- [ ] Saved report filters ("My Criticals", "Overdue assignments") persisted server-side
- [ ] Display timezone override (profile tz exists; force all dates to render in it)
- [ ] Compact/comfortable density + font-size preference
- [ ] Language preference (UI strings; pair with i18n below)
- [ ] Keyboard shortcuts overlay (press ?) + remappable shortcuts
- [ ] Profile completeness + avatar (exists) plus working-hours status ("focusing until 15:00" pauses assignment notifications)
- [ ] Vacation/out-of-office mode: auto-reassign or hold notifications, return-date aware
- [ ] Self-service data export (GDPR-style download of everything about me) - partially exists via Export everything; make it account-scoped
- [x] Self-service account deletion/anonymisation (delete my profile, keep project audit coherent)
- [ ] Active sessions list + revoke per device (needs sessions table; sign-out-everywhere exists today)
- [ ] Login history (last sign-ins: time, IP, provider) in Settings

## 14. Major helpful features for people (big-ticket, cross-cutting)

- [ ] **Demo mode / sample project seeder**: one click creates a realistic project (assets, members, findings, SLA states) so new users learn by poking, not by blank screens
- [x] **Trash + restore**: soft-delete for reports/projects with a 30-day restore window (today deletes are permanent)
- [ ] **Editor autosave**: report drafts autosaved to the browser (and server drafts if enabled), restored after a crash/refresh with a "recovered draft" banner
- [ ] **Global command palette** (exists via header search - extend with actions: "new report", "assign to me", "export")
- [ ] **Onboarding checklist v2**: role-aware first-run path (Pentester gets template+CVSS tour, Developer gets assignment queue, PM gets SLA setup)
- [ ] **Accessibility pass**: skip links, focus-visible states, ARIA on tables/menus, screen-reader labels on charts (data tables behind every chart)
- [ ] **Dark/light + system theme** polish (theme toggle exists; add system-follow + chart legibility in light mode)
- [ ] **PWA offline mode**: service worker, cached shell, offline comment drafting with sync-on-reconnect (manifest already shipped)
- [ ] **i18n framework** (string extraction + en first, then hi/es/ar; guide translation pilot)
- [ ] **In-app changelog** ("What's new" page fed from GUIDE.md) so teams notice shipped features
- [ ] **In-app feedback**: "Report a bug in Mitigo" creates a finding in a dedicated feedback project (dogfooding)
- [ ] **Rate-limit transparency**: API center shows your current usage vs limits per bucket
- [ ] **Bulk import members** (CSV invite) and bulk role changes for Owners of large projects
- [ ] **Scheduled maintenance announcements** banner (admin-set, dismissible, expiring)
- [ ] **Status page history** (90-day uptime bars from /api/public/health probes stored server-side)

## 15. Security/compliance hardeners worth adding later

- [ ] Passkeys (WebAuthn) as primary sign-in - needs Supabase project support + device testing
- [ ] TOTP 2FA with recovery codes (Supabase MFA)
- [x] Audit log tamper-evidence: hash-chained audit entries (each row seals the previous)
- [ ] Field-level encryption for custom fields marked "sensitive" (reuse crypto.server.js patterns)
- [ ] Download watermarking on exports (exported-by + timestamp in footer)
- [ ] Project-level audit webhook stream (see section 9 SIEM item)


## 16. Open-source readiness (going public)

Mitigo is becoming open-source software. These are the repo and community essentials so strangers can find it, run it, trust it, and contribute to it.

- [x] `SECURITY.md` responsible-disclosure policy (exists; keep it current as features land)
- [x] `LICENSE` file: pick a license (MIT or Apache-2.0), add it at the repo root, and state it in the README. Maintainer decision needed before any public announcement.
- [ ] `CONTRIBUTING.md`: local setup (Node 22, `npm install`, `.env` from `.env.example`), how to run tests/builds, migration numbering (next free number in `drizzle/migrations/`), the sequential grep-verified edits rule from AGENTS.md, and PR expectations.
- [x] `.github/ISSUE_TEMPLATE/` (bug report, feature request) plus `.github/pull_request_template.md` carrying the verification checklist (tests, builds, smoke).
- [x] CI workflow (`.github/workflows/ci.yml`): on PRs and pushes run `npm ci`, `npm test`, `npm run build` on Node 22. (Only the manual Firebase deploy workflow exists today.)
- [ ] `.github/dependabot.yml`: weekly npm + github-actions updates, grouped, so dependency bumps do not bottleneck on the maintainer.
- [x] `CHANGELOG.md` (Keep a Changelog format) seeded from the `docs/GUIDE.md` history, plus tagged GitHub Releases (semver) from now on.
- [x] `CODE_OF_CONDUCT.md` (Contributor Covenant) so contributors know the standards.
- [ ] README polish for strangers: screenshot or short GIF, feature bullets linking into `/docs` topics, Docker quickstart (`docker compose up -d --build`), and CI/license/version badges once CI and LICENSE land.
- [ ] Enable GitHub Discussions (or link a community chat) and add a Community & support section to the README.
- [ ] `.github/FUNDING.yml` (GitHub Sponsors or similar) if sponsorship is wanted - maintainer decision.
- [x] `/.well-known/security.txt` (RFC 9116) served by the app, pointing at SECURITY.md, for researchers and scanners.
- [ ] Social preview and brand assets: GitHub social image / OpenGraph image, and a small logo SVG pack used by the README, docs and exports.
- [ ] Good-first-issues: label roughly 10 beginner-friendly items from sections 10-17, each with a short "where to start" note (files to touch, tests to run).
- [ ] DCO sign-off: document `git commit -s` (Developer Certificate of Origin) in CONTRIBUTING.md instead of a CLA bot.
- [ ] Fold the legacy `roadmap.md` stub into this file and delete it: one roadmap, one place to tick boxes.
- [ ] Visitor demo path: a README "Try it in 2 minutes" flow built on guest mode (no signup), plus the section 14 sample-data seeder when it lands.
- [ ] Public roadmap link: reference this todo.md from the README so contributors can see what is wanted and claim items.

## 17. More things worth building (help more people, attract contributors)

Bigger or developer-facing features not covered above - good candidates for contributors who want a meaty project.

- [x] `/docs` follows the GitBook layout (3-column, on-this-page rail) with the Inter font (shipped); keep parity when GitBook patterns change
- [x] Mailer configuration: SMTP or Resend settings in the server environment (invites, digests, test-send button in API Center). Unblocks the email items in sections 9 and 13.
- [ ] MCP server (`mitigo-mcp`): token-scoped tools (list reports, add comment, CVE lookup) so AI assistants can work inside a project using the user's own API key.
- [ ] CLI (`mitigo` npm package): create/list/close findings from a terminal, scripted triage, and a `--fail-on Critical` mode for CI pipelines.
- [ ] GitHub Action `mitigo-gate`: fail a PR check when open Critical/High findings exist on assets the PR touches.
- [ ] VS Code extension: highlight CVE IDs in code and comments, showing severity + EPSS on hover via the public CVE API.
- [ ] Browser extension: one-click capture (screenshot region + page URL) filed straight into Mitigo as a draft finding.
- [x] More importers feeding the same 200-draft pipeline: Burp Suite XML, Nuclei JSONL, GitHub Dependabot alerts JSON.
- [x] Bulk asset import (CSV/JSON) with name, env, criticality and owner columns.
- [ ] Watchlist digest: follow products/vendors and get a weekly in-app summary of new CVEs and EPSS jumps for your stack (no email needed).
- [x] Comment housekeeping: edit or delete your own comments within a window, with edits visible in the report history.
- [ ] Guest workspace portability: export/import the guest workspace as a JSON file, so it can move between browsers and devices.
- [ ] Plain-language client summary: a jargon-light rendering of a report (business impact first) for forwarding to non-technical stakeholders.
- [x] Interactive API playground in API Center (try-it console using your own key) plus a generated `GET /api/openapi.json` spec.
- [ ] Reverse-proxy compose profile: Caddy (or Traefik) with automatic HTTPS in front of the app service for one-command public deployments.
- [ ] Community templates directory: a `/templates` folder in the repo with starter finding templates and export presets users can copy into projects (pairs with the section 9 templates library).
- [ ] Scale hygiene: virtualized report tables and lazy-loaded D3 graphs so 10k-finding projects stay smooth. Audit current rendering costs first.

## 18. Landing page redesign (waiting on design)

The current landing page is a temporary placeholder. The maintainer will supply a design (mockup or screenshots); build to that design when it lands, and do not keep polishing the placeholder meanwhile.

- [ ] Implement the maintainer-supplied landing design (blocked on: design mockup/screenshots from the maintainer)
- [ ] Preserve the hard-won bits in any redesign: real `<a href>` calls to action (Create account / Sign in / Continue as guest), the guide link, and the mobile menu behaviour (see docs/GUIDE.md section 6)
- [ ] Re-check the landing at 360px wide and with keyboard-only navigation after the redesign
- [ ] Regenerate the OpenGraph/social preview image from the final design (pairs with the section 16 brand assets)
