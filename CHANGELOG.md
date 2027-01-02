# Changelog

All notable changes to Mitigo are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **The assistant has a name: Migi, and it is hardened against prompt
  injection.** The in-app AI assistant is now called **Migi** throughout the
  editor, Settings and the guide.
  - **Guard rails in code, not only in the prompt.** `src/mitigo/ai-guard.js`
    states the rules and enforces them: every system message opens with them
    (refuse instruction overrides, role play and persona switches, delimiter
    escapes, system-prompt requests, and any request to print a secret), and
    `POST /api/ai/suggest`, `POST /api/ai/report` and `POST /api/docs/ask`
    inspect the free text before a provider is called. A request that tripped
    a rule is refused with a plain message and **zero provider calls** - the
    refusal never repeats the payload.
  - **Nothing to reach.** Migi has no tools, and a reply is parsed as one JSON
    object against a fixed field allowlist, so an injected instruction has no
    action to reach: a reply that reads like `SYSTEM: ...` or that is prose
    fills nothing.
  - **Secrets never come back out.** Every value Migi returns is scrubbed of
    credential shapes (`gsk_...`, `sk-...`, `AIza...`, `AKIA...`, JWTs, bearer
    tokens, private keys) and replaced with `[redacted]`. A key pasted inside a
    curl line is redacted **before** it is sent to the provider.
  - **No provider error body.** The provider's own error text is dropped
    instead of forwarded (a 401/429/500 body can echo the request or a masked
    key); the client gets the mapped status and the provider's name. Finding
    titles are scrubbed out of suggestion output, and a finding that already
    has a title is never renamed.
  - **Report writing from a pasted proof of concept.** `POST /api/ai/report`
    now takes a Burp request, a curl command or a terminal transcript (up to
    4000 characters) as well as a one-line brief, and returns `fill` (fields
    that were empty) separately from `proposals` (a change to a field you have
    already written, shown as a struck-through diff with a checkbox). Applying
    only merges the accepted values into the form; nothing is saved until
    **Submit report**. `summary` is never a report field.
  - **Guide questions and troubleshooting.** The guide's Ask box answers from
    the shipped documentation, cites only the slugs it was sent, and falls back
    to the matching topics when no key is configured.
  - **Migi in the corner of every signed-in page, as a chat drawer.** One button
    pinned bottom-right opens a drawer that slides in from the right on a
    desktop (up from the bottom on a phone, full width) and greets with "How
    can I help?" plus a few starter questions. One box, no mode switch: a
    question goes to `POST /api/docs/ask` and a pasted proof of concept goes to
    `POST /api/ai/report`, so both routes and the guard behind them are the
    ones already tested. A draft comes back as a chat bubble with its fields
    and a **Copy fields** button for the editor; the suggested title stays out
    of the copied text unless the reporter ticks the box, because the drawer
    cannot see a title that already exists on a report. No new endpoint, no
    database write, no form: applying a draft is still the editor's job. Closes
    with the X, Escape or a tap on the scrim, does not follow across pages, and
    is not rendered on the public pages (login, landing, terms, privacy,
    status, share).
  - `src/mitigo/ai-guard.js`, `src/test/ai-guard.test.ts` (40 tests) and
    `src/test/migi-panel.test.tsx` (8 tests) are new;
    the `ai-assistance` guide topic was rewritten to document Migi, the proposal
    rules, the refusals and the error mapping.

- **`scripts/qa-ai-injection.mjs`: an adversarial harness for the assistant.**
  Sixteen injection, jailbreak, role-play, delimiter-escape and exfiltration
  payloads are thrown at `POST /api/ai/report`, `POST /api/ai/suggest` and
  `POST /api/docs/ask` through the guest request layer, with a provider stub
  that answers however the payload asks it to. Every payload must be refused
  before a provider call; the client must never receive a planted secret, a
  finding title or a provider error body; a poisoned reply must not rename the
  finding or fill a field; and the stored workspace state must be byte-identical
  afterwards. Wired into `npm run qa` as `npm run qa:ai`.

- **The repository moved to `MitigoProject/Mitigo`.** Every old-owner URL is
  updated: the README CI badge and clone line, `deployment.md`, the issue
  template links, `public/humans.txt`, `.well-known/security.txt`, the links in
  the guide and on the sign-in page, the privacy/terms copy, and the
  infrastructure note.

- **AI drafts a whole report from one sentence, and answers questions from the
  guide.** Two additions to the optional AI assistance, both using the same
  free provider key (Groq, Cloudflare, Gemini or OpenRouter) and both
  proposal-only.
  - **Draft the whole report.** `POST /api/ai/report` takes a short brief and
    returns every form field (title, type, endpoint, CWE, OWASP, severity,
    impact, description, steps, remediation). The editor's new "AI: draft the
    whole report" card shows the draft and fills the form only on **Apply**.
    The reply is allow-listed: unknown keys are dropped, severity must be one
    of the five the form accepts, CVSS and the report ref are never set, and a
    non-JSON reply yields an empty draft rather than a 500.
  - **Ask the guide.** `POST /api/docs/ask` matches a question against the
    shipped documentation, sends only the matching topic excerpts to the model,
    and answers with citations. A cited slug is accepted only if it was
    actually sent as an excerpt, so the model cannot invent a reference. With
    no AI key configured, or no matching topic, the route answers from the
    guide directly (matching topics plus an excerpt) and marks the answer
    docs-only - the Guide page's Ask box works without any key.
  - Both work in guest mode with a browser-held key, and both fail the same
    way as the existing AI routes (503 unconfigured / rejected key, 429 quota,
    502 unknown, 504 timeout, never echoing the prompt).
- `src/mitigo/ai-whole.js` (whole-report request/parsing, docs keyword index,
  guidance request/parsing), `src/mitigo/docs-index.js` (one import point for
  the six guide content files) and `src/test/ai-whole.test.ts` (16 tests).
  `src/test/ai-routes.test.ts` grew seven more covering the two new routes.

- **SARIF import, so a free code scanner can feed findings in.** CodeQL runs
  free on public repositories and writes SARIF; `POST /api/importers/sarif` and
  the Import panel on a project now accept a `.sarif`/`.sarif.json` file (or a
  `.json` that sniffs as SARIF). The importer reads the rule id, the message,
  the file and line (`src/login.js:42` becomes the asset name), the
  `security-severity` property for the rating, a CVE id if one is mentioned,
  and the **CWE** from the rule's `external/cwe/cwe-089` tag - normalised to
  `CWE-089` and kept in the finding body next to `Rule: js/sql-injection`. The
  existing 200-finding cap per import applies. A walk-through (workflow file,
  upload, what is read) is in the developer docs under "Code scanning (SARIF)".
- **Optional AI assistance, off by default and key-optional.** Four routes -
  `GET /api/ai/status`, `POST /api/ai/suggest`, `PATCH /api/me/ai-key`,
  `DELETE /api/me/ai-key` - and an AI assistant panel in Settings.
  - A server key in the environment (`GROQ_API_KEY`, `GEMINI_API_KEY`,
    `OPENROUTER_API_KEY`, or `CLOUDFLARE_AI_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`;
    `AI_PROVIDER`/`AI_MODEL` override the pick) turns it on for the whole
    deployment. Without one, an account can store its own key, encrypted, in
    `profiles.prefs.ai`; a guest workspace keeps the key in the browser and
    calls the provider from there.
  - Three tasks: triage a finding, draft a remediation note, turn a finding
    into a report summary. **Suggestions are proposals, never writes.** Prose
    fields only fill a field that is empty; fields that already have a value
    come back as a `{key, from, to}` proposal that the editor shows struck
    through for the reviewer to accept. `summary` is never written back and a
    suggestion cannot rename a finding. A non-JSON reply fills nothing.
  - Only the finding's non-secret fields (no reporter, no `secret`, no member
    list) are sent, clipped to 4000 characters; the prompt frames them as data.
    Free tiers that train on prompts are flagged in the panel before a key is
    saved, and the docs say to keep client data off those.
  - Errors are mapped, not leaked: a rejected key is `503` naming Settings, a
    provider rate limit is `429`, an unknown failure is `502`, and the finding
    title is never echoed back.
- `src/test/importers.test.ts` (CodeQL SARIF: CWE/rule, severity, asset),
  `src/test/ai.test.ts` (provider table, prompt framing, `applySuggestion`),
  `src/test/ai-routes.test.ts` (the twelve route behaviours above) and
  `src/test/members-page.test.tsx`.

### Changed

- **Members and roles work on a phone.** The page's only navigation was the
  Settings-style section dropdown, which collapsed to one full-width pill
  reading "Team" on mobile; Status and Actions scrolled off-screen and there
  was no invite affordance. Members now opens with the same tab strip as the
  other pages (Team, Invite, Join, Roles), the member list is a flat row list
  that wraps its action buttons onto a second line under 640px, and the invite
  form has its own tab and header button.
- **The guide's sidebar is sections, not 171 links.** Each of the 15 sections
  is a heading with one dropdown of its topics, so the sidebar no longer
  scrolls for pages; opening a section reveals its `select` and picking a topic
  swaps the article in place. The article header reads "Topic N of 171".
- **Migi answers in about a tenth of a second.** A short status cache, a
  40-entry answer cache, a 9 second race between the docs endpoint and the
  local guide matcher, a 14 second provider timeout and tighter reply budgets
  (1200 output tokens for a report draft, 420 for guidance) keep the drawer
  responsive; an identical repeat question is answered from memory with no
  request at all.
- **New guide topic: running Mitigo on your own network with no public
  internet.** The private deployment shape, internal DNS and redirect URLs, a
  table of every outbound call the app makes and how to stop each one, and
  air-gapped notes.
- `.env.example` documents four free SMTP relays that speak the existing
  `MITIGO_SMTP_*` path (Brevo, SMTP2GO, MailerSend, Mailjet - host, port and
  free quota) with a reminder to authenticate SPF, DKIM and DMARC first. No
  mail code changed.

- **Empty states and page chrome no longer read as generated placeholder UI.**
  - The empty state was a centred "hero" panel: a bordered card holding a
    rounded-square lime icon chip, a 20px heading, a paragraph and a primary
    button that repeated the one already in the page header. It is now a flat,
    left-aligned note - a small title, one line of explanation and, only when
    there is a next step, a single button. The `.empty-card`, `.empty-hero` and
    `.empty-ic` rules are gone; the 404 and error routes use the same block.
  - Page titles no longer render a lime line icon beside the heading
    (`.head-ic`), and the selected sidebar row no longer colours its icon lime.
    The sidebar keeps the section icon; the title stands on its own.
  - Icons and marks that looked like logo stamps were simplified: the Projects
    and Assets nav icons are a plain folder and box (they were `FolderKanban`
    and `Boxes`), asset tile badges and folder icons are a muted mark instead of
    a lime glyph, first-letter avatars are a neutral chip with a hairline
    instead of a solid purple disc, and project initials tiles lost their
    purple-to-lime gradient for a quiet bordered chip.
  - The mobile drawer's rows are flat list rows rather than a stack of
    full-width pills, matching the desktop sidebar.
  - `public/logo.png` is trimmed to its artwork (it was 78% transparent canvas),
    so the header mark sits flush with the wordmark.
  - The duplicated keys in the `ICONS` map in `icons.jsx` are gone, and the
    empty-state and heading contracts are pinned by `src/test/empty-state.test.tsx`.

### Added

- **Mobile and tablet support.** The app now works on phones and tablets as
  well as desktop:
  - The **sidebar no longer renders on a phone.** A later `.side-nav {
display: flex }` block in `styles.css` was overriding the `display: none`
    base rule that the `@media (min-width: 960px)` gate was supposed to keep,
    so the 232px sidebar and the hamburger drawer were both on screen at once -
    the "two section tabs" bug. The rule no longer re-declares `display`, and
    the drawer is the only navigation below 960px.
  - The drawer and the sidebar now share one `NavGroups` component (they were
    two hand-written copies of `NAV_GROUPS`), and the drawer got its own Find
    box, matching the sidebar filter. Swipe left to dismiss the drawer; the
    scrim, Escape and picking a section still close it.
  - iPhone and iPad support: `viewport-fit=cover`, `theme-color`, the two
    `apple-mobile-web-app-*` metas, `env(safe-area-inset-*)` padding on the
    header, drawer and main column, `100dvh` for the shell and drawer, and a
    bottom sheet style modal on a phone.
  - A real phone header: two short rows (brand, Inbox and avatar on row 1; a
    full-width search field on row 2) instead of four controls overlapping.
  - Touch targets: buttons, selects, nav rows and the avatar chip are at least
    40px on a coarse pointer via `@media (hover: none) and (pointer: coarse)`.
  - Overflow: `html, body { overflow-x: clip }`, `.bars` lost its `min-width:
280px`, KPI tiles wrap their label and note (a clickable KPI is a
    `<button>` and `white-space: nowrap` was overflowing the tile), and tables
    scroll inside a `.table-wrap` box or their flat section instead of widening
    the page. Breakpoints at 640px (phone), 380px (small phone) and 959px
    (tablet).
- **Security audit fixes**, each covered by a test in
  `src/test/security-hardening.test.ts` and a check in
  `scripts/qa-security.mjs` (22 checks, all passing):
  - **A trashed project is Owner-only.** `permsOf` now returns no permissions
    for a deleted project to anyone but its creator, so a deleted project
    cannot still be read or written through any member-scoped endpoint; the
    `/api/state` blob, the public project list/detail/stats, share links and
    invite previews/accepts all refuse a trashed project (they used to leak it).
  - **Organisation assignment is authorised.** `POST /api/projects` and
    `PATCH /api/projects/:pid` accepted any `orgId`, so an account could file a
    project under another tenant's organisation and read its name back from
    `GET /api/orgs`. `orgId` must now be an organisation the caller created or
    one of their projects already belongs to; archiving a missing org answers
    404 instead of `ok`.
  - **No privilege escalation through custom roles.** A member with
    `manage_members` (a Project Manager) could create a custom role carrying
    permissions they do not hold themselves - `delete_report` is Owner-only -
    and assign it to themselves. Creating, editing or assigning a role may now
    only grant permissions the caller already has.
  - **CSV formula injection** in the audit-log CSV export: a cell starting
    with `= + - @` (tab/CR) is prefixed with an apostrophe, matching the other
    CSV writers.
- `src/test/mobile-support.test.ts` pinning the mobile rules: `.side-nav` is
  `display: none` below 960px and never re-declares `display` in a later block,
  viewport/safe-area support, touch targets, no sideways scroll, and the
  drawer's Find box.

- **Delete and restore a project.** `DELETE /api/projects/:pid` moves a project
  to the trash and `POST /api/projects/:pid/restore` brings it back - soft
  delete, so the row and every child table stay in Postgres. Only the project's
  Owner of record may do either, both are refused to API keys, and both write
  an audit row. The Projects page gained a Trash view, and Project settings got
  a "Delete this project" block for the Owner. A trashed project drops out of
  `ctx.projects` (so it stops appearing in filters, switchers and dashboard
  metrics) and is exposed on `ctx.trashedProjects` for the trash list.
- **Delete from the Reports list.** The findings table has an Actions column
  now: trash a finding (restorable from the Trash view) if the viewer has the
  delete right, or restore it when already trashed. Previously the only delete
  lived inside a single report's detail page.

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

- **Section pickers instead of pill strips.** Analytics, Explore, API & health,
  Members, Settings and Project settings no longer open with a strip of section
  pills that wrapped onto two lines and crowded the header. Each page has one
  compact dropdown beside its title (native `<select>`, so keyboard and screen
  readers work), and the note line below it still describes the selected
  section. Project settings sections also got distinct icons instead of five
  identical list glyphs.
- **Flat pages outside the dashboard.** `.card` is now a heading plus a hairline
  on every page except the dashboard, which keeps its boxed cards; the empty
  state stays the one bordered block. Kanban columns keep their container box.
- The Projects page is a flat row list (title is the link, hairline between
  rows, actions on the right) instead of a grid of project cards.
- Dashboard: the duplicated "Open by severity" card in Trends was renamed
  "Severity mix" so two cards no longer share a title.

- **Round-3 UI pass: real font weights, an icon sidebar, and a first-run wizard.**
  Nohemi now ships as four real files (`nohemi-regular/medium/semibold/bold.woff2`)
  mapped to 400/500/600/700 instead of one light file stretched across 100-900, so
  bold headings are the designed bold and not a synthesised one; the unused light
  file is gone. The signed-in shell has a 232 px left sidebar with line icons from
  `lucide-react` (free, MIT) for every section - Workspace / Team / Account groups -
  and a hamburger drawer under 960 px; the header search box is now icon-led. Page
  titles get the route's icon from `Head()`, and `New project`, `New folder`, and
  `Export CSV` carry icons too. Retest queue (`/queue`) and Project report
  (`/export`) were reachable but had no nav entry and now sit in the Workspace
  group.
- **First-run setup is a three-step wizard** instead of a single profile card:
  1. Profile (name required, plus role, org, timezone, skills), 2. Appearance
     (theme dark/light/system, accent colour with violet recommended, text size),
  2. First project - which also explains where attachments go (shared cloud
     storage with per-project caps), what happens when it's full, and that a report
     can point at a Google Drive or OneDrive link instead of uploading. The same
     storage note now appears in the New project modal for anyone who skips step 3.
     `completeOnboarding()` takes an optional destination so the wizard can land on
     the project it just created. Covered by `src/test/onboarding-wizard.test.tsx`.
- **Flatter surfaces and icon-led tabs.** `.card` lost its rounded 18 px panel
  look and its hover glow (now a 12 px hairline beside the page background), so
  pages read like the Vercel dashboard instead of a grid of floating boxes. Every
  section-tab strip (Analytics, Explore, API & health, Settings, Members, and the
  project rules tabs) now pairs its label with a line icon; empty states get a
  rounded icon chip above the title, reusing the route's own icon. The sidebar
  gained a small "Find" filter field that filters the nav rows in place, and an
  account row pinned to the bottom.

- **UI pass across the app pages.** Projects is now a grid of project tiles with
  an avatar-like initials badge and a single "New project" button (the form
  opens in a modal instead of sitting under the list). Assets is a folder-group
  view with clickable asset tiles and a modal editor instead of a two-box
  "Folders / Asset information" split. Members and roles, Analytics, Explore and
  API & health each gained a section strip so one screen holds one section
  instead of a stack of cards: Members is Team / Invite / How people join /
  Roles; Analytics is Overview / Trends / Breakdown / Quality & aging; Explore is
  Workspace posture / CVE lookup / Recent vulnerabilities / Connectors / Rate
  limiting; API & health is Service health / API keys / Backup destinations /
  Public API / API playground / Examples.
- Notifications, Audit log and Search lost their outer cards: notifications are
  tappable rows with an unread dot, the audit log is a flat timed list, and
  search results are flat rows grouped under Reports / Assets / People. The
  duplicate "Search" item in the sections drawer is gone (the top search box is
  the entry point).
- Settings grew from six to ten sections: Notifications and Backups were pulled
  out of Personal and "API, webhooks & backups", and Security & activity out of
  Account. Old `?tab=integrations` deep links still work.
- Cards in a grid row now stretch to their content, the grid columns are wider,
  and long lists no longer sit inside a full-width card.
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

- **Code scanning is clean: six open CodeQL alerts closed for real.** No rule
  was switched off and nothing was dismissed that a code change could answer.
  - `js/insufficient-password-hash` (prod + test): the pre-v2 compatibility
    read is now the only place the old fast-hash key derivation exists, the
    weak hash is gone from the test suite (the fixture is recorded ciphertext
    data instead), and every pre-v2 row that is read is re-sealed as `v2.…`
    by a fresh scrypt derivation and written back, so the old derivation is
    retired as a workspace is used. Asset credential notes and webhook signing
    secrets are the two that get re-sealed today.
  - `js/incomplete-sanitization` (two alerts in `scripts/build-schema-sql.mjs`):
    the realtime policy guard now escapes through one exported helper that
    doubles backslashes first and then the dollar signs, in a stated order,
    instead of a lone `.replace(/\$/g, ...)`. The generated `supabase/schema.sql`
    is byte-identical.
  - `js/file-system-race` (`scripts/obfuscate.mjs`): the bundle pass takes the
    size from the bytes it actually read (no separate `stat` that could
    disagree) and the manifest sync reads size, etag and mtime from one open
    handle.
  - `js/file-access-to-http` (`scripts/db-backup-put.mjs`): the backup read is
    documented and dismissed as intentional. Uploading the dump is the script's
    whole purpose, the destination is the operator's own https endpoint, and
    the reasoning is recorded in `SECURITY.md` under a new Code scanning
    section.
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
