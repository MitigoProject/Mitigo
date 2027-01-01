<!-- Internal. Do not share. Moved out of the public docs when the repository switched to the proprietary licence. -->

# Mitigo engineering log

This file is the chronological engineering log paired with the in-app guide at `/docs` (165 topics). Current setup first, then feature history.

## 1. How the app is put together (current, self-hosted)

Mitigo is a TanStack Start app (SSR React) with a plain Vite build: `@tanstack/react-start`, `nitro/vite`, Tailwind and tsconfig-paths plugins configured directly in `vite.config.ts`. There are no build-preset packages and no hosted-service lock-in. The app is run locally; public hosting targets (Vercel, Render, Firebase, Docker) were removed.

- **Database and auth:** your own Supabase project (Postgres + Auth). The browser uses `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (build time); the server additionally requires `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the secret `SUPABASE_SERVICE_ROLE_KEY`. See `.env.example` and `deployment.md`.
- **Encryption key:** the API server refuses to boot without `MITIGO_ENCRYPTION_KEY` (used to encrypt asset credential notes). Generate one with `openssl rand -hex 32`, keep it only in your server environment, and back it up somewhere safe: losing it makes existing encrypted notes unreadable.
- **Sign-in methods:** email OTP plus Google and Microsoft buttons wired to Supabase Auth native OAuth (`PROVIDERS` in `src/mitigo/auth-ui.jsx`). Configure each provider in your own Supabase dashboard (Authentication > Providers); the OAuth redirect URI is `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. Full operator checklist: `todo.md`.
- **API:** all domain logic lives in `src/mitigo/api.server.js` behind the `/api/*` catch-all; every permission and workflow rule is enforced server-side.
- **Downloads:** exports (CSV/JSON/Markdown/PDF), full-workspace backups and audit logs live in the app (Exports / Settings); backup destinations send snapshots to storage you control.

To add a feature: model it in `drizzle/schema.ts` plus a migration, add server handlers in `api.server.js` gated with `need(...)`, add actions in `store.jsx`, build the screen under `src/mitigo/pages/`, route it in `src/routes/`, and cover it in `src/test/`.

## 2. Roles, project administration and settings

Roles and permissions live in one shared list, `src/mitigo/roles.js`, used by both the browser and the server.

| Built-in role   | Can                                                               |
| --------------- | ----------------------------------------------------------------- |
| Owner           | Everything, including deleting reports and transferring ownership |
| Project Manager | Everything except deleting reports                                |
| Security Lead   | Triage, approvals, rules, settings, audit - no member admin       |
| Pentester       | Report, retest, assign, export                                    |
| QA / Retester   | Verify fixes and record retest evidence                           |
| Developer       | Comment and move findings to Fixed                                |
| DevOps          | Integrations: API keys, webhooks, backup destinations             |
| Auditor         | Read-only plus full audit log and exports                         |
| Client          | Follow findings, comment, export                                  |
| Viewer          | Look only                                                         |

Permissions (16): `view`, `create_report`, `edit_report`, `assign`, `comment`, `change_status`, `retest`, `approve_closure`, `delete_report`, `manage_assets`, `manage_members`, `manage_settings`, `manage_integrations`, `edit_rules`, `export`, `view_audit`. Custom roles (Members page) can combine any of them and must include `view`; they can be renamed, re-permissioned and deleted there (renames follow members automatically).

Project administration (**Project settings**, `/project-settings/:id`, also linked from the project overview and the old `/rules` address):

- Basics: name, description, finding reference prefix.
- Ownership transfer (Owner only): the new Owner gets full control; the previous Owner becomes Project Manager. The last Owner cannot be suspended, demoted or removed until ownership moves.
- SLA days plus an optional early warning (`slaWarnDays`, assignee + managers).
- Auto-assign: asset owner, Project Manager, or manual; plus a default assignee for new findings.
- Advanced limits: attachment size/count per finding (enforced on upload), retention guidance (stamped into exports/backups), switches that disable API keys or webhooks for the project.
- Administration: engagement code, project timezone (validated), and **archive** - archived projects reject finding/asset changes but stay readable, exportable and backable-up; unarchive with one save.

Member administration: bulk invites (one email per line), invite revocation, and suspend/reactivate (suspended members keep history but lose access).

User settings (**Settings** page) now cover notification kinds (in-app, mentions, assignments, status changes, SLA; enforced server-side), quiet hours (everything except SLA alerts is held), density (compact/comfortable), date format, landing page, tracker default view, and default severity for new reports.

Developer settings: project API keys (`mtg_…`) now work - they act as their creator with that creator's permissions, but only inside their own project, and never on account endpoints (`/api/state`, `/api/me`). Webhooks fire for real (status change, closure, report created, comment, SLA breach) with per-hook event selection and a Test button. Copyable curl examples and a session summary live in the Developer card. The audit log downloads in full (CSV/JSON) from any project's Audit page or `GET /api/audit`.

## 3. Backups to your own storage, tracker graphs and export everything

### Backup destinations (Settings → Backup destinations)

Add where backups go - your VPS or anywhere else:

| Type           | Destination                                            | How it is sent                                         |
| -------------- | ------------------------------------------------------ | ------------------------------------------------------ |
| HTTPS endpoint | Any server you control (your VPS, a tiny script, n8n…) | `PUT` the backup JSON, optional `Bearer` token         |
| S3-compatible  | AWS S3, MinIO on your VPS, Cloudflare R2, Backblaze B2 | SigV4-signed `PUT` of `mitigo-backup-<timestamp>.json` |
| WebDAV         | Nextcloud, rclone serve, Apache/Nginx WebDAV on a VPS  | `PUT` with Basic auth (folder created best-effort)     |

A backup contains, for every project where your role has `export`: findings with comments, history and attachment files (base64, up to 20 MB total), assets (credential notes excluded), members, custom roles, rules, invites (no tokens), the full audit log, API-key and webhook metadata, plus your notifications. Secrets for the destination are encrypted on the server (AES-256-GCM) and never shown again; use **Test connection** before relying on a new one. An optional **payload passphrase** stores the backup as an encrypted envelope (scrypt + AES-256-GCM; keys/salt/iv/tag are in the file).

Backups run manually (**Back up now**), automatically after every `Download` if you tick “after every download”, or from cron with the session-token curl shown in Developer settings. Each run updates the destination's last-run status and writes an audit entry per project.

A minimal VPS receiver (any static host with a PUT handler works; this one is Python):

```python
# mitigo-receiver.py - pip install nothing; run behind your HTTPS reverse proxy
from http.server import BaseHTTPRequestHandler, HTTPServer
import os
class H(BaseHTTPRequestHandler):
    def do_PUT(self):
        if self.headers.get("Authorization") != "Bearer " + os.environ["MITIGO_TOKEN"]:
            return self.send_response(401).end() if False else self.send_error(401)
        n = int(self.headers.get("Content-Length", 0))
        with open("/var/backups/" + self.path.strip("/").split("/")[-1], "wb") as f:
            f.write(self.rfile.read(n))
        self.send_response(204).end()
HTTPServer(("127.0.0.1", 8765), H).serve_forever()
```

Point the HTTPS destination at `https://your-vps.example/mitigo-backup` (via your proxy) with the same token. Cloud metadata hosts (169.254.169.254 etc.) are blocked as destinations.

### Tracker graph and timelines (D3)

From any project's Reports page (or the overview):

- **Graph view** (`/graph/:id`) - findings as nodes linked to assets, people (reporter/assignee) and types; node size and colour encode severity. Drag, scroll-zoom, hover to highlight a neighbourhood, click a finding to open it. Filters for severity/status plus people/types/drafts toggles.
- **Timeline view** (`/timeline/:id`) - Lifecycle: one bar per finding segmented by status over time, with a diamond at the SLA due date (red while overdue) and a today line; or Cumulative: reported vs closed over 180 days. The Analytics page has the cumulative chart too, and each finding page shows its own lifecycle bar.
- Data builders are pure functions in `src/mitigo/tracker-data.js` (tested); drawing is in `src/mitigo/tracker-viz.jsx`.

### Export everything

The “Everything (.zip)” download now contains the report in all eight formats, all attachments, `logs/audit-log.json` + `.csv` (full audit, not just the newest 300), `backup/state.json` (the exporting user's complete loaded state - projects, members, rules, roles, invites, notifications, API-key/webhook metadata), plus `manifest.json` and a `README.txt`. The Excel/CSV/PDF/Word/HTML/Markdown formats gained Project rules, Custom roles, Invites, Notifications, API keys and Webhooks sheets/sections. **Settings → Export everything** downloads all of your exportable projects at once, and the full audit log on its own as CSV or JSON. Credential notes, invite tokens and key secrets are excluded from every format (covered by tests).

## 4. Markdown reports, CVE connectors, deep workflow and public pages

**Markdown writing.** Description, Impact, Business impact, Steps and Remediation are written in Markdown with a Write/Preview toggle and insert helpers (heading, bold, list, code block, link). Rendering happens in `src/mitigo/markdown.js` - raw HTML is escaped, links are restricted to http(s)/mailto, and code fences/tables/lists render safely (tested in `src/test/markdown.test.ts`). Proof of concept stays literal text. Comments also render Markdown.

**Detailed sections and custom fields.** The editor gained Affected versions, Business impact, a dedicated CVE & references section (multi-link references with an add-link form), and project-defined custom fields (text/textarea/number/select, optionally required) managed in **Project settings → Custom report fields**. Because the reports table has no generic JSON column, the server packs these into the description column inside a `<!--mitigo-details-->` block (`src/mitigo/details.js`) and `/api/state` hands them back parsed as `details`, so exports, backups and the tracker all see clean text. Custom field definitions and project templates live in `rules.data` (sanitized in `PATCH /rules`) and appear in the editor and in every export format.

**CVSS 3.1/4.0 calculator.** Already in the editor: picking options scores live and fills vector, score and severity. With the project setting **Derive severity from the CVSS score**, the server re-derives severity from the score at submission (`severityOf` in `cvss.js`).

**Connectors (free APIs, server-side).** `GET /api/connectors/cve/:id` returns the OSV record (summary, details, best CVSS, CWE, affected packages, references) plus a CISA KEV hit when that CVE is known-exploited (catalog cached 6 h in memory). `GET /api/connectors/latest` returns NVD CVEs modified in the last 7 days (no key; NVD rate-limits unauthenticated calls, hence the friendly retry copy). Hosts are fixed, CVE ids are validated (`/^CVE-\d{4}-\d{4,}$/i`), and the pure mappers live in `src/mitigo/connectors.js` with tests. In the editor, **Look up CVE** fills empty CWE/CVSS/description/affected-versions and appends references; in Settings, **Connectors** shows the same lookup plus the latest-CVE feed.

**Deep workflow customisation** (Project settings → Advanced workflow, all server-enforced): business-day SLAs (weekends skipped everywhere - dashboard, tracker, alerts), require-assignee-before-Fixed, prevent self-approval, drafts on/off, comment notifications on/off, stale-Fixed reminders, plus the extended required-fields list (CVE, endpoint, references, CVSS, affected versions, custom fields).

**Public pages.** `/docs` is the in-app guide (roles matrix is generated from `roles.js`), `/terms` and `/privacy` are templates to replace with your organisation's adopted text - both say so on the page. The landing page now demos the D3 graph and timeline with sample data and links to all three; the app footer carries the same links.

## 5. GitBook-style guide (/docs)

`/docs` is now a full documentation site rendered by `src/mitigo/DocsGuide.jsx` over the content data in `src/mitigo/docs-content-a.js` … `docs-content-e.js`: **145 topics across 14 sections** (Getting started, Reports & writing, CVSS & scoring, CVE intelligence, Tracker views, Workflow, Roles & permissions, Project administration, Members & invites, Personal settings, Exports & backups, API/webhooks/developers, Troubleshooting & errors, Security & privacy).

- **Layout** - collapsible left sidebar with every topic, centre article rendered through the safe Markdown renderer (`markdown.js`, heading ids injected for anchor links), right-hand "On this page" rail with scroll-spy, and previous/next cards across the flattened topic order. On narrow screens the sidebar becomes a toggleable panel and the rail hides.
- **Typography** - docs pages use Inter Variable (`@fontsource-variable/inter`, imported by `DocsGuide.jsx`) scoped to `.guide` in `styles.css` - deliberately a different font from the app's Nohemi - with a sticky blurred top bar, a centred 760px article column, ruled section headings with hover anchor marks, styled code blocks/tables/blockquotes, and a purple-accented active topic and on-this-page rail (GitBook look).
- **Search** - sidebar search (⌘K / Ctrl+K to focus) matches topic titles, section names and body text, ranked title-first, with a context snippet per result.
- **Deep links** - the active topic lives in the URL hash (`/docs#permission-matrix`); the back button and `hashchange` keep the guide in sync. SSR renders the welcome topic and the mount effect applies the hash, avoiding hydration mismatches.
- **External references** - the sidebar footer links NVD, OSV, the CISA KEV catalog, FIRST CVSS, OWASP and CVE.org, and the Security section's _External resources & references_ topic lists them all in context. Connector topics explain rate limits and fallbacks.
- **Troubleshooting** - a dedicated section decodes the errors users actually meet ("Sign in required", "Access denied", required fields, file-size limits, archived projects, invite failures, CVE/NVD/webhook failures, live-update lag), and the right rail's "Stuck?" box links straight to them.
- **Generated content** - the permission-matrix topic is built from `roles.js` at import time (`matrixMd()` in `docs-content-c.js`), so it can never drift from what the server enforces.
- **Guardrails** - `src/test/docs-content.test.ts` pins the 14 sections, ≥100 topics, unique URL-safe slugs, substantive bodies, the troubleshooting/external-resources/matrix topics, and that every body renders to safe HTML.

To add a topic: append `{ slug, title, body }` (Markdown, template literal - escape backticks) to the right section in the relevant `docs-content-*.js` file. It appears in the sidebar, search, welcome-topic index and prev/next chain automatically.

## 6. Dashboard attention queue & clickable public links

**Public navigation is real links now.** The landing hero ("Read the guide", "Create an account", "Sign in", "Open dashboard"), the landing cards, the guide's top bar and the Terms/Privacy "Guide" buttons render as `<a class="btnlink" href="/docs">` anchors (styled `.btnlink` in `styles.css`) instead of JS-driven `<button>`s - so they work before hydration, support right-click/open-in-new-tab, and can never silently do nothing.

**Needs attention (dashboard, top).** `attentionQueues()` in `metrics.js` builds seven queues from the findings you can see - Overdue SLA, Due soon (inside each project's `slaWarnDays` window), Assigned to me, Unassigned, Awaiting revalidation, Awaiting closure approval, and Fixed-going-stale (past `staleFixedWarnDays`) - worst first, each row linking to its finding. The card headline counts _distinct_ findings, and shows "All clear" when every queue is empty. The old "My assigned items and overdue SLA" table was removed as redundant with this.

**Project filter & export.** The dashboard header gained a project selector (All projects / one project) that scopes KPIs, trends, charts, the attention queue, recent findings and team activity, plus **Export CSV** for the scoped set. KPI cards (Reported / Open / Overdue / Closed) are now real buttons that open the tracker.

**Getting started.** New accounts see a dismissible three-step checklist (create a project → invite the team → file a finding, with a guide link); dismissal persists in `localStorage`. Empty donut/ageing cards now say so instead of drawing hollow charts, and Recent/Notifications/Audit cards gained "open tracker / view all / audit log" footer links so nothing dead-ends.

## 7. Mobile cleanup, typography, community links and richer landing charts

**No em or en dashes.** A repo-wide sweep replaced every em dash (552 including en dashes) in `src/`, `docs/` and `README.md`: page titles use `| Mitigo`, prose and labels use a spaced hyphen, numeric ranges use a plain hyphen, and empty-value placeholders use `-`. The connector affected-versions join string and its split in the backup UI moved together (`' - '`), so parsing still round-trips. `docs-content.test.ts` now asserts guide copy stays dash-clean.

**Phones and small devices.** Under 640px the app header wraps to a horizontally scrollable nav row (search input hidden, it lives on the Reports page), cards tighten, the KPI grid goes two-up with smaller numerals, tables shrink, toasts span the screen, and the hero title drops to 31px. Under 820px form fields render at 16px so iOS Safari no longer zooms in on focus. The content grid uses `minmax(min(290px, 100%), 1fr)` so nothing overflows a 320px viewport.

**Typography.** Headings carry more weight: global `h2` is 17px/600, card titles 16.5px/600, dashboard section titles 20px in text color. Landing copy uses `<strong>` for the load-bearing phrases and `<em>` for the softer emphasis, with `.land-feat` cards at 17px titles and roomier body text.

**Community.** The landing page gained an **About Mitigo** section and three community cards: **Contribute** (Fork on GitHub, View repository), **Report an issue** (new issue form, browse issues, with a reminder not to paste secrets into public issues), and the guide/troubleshooting. The docs sidebar footer carries the same fork and issue links.

**More landing charts.** The demo row now shows five live visuals from the sample findings: D3 graph, D3 lifecycle timeline, D3 cumulative reported-vs-closed, plus severity donut, SLA-health donut and findings-by-status bars (pure components from `charts.jsx`, computed from `DEMO_REPORTS`).

## 8. Public header and visible mobile navigation

Signed-out visitors now always get a header on the public pages (landing, guide, terms, privacy): Mitigo logo, Guide/Terms/Privacy links, and **Sign in** plus **Create account** buttons. Before this, the signed-out header rendered nothing at all, so Terms and Privacy had no sign-in path anywhere on the page and the landing page only had its hero buttons. The guide top bar is also state-aware now (signed-out: Sign in + Create account; signed-in: Open the app).

On phones the in-app header no longer hides anything: the nav wraps onto its own fully-visible row instead of scrolling sideways off-screen, and the header search box stays visible at 104px (it was previously `display: none` under 640px). The guide's "On this page" contents, previously hidden with the right rail under 1180px, now appear as an expandable block at the top of the article on narrow screens.

## 9. Project access & confidentiality, security hardening, obfuscation

**Project access settings** (rules.data.access, no migration): visibility (private / signed_in / public), guestAccess (guests and anonymous visitors may view public projects), confidentiality (public / internal / confidential with server-enforced ceilings: confidential forces private, internal caps at signed_in). Shared pure logic in src/mitigo/access.js used by api.server.js, guest.js and the UI. New optional-auth endpoints GET /api/public/projects and /api/public/projects/:id return sanitized summaries (no PoC/steps/impact/comments/files/creds/emails, 404 oracle-free for private projects). Settings UI card in Project settings (manage_settings gated server-side), badges on project cards, new /public page + route, guide topic "Project access & confidentiality" (131 topics).

**Security fixes from the audit** (see pentest notes below): owner-escalation closed (only an Owner can grant Owner via member patch or invite, and only an Owner can modify an Owner member); asset credential notes in /api/state now decrypt only for manage_assets members; webhook URLs in state only for manage_members/manage_integrations projects; SSRF guard (src/mitigo/netguard.js + DNS resolution check in api.server.js) on webhook and backup-destination URLs at save, test and delivery time, blocking private/loopback/link-local/reserved ranges, metadata endpoints, intranet names and credential-embedded URLs; per-isolate rate limits (invite accept, webhook/connection test+run, connectors, public endpoints); prefs size cap; nosniff/referrer headers on API JSON and at the server entry.

**Obfuscation**: scripts/obfuscate.mjs (javascript-obfuscator) runs after the production build (package.json build script) over client assets in .output/public/assets: string arrays (base64+rc4, rotated/shuffled, call-transformed), identifier mangling to hex names, split strings, number expressions, object-key transforms, unicode escapes, dead code and control-flow flattening on smaller chunks. Sourcemaps are stripped from the client output.

**Branding**: all third-party preset/servicing remnants removed (build-preset packages replaced with plain TanStack/Nitro/Vite plugins, preview auth storage replaced with plain localStorage, error-reporting hooks deleted, user-facing copy neutral). The generated Supabase client keeps only env-driven configuration.

**Pentest pass (this round).** Unauthenticated probes against both the dev server and the built worker bundle: /api/state, /api/me, /api/files/:id, invite accept and the CVE connectors with no token, a forged bearer token and a forged mtg_ key all rejected (401) before any data access, with no-store/nosniff/referrer headers present. Rate limiting verified live (320 hits to /api/public/projects tripped 429 after the 300/min bucket). Path traversal on the public detail route is neutralized by parameterized queries and resolves to the same 404 as a private project. Authenticated two-account attacks (IDOR, SSRF delivery) could not run in the sandbox because SUPABASE_SERVICE_ROLE_KEY is not present locally (production injects it via secrets); those paths are covered by unit tests for the access matrix, SSRF ranges and Owner-escalation guards, plus the guest-engine integration tests that mirror the same rules. Worth a manual two-account check in production: user B must not read, edit or list user A's private project, files or audit.

## 10. Status page, EPSS, webhook formats, imports, magic link, PWA manifest

**Public status page (`/status`)**: unauthenticated page rendering `/api/public/health` (per-service ok/down, latency, uptime bars from in-process probes), auto-refreshing every 60s, linked from the public header (nav + kebab). No new endpoints.

**Magic-link sign-in**: the login page gained "Email me a sign-in link instead" next to the OTP code flow. Same Supabase `signInWithOtp` call with `emailRedirectTo=/auth/callback`; the link step shows resend (60s cooldown) and "Use a code instead" fallbacks. Requires the redirect URL to be allowed in Supabase Authentication > URL Configuration (see todo.md).

**EPSS enrichment**: `cveLookup` now also fetches FIRST EPSS (`api.first.org/data/v1/epss`) best-effort and returns `{score, percentile, date}`; `parseEpss` lives in connectors.js with unit tests. The CVE card shows predicted exploitation probability under the KEV line. Sandbox note: live EPSS/OSV calls are unreachable from CI sandboxes, so this is verified by parser unit tests + build/smoke, first live check on the operator deployment.

**Webhook formats + retries**: new pure module `src/mitigo/webhook-format.js` (`buildWebhookPayload`) renders generic JSON (legacy shape unchanged), Slack (text + blocks), Teams (MessageCard) and Discord (embeds) payloads. Migration `drizzle/migrations/0002_webhook_format.sql` adds `webhooks.format` (default generic); POST /api/webhooks validates and stores it, state mappings expose it, the Settings UI offers a format selector, and delivery retries failed POSTs up to 3 attempts with backoff (4xx except 408/429 stops early). Existing databases must apply migration 0002 before choosing a non-generic format.

**Findings import**: `src/mitigo/importers.js` parses SARIF (runs/results/rules, level or security-severity mapped to severities, artifact URI + line as asset, CVE extracted from text) and CSV (HackerOne/Bugcrowd-ish headers, quoted fields handled). Reports page "Import findings" creates drafts (capped at 200) via the report API so required-field gates, rules and audit all apply; realtime doorbell refreshes open views.

**Already-shipped roadmap items confirmed this round**: SLA timers/escalation with `sla breach` webhooks and UI badges/health %; custom fields + templates; auto-assign; PDF export via pdfmake. `todo.md` section 9 now carries honest tick status per item.

**PWA manifest**: `public/manifest.webmanifest` (standalone, Mitigo name, purple theme matching favicon) linked from the root head with theme-color. No service worker yet - offline mode remains future work.

## 11. Encryption v2, report watchers, API-key last-used, bulk triage, workload

**Encryption hardening (`src/mitigo/crypto.server.js`, server-only)**: field encryption (asset credential notes, backup-destination secrets/passphrases) now uses AES-256-GCM with a per-message 16-byte salt and a scrypt-derived key (N=32768, r=8, p=1, 32-byte output), stored as versioned `v2.salt.iv.tag.ciphertext`. The previous scheme (SHA-256 of the env string, `iv.tag.ciphertext`) still decrypts via the legacy path, so upgrading derivation never strands existing rows; new writes are always v2. At boot the server logs a loud warning when `MITIGO_ENCRYPTION_KEY` is under 32 characters (and a note under 48), pushing operators to `openssl rand -hex 32`. Rotating the key itself still requires re-saving secrets (documented in `.env.example`). Encrypted backup payloads bumped to the same scrypt parameters, now stored in the file envelope (`kdfParams`) for future/external decryption. The server entry also sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Crypto round-trip, legacy-compat, tamper and strength behavior are unit-tested in `src/test/crypto.test.ts`.

**Report watchers (all roles)**: migration `0003_report_watchers.sql` adds `report_watchers(report_id, user_id)`. `POST /api/reports/:ref/watch` toggles with view permission; `/api/state` returns `watchedIds` for the current user; the report header has a Watch/Watching toggle. Comment and status-change handlers notify watchers (excluding the actor, assignee and reporter who already get their own notifications), respecting per-user notification kind preferences and quiet hours through the shared `notifyMany` pipeline.

**API-key last-used audit (Owner/PM/Security Lead/DevOps)**: migration `0004_api_key_last_used.sql` adds `api_keys.last_used_at`, stamped on successful key authentication (writes throttled to once per 5 minutes per key), exposed in state and shown as a "Last used" column in Settings so stale keys can be revoked.

**Bulk triage (PM/Security Lead/QA)**: the Reports table gained row checkboxes and a bulk bar (assign-to + set-severity applied through the existing per-report assign/severity endpoints, capped by the same permission gates, with an ok/failed summary). Status transitions stay single-report because lifecycle gates (evidence, retest, commit) are per-finding by design.

**Queue filters + workload (Developer/QA/PM)**: Reports gained an Assignee filter with Assigned-to-me / Reported-by-me shortcuts and per-member options. The project Overview gained a severity-weighted workload-by-assignee card (`workloadByAssignee` in tracker-data.js, unit-tested), excluding closed/draft findings.

## 12. Webhook signing, comment reactions, executive summary, home project

**Webhook HMAC signing (advanced integrations)**: webhooks may carry an optional signing secret, stored encrypted (`signing_secret_enc`, migration 0006) and never returned in state (only `hasSigningSecret`). Deliveries (including the Test button) add `X-Mitigo-Signature: sha256=<hmac>` computed over the exact JSON body with the shared `hmacSha256Hex` helper in crypto.server.js (test-vector pinned). Receivers verify with their framework's standard HMAC check.

**Comment reactions (collaboration)**: migration 0005 adds `comments.reactions` (jsonb `[{userId, emoji}]`). Pure logic in `src/mitigo/reactions.js` (allowlist of four emojis, toggle semantics, summary with counts/byMe), endpoint `POST /api/reports/:ref/comments/:cid/react` gated by the comment permission, chips rendered under each comment with a quick-add button. Unit-tested.

**Executive summary (reporting)**: `executiveSummary(reports, rulesFor)` in metrics.js returns open count, per-severity open split, mean time to close (DONE-set reports with closedAt), new/closed in the last 30 days, SLA overdue count (via the same `slaDaysLeft` the UI badge uses) and top-5 assets by open count. The Dashboard's Risk breakdown section renders it as a board-readable card respecting the dashboard project filter. Unit-tested.

**Default home project (user settings)**: `prefs.homeProjectId` honored after sign-in via `homeDestination(prefs, projectIds, next)` in auth-ui.jsx (exported + tested): explicit safe `next` wins, then the chosen project overview if it still exists for the user, else the dashboard. Set it in Settings > "On sign-in, open".

**todo.md** gained sections 10-15: reporting features, collaboration, project advanced settings, user settings, major people-helpful features, and security hardeners, with shipped items from this round ticked.

## 13. Guest mode restored, GitBook docs theme and feature guides

**Guest login is back** (reversing the guest half of the PR #12 removal; the Explore/Public projects page stays removed). The engine (`src/mitigo/guest.js`) and its tests were restored from git history and re-wired exactly where they were removed: `api.js` branches to `guestRequest`/`guestFileBlob` when a guest session exists, `store.jsx` boots into the guest workspace when there is no Supabase session (and clears the guest session when a real account signs in), `auth-ui.jsx` shows the Continue-as-guest / resume-by-guest-ID block again, the landing page has a Continue as guest button, Profile shows the Guest workspace card (ID masked behind View, copy, sign out, erase), and project access regained the guestAccess checkbox and wording (`access.js`). Drift fixes while re-wiring: the guest engine now also handles report **watch** (local `watchers`, `watchedIds` in state), comment **reactions** (allowlist toggle via `reactions.js`), **EPSS** in the guest CVE lookup, and webhook create stores **format + signing secret** (state exposes only `hasSigningSecret`, never the secret). Guest tests: 8 restored + 3 new (watch toggle, reaction toggle, webhook signing secrecy). The reaction quick-add in Work.jsx now offers all four emojis (+ thumbs-up/heart/eyes/party), not just thumbs-up.

**Docs look like GitBook now**: `/docs` keeps its 3-column structure (collapsible sections/topics sidebar, article, On-this-page rail with scroll-spy) but is restyled in `styles.css` under a `.guide` scope: Inter Variable font (see section 5), sticky blurred top bar, centred 760px reading column, larger headings with rules and hover `#` anchors, GitBook-flavoured code/table/blockquote styling, purple active states, and responsive collapse (rail hides first, then the sidebar becomes a toggle). App pages keep Nohemi everywhere else.

**15 new/restored guide topics (130 -> 145)**, each with step-by-step subtopics for the right-hand rail: guest-mode (restored), magic-link-sign-in, install-app (PWA manifest), import-findings (SARIF/CSV, 200 cap, column mapping), epss-scores, bulk-triage, queue-filters (Assigned to me / Reported by me), workload-by-assignee (severity weights), watching-reports, comment-reactions, home-project, webhook-formats (Slack/Teams/Discord shapes + retry rules), webhook-signing (HMAC verify recipe), status-page (/status + /api/public/health), encryption-at-rest (v2 scrypt AES-256-GCM operator steps). The project-access topic also regained a Guest access subsection.

## 14. Open-source roadmap sections, GitBook parity pass

**todo.md** gained sections 16-18 for the open-source push. **Section 16 (open-source readiness)**: LICENSE choice, CONTRIBUTING.md, issue/PR templates, a CI workflow running tests+builds (only the manual Firebase deploy existed), Dependabot, CHANGELOG + tagged releases, code of conduct, README badges/screenshots, Discussions, FUNDING.yml, `/.well-known/security.txt`, brand/social assets, good-first-issues labelling, DCO sign-off, folding the legacy `roadmap.md` stub into todo.md, and a guest-mode visitor demo path. **Section 17 (more to build)**: mailer (SMTP/Resend) config, MCP server for AI assistants, a `mitigo` CLI, a GitHub Action gate, VS Code and browser extensions, Burp/Nuclei/Dependabot importers, bulk asset import, CVE watchlist digest, comment edit/delete, guest-workspace export/import, plain-language client summaries, an API playground + OpenAPI spec, a Caddy/Traefik compose profile, a community templates directory, and scale hygiene (virtualized tables). **Section 18**: the landing page is explicitly a placeholder pending the maintainer's own design - preserve the real-link CTAs and mobile menu behaviour when it lands.

**Docs GitBook parity**: the search box moved into the sticky header (centred, Cmd+K) on wide screens and stays in the sidebar on narrow ones; sidebar section heads are now small-caps group labels without count pills (GitBook style); topic counts left the header on wide screens; each article ends with a "guide source lives in the repo" edit row. Inter Variable font and the 145-topic guide from section 13 are unchanged.

## 15. Feature backlog round: trash, approvals, mail, compliance, OSS pack

**Reactions** grew from four to seven emojis (thumbs-up, heart, eyes, party, check, cross, double exclamation) in the shared `reactions.js` allowlist; work remains server, guest and UI driven by the same list.

**Backlog implementation (todo sections 9-17, code side)** landed in one server/ client/ guest pass. Reports: trash + restore with version snapshots, approval quorum (configurable per project, rejection resets), custom side-exit statuses, mandatory-field matrix per status, comment kinds (internal notes), threaded replies with @mention notifications, comment edit/delete, action items, duplicate suggestions, project watchers, project cloning/archiving, organisations, and printable share links at `/share/:token` (hashed tokens, sanitised summary). API keys gained expiry, scopes (full/read/comment) and IP allowlists, enforced in the auth layer. The audit log became hash-chained with an `audit` webhook event for SIEMs, webhook deliveries are logged per attempt, and failed deliveries follow redirects only after each hop passes the SSRF guard (pentest fix). SLA engine: holiday-aware business days, stale-draft reminders, retention auto-deletion (closed findings and audit rows), maintenance windows that pause edits for non-managers. Mail: SMTP/Resend mailer (`mailer.server.js`, env-gated) driving per-user email notifications and user/project digests. Compliance evidence packs (SOC 2 / ISO 27001 / PCI) generate from live data. Importers: Burp XML, Nuclei JSONL, Dependabot alerts, bulk asset CSV. Analytics: MTTR trends, SLA burndown, asset heatmap, CWE coverage, dormant findings, retest pass rates, period comparison. Login history, server-side account export and deletion requests round out account settings. OpenAPI 3.1 spec at `/api/openapi.json` with a playground in the API Center; health probes now persist to the database behind the status page.

**Migrations 0007-0009** (indexes, feature tables, feature columns) are additive and idempotent; the app degrades gracefully until the operator applies them. Guest mode grew matching handlers for every new route so the demo workspace keeps parity.

**Open-source readiness (todo section 16)**: MIT LICENSE, CONTRIBUTING.md, CODE_OF_CONDUCT.md, CHANGELOG.md, issue/PR templates, Dependabot, a CI workflow (tests + production build), `/.well-known/security.txt`, README badges, and SMTP/passkey variables documented in `.env.example`. The landing-page redesign (section 18) remains parked pending the maintainer's design.

**Docs**: six new topics (api-keys-scoped, openapi-playground, share-links, trash-and-restore, audit-hash-chain, compliance-evidence-packs) take the guide from 145 to **151 topics**. New unit tests cover the digest builders, compliance packs, the four new importers, holiday-aware business days, the analytics helpers and the OpenAPI spec shape.

## 16. Two accounts, working invite links and a join policy

**The invite bug**: invite acceptance checked `invites.email` against the signed-in account's email from state. On a new account there was no matching email lookup, and a guest workspace has no email at all, so a second account in the same browser saw no invite and the accept call failed with "This invite is invalid or already used". Acceptance is now **token-bound**: the token in the URL is the credential, the stored email is a label plus a mail recipient. Server-side, an email invite still requires the signed-in email to match; an email-less join link requires the project's join policy to allow links.

**A project manager picks how people join.** `access.joinPolicy` (stored in the project rules, so no schema change) has three values: `invite` (default - managers send an email invite, nobody can add themselves), `link` (anyone signed in who opens a join link joins straight away) and `request` (people ask, a manager approves or rejects). The setting sits in **Project settings → Access & confidentiality → How people join**, is normalised in `access.js`, is compared in `sameAccess` so it round-trips through the rules PATCH, and is mirrored in guest mode.

**Endpoints added**: `GET /api/public/invite/:token` (describe a link without a session and without leaking the token), `POST /api/projects/:pid/invite` with `openLink:true` (create a join link, only when the policy is `link`), `POST /api/invites/accept` (token-bound; enforces the policy for email-less links), `POST /api/projects/:pid/join` (dispatch on policy: 403 invite-only, instant membership on `link`, a `status='requested'` member row on `request`), `GET /api/projects/:pid/join` (signed-in policy/status lookup for the join page), `POST /api/invites/:id/approve` and `/reject` (manager-only, act on pending join requests, notify and audit). `GET /api/state` now returns `joinRequests` for managers, and `GET /api/public/projects` returns `joinPolicy` + `canAskToJoin` for signed-in visitors. Pending invites in state carry a `kind` (`invite` / `link`).

**Guest mode holds several accounts in one browser.** Guest storage moved from one blob per guest ID to a single `mitigo-guest-data` blob with a `users` map and a session pointer, so two guest accounts are two real members of the same project and can invite each other - the same flow a second person on a real account would run. The sign-in page lists the guest accounts in this browser with a Switch button, and the invite page offers to switch guest account before accepting. Older single-account blobs still load (`userOf` reads both shapes).

**UI**: the Members page gained a **Join requests** card (approve/reject with names and emails) and a **How people join** card (create/copy/revoke join links, or explain the current policy). New pages `/join` (public project list with Join now / Request to join) and `/join/:id` (single project). Invite links now render a real public description, work without an account, and tell you when the link is expired or used.

**Tests**: `src/test/invite-join.test.ts` drives the real server handlers with two seeded accounts over an in-memory Supabase stub (`src/test/supabase-stub.test-helper.ts`): email invite acceptance, token mismatch refusal, replay refusal, public link description, invite-only blocking self-join, join links joining instantly and going dead when the policy flips back, request queueing, approvals, rejections and non-manager refusal. `scripts/qa-guest.mjs` grew from 30 to 50 checks covering the same flows across three guest accounts in one browser. Docs gained a `join-policy` topic (163 -> 164).

## 17. Two-account collaboration QA, and the ownership dead end it found

**A harness that drives two guest accounts through every workflow** (`scripts/qa-collab.mjs`, 57 checks, `npm run qa:collab`, also part of `npm run qa`). Two guest accounts share the browser workspace; Alice creates a project, invites Bob, promotes him, and then the pair run the whole collaboration surface from opposite sides:

- membership: invite, accept, role change, suspend, reactivate, remove, ownership transfer
- findings: create, edit, comment, threaded reply, reaction, assign, severity, watch/unwatch
- lifecycle: fix with a commit, failed retest back to Reopened, passed retest, closure request, approval quorum, rejection, revalidation request and result, side statuses
- attachments: upload, download, delete, and the guarantee that file bodies never reach the UI state
- trash and restore, share links, notification isolation, the audit trail from two hands, project clone, compliance pack

**The bug it found: Owner-only actions were unreachable.** The member who creates a project gets the `Project Manager` seat, but transfer-ownership and delete-report are gated on the `Owner` role, and no member ever held it. Nobody could hand ownership to a colleague and nobody could delete a finding. The fix makes the project creator the **owner of record** (`projects.owner_id`): the two Owner-only powers and the last-owner protections follow the creator until they transfer ownership, and the server, guest engine, client `can()` check and Project settings UI all agree. A red team can now invite the project's owner in as a Pentester and their Owner powers still work.

**Three smaller collaboration bugs fixed on the way**:

- a threaded reply notified nobody; it now reaches the replied-to author first, then the assignee and reporter, on both server and guest
- a guest closure request was not written to the audit log (`setStatus` already audited it on the server)
- a guest trash action snapshotted the whole report including its version history, so every trash doubled the blob and eventually filled browser storage; snapshots now exclude the history and are capped

**Tests**: `src/test/collab.test.ts` pins eight two-account invariants in CI (invite and report, comment and reply notifications, fix notification, creator Owner powers, share link, suspend and reactivate, cross-account attachment, last-owner protection); `src/test/invite-join.test.ts` gained five server-side ownership and collaboration tests over the in-memory Supabase stub. Suite total: 30 files / 180 tests, guest QA 50/50, collab QA 57/57.

## 18. Why the live site looked stale and the links looked invalid

**The deploy was confirmed current.** On 2026-12-31 the production deployment serving the app was READY and built from `main` @ `4b7034d` (PR #53), with `/api/openapi.json` served by that code. The project deploys on push to `main`. Deployment ids, hosts and project names live in `docs/private/INFRASTRUCTURE.md`, not in this public guide.

**The real break was the server environment.** The Vercel project had `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, the `VITE_*` build vars and an empty `MITIGO_ENCRYPTION_KEY`, but no `SUPABASE_SERVICE_ROLE_KEY`. `supabaseAdmin` throws without it, so the API half of the app could not reach Postgres: `/api/public/health` showed `database.ok:false`, `/api/public/projects` and `/api/public/stats` returned empty zeroes, and, the symptom people reported, `GET /api/public/invite/:token` returned `404` for every genuine token, because a database error was swallowed into the same "not found" branch. A working invite link therefore read as **invalid**. Adding `SUPABASE_SERVICE_ROLE_KEY` (and a real `MITIGO_ENCRYPTION_KEY`) in Vercel and redeploying fixes it. Render was asleep because GitHub Actions only ran its keep-awake workflow sporadically (two runs in seven hours).

**Diagnosis, not guesswork:**

- `/api/public/health` and `/api/public/invite/...` now separate a database outage (`503`, "invite service is temporarily unavailable") from a genuinely bad token (`404`), and `/api/public/health` (plus the private `/api/health`) reports `misconfigured: true` with `missing: [...]` naming any absent server variables, which the `/status` page renders. No secret values are ever exposed.
- `/api/public/share/:token` got the same treatment so a dead database no longer looks like "share link not found".

**Invite links in guest mode, and a dead Copy button.** Guest workspaces live in this browser's `localStorage`, so a link created in one browser cannot resolve in another; the same message ("invalid, already used or revoked") was used for a token that simply was not in this browser's workspace. The invite page now says that plainly ("not in this browser's guest workspace - it may have been created on a real account, in another browser, or already used or revoked") and a browser with no guest workspace says so too. On the Members page, "Copy link for last invite" looked up the invite by the email box, which the Create button clears right after use, so it copied `/invite/invalid`; it now resolves the token from the project's pending invites, falls back to the single pending invite when unambiguous, and shows the invite card, and refuses with a message rather than copying a bogus link when there is nothing to copy.

**Workflows (the "every-minute" request).** GitHub Actions does not honour `cron: "* * * * *"`: it downgrades it to roughly once every five minutes. So both workflows run on `*/5` and spend five minutes inside the job doing the real work once a minute, leaving roughly a one-minute gap between runs:

- `.github/workflows/keep-uat-awake.yml` pings the Render UAT health endpoint every minute (cold-start retries), keeping the free instance hot and the gap between runs to about a minute.
- `.github/workflows/refresh-live.yml` + `.github/scripts/refresh-live.sh` checks every minute whether the Vercel production deployment is on the current `main` commit and redeploys from `main` when it is behind (or the deployment reports missing server env), and dispatches `keep-uat-awake` when Render is asleep. It needs `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` secrets and degrades to reporting without them.

**Caveat on "every minute".** GitHub's scheduler is throttled: the keep-awake workflow, on the old 10-minute cron, had run only twice in the seven hours before this change (00:33 and 19:25 UTC), which is why the free Render instance was asleep. Cron strings are a best-effort signal, so the every-minute guarantee really comes from an external uptime monitor hitting `/api/public/health` on both hosts; the workflows remain the in-repo fallback and the redeploy path.

**Tests:** `src/test/invite-join.test.ts` gained a case pinning that a database failure returns `503`, not an "invalid link" `404`; `src/test/go-live-config.test.ts` pins the two workflows (cron, minute loop, redeploy-once-per-run) so they cannot silently regress. `scripts/qa-guest.mjs` covers the clearer out-of-browser invite message (51 checks). Suite: 30 files / 181 tests, guest QA 51/51, collab QA 57/57.

## 19. CPU cost: one hot path, and the client work it hid

**The single expensive thing in the app was scrypt.** Every asset credential note is encrypted with AES-256-GCM under a key derived by `scrypt` at `N=32768`, about **99 ms of one CPU core per derivation**. The derivation is deterministic for a given `(passphrase, salt)`, but nothing remembered it: `GET /api/state` decrypted every credential on every refresh, synchronously. Measured against the stub database (so essentially pure CPU) with encrypted credentials on the assets: 1 asset ~105 ms, 10 ~990 ms, 30 ~2.9 s, 60 ~5.7 s, **per state refresh**, on the event loop. The client refreshes state on a 60 s timer, on every visibility change and after every action, so a 60-asset workspace pinned a core and stalled every other request.

**The fix is a derived-key cache, not a weaker KDF.** `crypto.server.js` keeps an LRU of derived keys keyed on `(passphrase, salt)` - no digest of the secret is written anywhere and nothing leaves the process, and a distinct salt still means a distinct key - bounded by count (4096) _and_ by a 10-minute TTL - a workspace with more encrypted assets than the count limit pays the derivation once per window instead of once per request. `decryptTextAsync` awaits `crypto.scrypt` on the libuv thread pool, so the state path no longer blocks the loop while the cache is cold; `/api/state` decrypts asset credentials with it. The ciphertext format, the `v2.` prefix, the legacy SHA-256 fallback and the fail-closed tamper behaviour are unchanged. `encryptBackupPayload` (the other inline `scryptSync`) is async for the same reason.

**The rest of the state path.** History, comments and files were filtered per report (`hist.filter(h => h.report_id === r.id)` inside a `reports.map`), which is quadratic on a busy project and runs on every refresh; they are now grouped once into maps. The account-wide lookups (notifications, watchers, organizations, announcements) were a separate sequential round of queries after the project-scoped batch, and `profiles.in('id', userIds)` was issued with an empty list for a brand-new account: the account-wide batch now starts alongside the project-scoped one, and queries whose filter list is empty are skipped rather than sent. The Supabase stub also learned that an empty `.in([])` returns zero rows (real PostgREST behaviour) and that `range(from, to)` is a window, not "first N" - the latter had been masking an unbounded `all()` paging loop.

**Client side.** `Dashboard` re-derived every metric (`dashboardMetrics`, `trend`, `heatBuckets`, executive summary, attention queues) and re-scanned the whole report list once per asset per severity on each render; the derived values are memoised and the asset/project breakdowns are bucketed in one pass. `Work`'s finding list filters and sorts hundreds of reports on every render (including every keystroke in the form above it) and is now memoised on the data plus filter state. The status page's 60 s poll and the API centre's 30 s poll now skip a hidden tab and refresh as soon as it becomes visible again (the store's own 60 s refresh already had that guard).

**Tests:** `src/test/crypto.test.ts` gained four cases (async decrypt equals sync for v2 and legacy blobs, fail-closed on tampering/wrong passphrase/malformed input, derived-key reuse in bounded time, distinct salts never share a key); `src/test/state-performance.test.ts` covers `/api/state` returning decrypted credentials to a manager, withholding them from a role without `manage_assets`, and a 25-asset workspace refreshing in bounded time. Suite: 31 files / 190 tests, guest QA 51/51, collab QA 57/57, build clean.

## 20. Security pass: sessions, links, leaks, headers, floods and detection

Everything in this section came out of a full read of the `/api/*` router, guest mode's re-implementation of it, and the static-host configs - not from tools that "felt" secure. Each finding has a test that fails on the old code.

**Join and invite links only work for the person they are for.**

- A suspended seat could re-admit itself: `POST /api/projects/:pid/join` flipped a `suspended` member row back to `active` and kept the role, so a suspended Owner could restore themselves whenever the project allowed link joins. A rejected join request could also be re-queued by calling join again. Suspended and rejected rows now fail, and only a manager (or a fresh invite) can reactivate.
- Accepting an invite when a member row already existed skipped the update and left the invitee inactive; the accept path now activates the existing row. Mirrored in guest mode, which has its own copy of these rules.
- Invite tokens are single-use; share links are hashed at rest, expire, and refuse an expired token with 410. Link-join is gated on `joinPolicy === 'link'` both when the link is made and when it is accepted, so switching the project back to invite-only turns existing link joins off.

**Cross-tenant reads were possible in five places.**

- `GET /api/orgs` returned every organisation and every project name in the database to any signed-in account - a directory leak. `GET /api/state` did the same for the org list. Both are now scoped to orgs the caller created or reaches through an active project membership, and to the caller's own projects inside each.
- `GET /api/projects/:pid/webhooks/:id/deliveries` checked permission against `pid` but read deliveries for whatever webhook id was in the path; a manager of one project could read another project's webhook log. The hook's `project_id` must now match, and a mismatch is a 404.
- `POST /api/reports/:ref/share` threw away the authorised report and re-selected _any_ report with that `ref_id` (references are `prefix-0001` per project, so two projects can collide). It now shares the row `loadReport` authorised.
- Guest mode shared one localStorage blob and did not scope organisations at all, and let any guest archive any organisation. Both now match the server.
- `GET /api/me/security-signals` (below) reads only the caller's own `login_events`/`activity_events` plus audit rows for projects they are an active member of.

**Session and cookie behaviour (checked with two guest accounts, in `scripts/qa-security.mjs`).** The bearer token is the only credential the API accepts - no cookie session to fixate, and a guest session lives in `mitigo-guest-session` under the guest's own blob. Signing out everywhere calls `signOut(token, 'global')`. The QA script drives two accounts in one browser through the real request layer and asserts: one account's project is invisible to the other, an invite cannot be replayed, switching accounts does not leave the previous workspace state on screen, a cleared guest session cannot read `/api/state`, and the activity log never carries the other account's events.

**Floods and server heating.** `rateHit` is a fixed-window counter per key (`{n, resetAt}` in a `Map` capped at 20,000 keys - one number per key, O(1) per request, so an attacker can neither grow memory nor make each request cost more), plus a coarse per-IP `gate:<ip>` of 600/min applied _before_ the Supabase `getUser()` round trip and body read, so a flood of garbage tokens cannot make the server call Auth on every request. Per-route budgets are listed in `RATE_POLICY` and served read-only at `GET /api/rate-limit/policy`; the Explore page's **Test rate limiting** card shows that table and can send a bounded burst to confirm the limiter is live on a deployment. Client IP comes from `clientIpOf()` (the right-most `x-forwarded-for` entry, which is what Vercel sets); `cf-connecting-ip` is not trusted.

**Headers.** `src/server.ts` now sets a Content-Security-Policy alongside the existing six headers, and the same policy plus `X-Frame-Options`/HSTS/COOP/Referrer-Policy/Permissions-Policy is declared in `firebase.json`, `vite.config.ts` and `vite.config.docker.ts` for the hosts that serve the built SPA without the runtime code. The policy forbids `object-src`, locks `frame-ancestors` to self, has no `'unsafe-eval'`, and limits images/media/fonts and `connect-src` to this origin plus Supabase; `'unsafe-inline'` for script and style is deliberate (one hydration bootstrap and React style attributes).

**Input validation.** Branding colour and logo URL reach HTML (digest email `style`, exports, an `<img src>`), so they are now restricted to a hex triplet and an `http(s)` URL - `javascript:` and `data:image/svg+xml` are dropped.

**Fast detection.** `src/mitigo/detect.js` is a pure, O(n) analyzer over an account's own sign-in and activity history: a sign-in from a device not seen in the 30-day baseline, two network fingerprints within 30 minutes, the same device on a new network within 10 minutes (stolen-session shape), a burst of 20+ actions in one minute, and recent role/membership changes in the project audit trail. It returns a 0-100 score and a capped list of signals; `GET /api/me/security-signals` feeds it the caller's own rows (bounded queries) and the profile page shows a **Security signals** card above the activity log. The activity log itself (the previous section's `activity_events` table plus `login_events`) is served at `GET /api/me/activity` merged newest-first, scoped to the account.

**Dependencies.** `npm audit` is clean; seven Dependabot alerts (all transitive minimatch/esbuild) were closed with `overrides` on `minimatch`, `esbuild` and `@isaacs/nonrecursive-glob-match`.

**Tests:** `src/test/security-headers.test.ts` (6), `src/test/rate-limit.test.ts` (3), `src/test/detect.test.ts` (7), `src/test/invite-join.test.ts` (28, including cross-tenant org/state, webhook deliveries, a `ref_id` collision share and branding validation), `src/test/go-live-config.test.ts` (20). Suite: 34 files / 219 tests, guest QA 51/51, collab QA 57/57, security QA 12/12.

## 21. Deep QA pass: every role, every session, every config, and the confidentiality leaks it found

A second exhaustive QA pass, run with two accounts in one browser (Alice owns data, Bob must not see it) and driven from the router source rather than a hand-written list. The full coverage map is `docs/QA-COVERAGE.md`.

**Roles, enforced exactly as declared.** `src/test/role-matrix.test.ts` adds a second account at each of the eight built-in roles and calls 14 permission-gated actions per role (112 checks), deriving the expected answer from `ROLE_PERMS` - the same table the server enforces. It also checks a Viewer, Developer and Manager cannot take the actions outside their seat, that only the Owner deletes a report or transfers ownership, and that a suspended member loses their old permissions.

**Sessions.** `src/test/session-handling.test.ts` drives the real auth path with a stub that models Supabase Auth expiry and revocation: no/garbage/expired tokens are 401 with no data leaked; "sign out everywhere" revokes the other device's token at once; one account's token never acts as the other; a bare token still authenticates (possession, not header spelling); an API key is refused on account endpoints (`/api/state`, `/api/me/*`, `/api/auth/*`), honours its allowed-IP list, and an expired key is 401.

**Confidentiality holes found and fixed (server and guest mirror):**

- `/api/state` returned every announcement row, so a project's notice text leaked to another tenant through the dashboard payload even though `GET /api/announcements` had been scoped. It now filters to the caller's projects (workspace-wide posts with an empty `project_id` still show). The announcement query also fetched only 20 rows _before_ filtering, so other tenants' posts could crowd out your own; it now fetches a wider pool then filters and slices.
- Guest `/api/state` returned invite tokens, API-key metadata, webhooks and join requests to _any_ member, so a read-only Viewer could read an invite token and self-escalate. It now scopes all four to manager roles (`manage_members`/`manage_integrations`), matching the server.
- Guest `GET /api/audit` returned the entire audit log across every tenant and the guest state returned audit rows to any member. Both now require membership plus `view_audit` or `export`, matching the server; guest QA confirmed Bob could read 9 of Alice's rows before the fix.
- Guest `GET /api/projects/:pid/branding` read a project's branding without a membership check and `POST /api/webhooks/:id/test` accepted a stranger; both now mirror the server's `view` and creator/manager gates.
- The evidence manifest (`GET /api/projects/:pid/evidence-zip`) required only `view`, so a Viewer could pull the findings plus evidence file names; it now requires `export` (both server and guest).

**Configurations.** `src/test/config-coverage.test.ts` derives every env var the code reads from the source and asserts each is documented in `.env.example`, that no secret is `VITE_`-prefixed, and that the server reads no secret from `import.meta.env`. The go-live checklist now documents the optional mail (`MITIGO_SMTP_*`/`MITIGO_RESEND_API_KEY`/`MITIGO_MAIL_FROM`) and passkey (`MITIGO_PASSKEYS`) blocks. `firebase-app/nginx.conf` (the docker multi-account SPA) was sending none of the CSP/HSTS/clickjacking headers that `firebase.json` sets, and nginx drops server-level `add_header` in any location that sets its own `Cache-Control`; the header set is now repeated in each location and guarded by `src/test/nginx-headers.test.ts`. `qa:security` is now wired into `package.json` (alone and in the `qa` chain).

**Tests:** 43 files / 284 tests, guest QA 51/51, collab QA 57/57, security QA 15/15. Every fix above has a test that was shown to fail on the pre-fix code.

**Config surface pass (same round).** The remaining static configuration was audited for its own security: the Firebase SPA's Firestore rules let any signed-in account read every `users/{uid}` profile, which is an email-harvesting directory; profiles are now owner-only and a manager finds a member by an `emailDirectory/{email}` exact-match document that refuses a collection list. `firebase-deploy.yml` gained a least-privilege `permissions:` block (the only workflow without one), `DATABASE_URL` (read by `drizzle.config.ts`) is documented in `.env.example`, and a test now asserts every workflow declares permissions and never uses `write-all` or `pull_request_target`. The CSP string is checked to be identical across `src/server.ts`, both Nitro builds, `firebase.json` and the docker `nginx.conf`. The Supabase schema had the same class of gap: the tables added after the original grant loop (`report_watchers`, `share_links`, `login_events`, `announcements`, `health_probes`, `webhook_deliveries`, `report_versions`, `passkeys`, `organizations`, `project_watchers`, `activity_events`) were never revoked from the browser roles, and `report_watchers` had no RLS at all, so the publishable key could reach them through PostgREST. Migration `0012_rls_lockdown.sql` enables RLS and revokes `anon`/`authenticated` on all of them; a test derives the table list from the schema and fails if any table lacks either. The go-live checklist now lists 0010-0012 and is checked against the migrations on disk.

## 22. Full production manual and guest-account limits

`docs/FULL-PRODUCTION.md` is the complete, step-by-step production runbook: database (the 13 migrations and the generated `supabase/schema.sql`), Supabase auth settings, the exact environment variables, mail, hosting (Vercel, Firebase App Hosting, Docker/Render), verification, backups, monitoring, and the two things that need a human (reconnect the Supabase connector to the owning account, and set `SUPABASE_SERVICE_ROLE_KEY` in the hosting panel).

Guest mode is now capped so it stays a trial: **3 projects and 20 reports per guest account**, enforced on project create, clone and report create (`GUEST_LIMITS` in `src/mitigo/guest.js`). Per-account, so a second guest in the same browser has its own quota; editing existing work still works after the cap; the login screen states the limits and points at a free account. `guest.test.ts` covers the cap, the clone path, the 21st report, and the per-account isolation.
