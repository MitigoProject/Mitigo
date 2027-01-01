# Pre-update QA checks (mandatory gate)

**Rule: no merge, no "it works on my machine" until every automated check below passes on the exact commit being shipped.** Browser-only items are checked manually against a running local server before signing off.

Run the workflow:

```bash
npm test                 # unit tests (must be 0 failures; the count grows, so never pin a number here)
npm run build            # production build must succeed
npm run qa:guest         # guest-mode end-to-end
npm run qa:collab        # two accounts collaborating
npm run qa:security      # cross-account confidentiality
npm run qa:ai            # Migi: prompt injection, jailbreak and exfiltration payloads
```

Server for local runs: `npm run dev` (port 5173). The QA scripts in
`scripts/qa-guest.mjs`, `qa-collab.mjs`, `qa-security.mjs` and `qa-ai-injection.mjs`
talk to it.

---

## 1. Automated gates

- [ ] `npm test` — all suites pass, 0 failures (docs-content rules included: no em/en dashes in topics). Do not pin a test count here: the source of truth is the number in the run's own summary.
- [ ] Storage boxes below checked when touching attachment storage: the active driver and stack show on `/api/public/health`, a small upload and one over 2 MB both land and download, and a file uploaded before a driver change still downloads.
- [ ] `npm run build` succeeds.
- [ ] All YAML/JSON config touched parses (workflows, package.json).
- [ ] GitHub CI on the PR: test-and-build ✅, CodeQL ✅.
- [ ] `node --check` passes on every edited `.js` server file.

## 2. HTTP route sweep

- [ ] Every page route returns 200 (or a deliberate 404 for unknown paths): `/`, `/login`, `/docs`, `/status`, `/terms`, `/privacy`, `/dashboard`, `/reports`, `/projects`, `/assets`, `/members`, `/analytics`, `/notifications`, `/search`, `/settings`, `/profile`, `/api-center`, `/audit`, `/onboarding`, `/denied`, `/editor`, `/overview`, `/kanban`, `/queue`, `/timeline`, `/graph`, `/export`, `/rules`, `/project-settings`, `/empty`, `/auth/callback`.
- [ ] Bad-token routes don't crash: `/invite/<bad>`, `/share/<bad>` render their not-found UI.
- [ ] Security headers on `/`: `x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `referrer-policy` present.
- [ ] Static essentials 200: `/robots.txt`, `/sitemap.xml`, `/humans.txt`, `/manifest.webmanifest`, `/favicon.svg`, `/.well-known/security.txt`.
- [ ] Every JS/CSS asset referenced by `/` returns 200 (no stale/dead chunks).
- [ ] APIs: `/api/public/health` 200 with services payload · `/api/public/health-history` 200 · `/api/openapi.json` 200 with ≥40 paths (OpenAPI 3.1) · `/api/public/stats` 200 · `/api/public/projects` 200 (empty list when DB down — never 500) · `/api/public/projects/<bad>` 404 · `/api/public/share/<bad>` 404 · `/api/state` and `/api/me` without auth → 401.

## 3. Redirects

Automated (status codes) above, plus **[browser]** manual checks:

- [ ] Signed-out visit to any app page → lands on `/login` with `next` preserved; after sign-in returns to `next`.
- [ ] `defaultPage` preference honored once per session; un-onboarded user forced to `/onboarding`, completed → dashboard.
- [ ] OAuth/magic-link return (`/auth/callback`) lands on dashboard (or onboarding), never a blank/stuck page; callback errors show the retry screen with a working back-to-sign-in.
- [ ] Kebab menu and in-page links: every item navigates to a real page (backed by the automated nav-integrity check), menu closes on navigation, outside click, and Escape.
- [ ] No redirect loops: refresh every page in §2 signed-in — stable URL, no bouncing.

## 4. Buttons & interactions **[browser]**

- [ ] Login page: provider buttons, "Email me a code", "Email me a sign-in link", verify-code — every failure shows an inline error and the button re-enables (busy state always resets; nothing throws uncaught).
- [ ] **Continue as guest is always reachable** — account-load errors (`bootError`) must never hide it (inline warning only). Regression: the old Retry-screen trap.
- [ ] Boot can never hang: with Supabase unreachable/unconfigured, the app still reaches login/guest within ~3s (getSession timeout + stub client).
- [ ] Header: search (Enter → search page with query), Inbox badge counts, kebab grouped menu (Workspace/Team/Account) with correct active highlight, avatar menu (Profile/Sign out).
- [ ] Dashboard controls: project filter + Day/Week/Month/Year period toggle update charts/KPIs; Export CSV downloads; New report opens editor.
- [ ] Every mutating button (save, delete, status change, key create/revoke, webhook test, backup run) shows success/error feedback — no silent no-ops.

## 5. Guest end-to-end (`npm run qa:guest`)

- [ ] Guest account creation returns a `GUEST-…` ID; session persists and resumes with data intact.
- [ ] `/api/me` flags `isGuest`; onboarding PATCH sticks.
- [ ] Project create → membership + prefix in state; asset create; report create with all required fields → `MTG-0001`-style ref.
- [ ] Report visible in state; comment posts and appears; reaction toggles on the real comment.
- [ ] Assign + status PATCH succeed; share link created and **publicly fetchable by token**; API key created (secret shown once, masked in state); webhook created (test returns the guest-mode explanation, not a crash).
- [ ] Project audit has entries; clone appears in state; assets CSV import (`{text}`) creates rows; `/api/openapi.json` guest = same 43-path spec; login history, notifications read-all, compliance pack all respond.
- [ ] Guest erase wipes the session completely.

## 6. Nav integrity

- [ ] Every `go="…"` / `nav('…')` target in `src/mitigo/**` maps to a real route file in `src/routes/` (catches dead menu items before users do).
- [ ] **[browser]** Kebab menu lists every section exactly once, grouped (Workspace / Team / Account / Guide), and the active section is highlighted.

## 7. Dashboard & visuals **[browser]**

- [ ] Order: KPIs → trend chart + severity donut → severity bar chart + SLA donut → attention queues → risk breakdown → recent → activity. Charts first, text after.
- [ ] All charts render **with data and with zero data** (empty states read well, no NaN/undefined, no layout blowouts).
- [ ] Analytics severity bars render one colored bar per severity (regression: only-first-bar-styled bug).
- [ ] Mobile 375px: header collapses to logo/search/inbox/⋯/avatar (no wrapping button strip); cards stack; no horizontal scroll.
- [ ] Dark and Light themes both legible; announcement bar dismiss persists.

## 8. Regression watchlist (past bugs — re-verify when touching related code)

- [ ] Rules PATCH: new `integrations` values must win over saved ones (spread order).
- [ ] Public endpoints degrade to empty/zero payloads when the DB is unavailable — never 500 (stats/projects/share/health-history).
- [ ] Unconfigured Supabase (missing `VITE_SUPABASE_*`) boots into guest mode via the stub client — never throws at boot.
- [ ] `bootError` never hides guest controls on the login page and never traps a guest session in AppGate.
- [ ] OpenAPI builder: path count ≥ 40 (method-keyed overwrite bug).
- [ ] CodeQL upload is conditional on public visibility (private repo runs must pass).
- [ ] Guest/server parity: new server routes either exist in `guest.js` or are state-based by design (report/key lists come from `/api/state`).

## 9. Sign-off

| Date       | Commit                               | Checker | npm test   | Build     | qa-guest | HTTP/nav sweep                                                                                                 | Browser spot-check                                                                            | Notes                                                                                                                      |
| ---------- | ------------------------------------ | ------- | ---------- | --------- | -------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-30 | `a8ceda1` (pre-merge main `5a3e545`) | assent  | 116/116 ✅ | docker ✅ | 30/30 ✅ | 0 failures ✅ (34 routes, headers, statics, assets, APIs, nav targets)                                         | preview restarted; browser items pending human pass                                           | Full workflow executed on current main after PR #28                                                                        |
| 2026-12-30 | landing redesign (`11459bc` base)    | assent  | 116/116 ✅ | docker ✅ | 30/30 ✅ | 0 failures ✅ (34 routes, headers, statics, assets, APIs, nav targets) + landing CTAs asserted in SSR HTML     | preview restarted on new build; browser items pending human pass                              | Full workflow executed before landing-redesign PR                                                                          |
| 2026-12-30 | landing v2 final (PR #30 update)     | assent  | 116/116 ✅ | docker ✅ | 30/30 ✅ | 0 failures ✅ + single-header asserted (shell bar absent on /, present on /docs)                               | maintainer chose v2 over v1; preview on 3001                                                  | Full workflow executed before v2 commit; glow removed, Nohemi dashboard font, purple Create account in hero bar            |
| 2026-12-30 | guide repair + hero surface (PR #30) | assent  | 117/117 ✅ | docker ✅ | 30/30 ✅ | 0 failures ✅ + shell bar absent on / and /docs, guide topic anchors in SSR, night-sky.jpg 200                 | jsdom click test proves topic switching; topics converted to anchors (hashchange-driven)      | Em dashes removed from app copy (test detector literals remain); hero photo surface added                                  |
| 2026-12-30 | logo rollout (post-PR #30 main)      | assent  | 117/117 ✅ | docker ✅ | 30/30 ✅ | 0 failures ✅ + route sweep all 200 (/, /login, /docs, /status, /terms, /privacy, /dashboard, icons, manifest) | logo in client bundle for login/app headers (SSR skeleton on /login)                          | Transparent logo generated from maintainer upload; favicon.ico + apple-touch + PWA icons replaced, old favicon.svg removed |
| 2026-12-30 | guest black-screen fix (PR #31)      | assent  | 120/120 ✅ | docker ✅ | 30/30 ✅ | 0 failures ✅ + cache headers verified (HTML no-cache, assets immutable, API private/no-store)                 | crash reproduced in jsdom at store.jsx mount effect (unguarded localStorage) unmounting React | New guest-flow.test.tsx renders real StoreProvider+LoginPage: happy path, storage-read throw, storage-write throw          |
