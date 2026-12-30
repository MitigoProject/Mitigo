# Mitigo guide

Sign-in methods, leaving Lovable, hosting elsewhere, downloads and adding features.

## 1. How the app is put together

| Part | Where |
| --- | --- |
| Screens | `src/mitigo/pages/` |
| Web addresses (one file per page) | `src/routes/` |
| App state and button actions | `src/mitigo/store.jsx` |
| Server: permissions and workflow rules | `src/mitigo/api.server.js` |
| Sign-in screen and callback | `src/mitigo/auth-ui.jsx` |
| Downloads | `src/mitigo/export.js`, `src/mitigo/download.jsx` |
| CVSS calculator | `src/mitigo/cvss.js`, `src/mitigo/cvss-calculator.jsx` |
| Database setup (SQL) | `drizzle/migrations/` |
| Look (colours, font) | `src/styles.css` |

It is a TanStack Start (React) app. The database, sign-in and live updates use Lovable Cloud, which is built on Supabase. Pages need a host that can run server code; a static-file host is not enough.

## 2. Adding sign-in methods while staying on Lovable

| Method | State | What it needs |
| --- | --- | --- |
| Google, Microsoft | On | Nothing. You can add your own app credentials for your own branding. |
| Email code | On | Nothing. |
| Apple | Off | An Apple Developer account (Services ID, key file, Key ID, Team ID). |
| Sign in with Lovable | Off | Nothing. |
| Email and password | Not used | A "forgot password" flow and a `/reset-password` page. |
| Phone (SMS code) | Off | An SMS provider account. |
| Company single sign-on (SAML / OIDC) | Off | Details from the company's identity provider. |
| GitHub | Not available on Lovable Cloud | Only possible after moving to your own Supabase (section 3). |

Settings are under **More → Users → Settings → Sign in methods**.

The easiest route is to ask in the Lovable chat, for example: "Add Sign in with Apple to the sign-in screen."

To do it by hand:

- **Apple or Lovable button:** add an entry to `PROVIDERS` in `src/mitigo/auth-ui.jsx`, for example `{ id: 'apple', identity: 'apple', name: 'Apple' }`, and give `Mark` its logo. The call `lovable.auth.signInWithOAuth(provider.id, ...)` stays the same. Apple and Lovable have their own official logo and button rules.
- **Password:** use `supabase.auth.signUp` and `supabase.auth.signInWithPassword`. Add the reset page before offering it.
- **Phone:** use `supabase.auth.signInWithOtp({ phone })`, then `supabase.auth.verifyOtp({ phone, token, type: 'sms' })`.

No database change is needed for a new method: a profile is created on first sign-in whatever the method.

Note: the Google and Microsoft marks are white, as you asked. Google's brand rules ask for the four-colour "G", which matters if you apply for Google's verification with your own credentials.

## 3. Leaving Lovable

Keep the Lovable version running until the new one works.

**These steps have not been tried on this app. Treat them as a plan for a developer and test on a temporary address first.**

### 3.1 Get the code

Connect Git sync (GitHub, GitLab, Bitbucket or Azure DevOps), or download the code as a ZIP (paid plans).

### 3.2 Create your own database

Create a project at supabase.com, then pick one:

- **Start empty:** run every file in `drizzle/migrations/` in number order in the SQL editor.
- **Bring your data:** in Lovable go to **More → Database → Manage → Settings → Export project data → Export data → Export → Start export**, download it from **More → Storage**, and restore it with `pg_restore` (PostgreSQL 16 or newer). It includes user accounts. Attachments are stored inside the database, so they come too. Then check that the live-update triggers and the policy from `0001_live_updates_doorbell.sql` exist, and run the missing parts if not.

### 3.3 The encryption key (do this early)

Asset login notes are encrypted with a secret called `MITIGO_ENCRYPTION_KEY`. Lovable generated it and **never shows it**, so you cannot copy it to a new host.

Before you store real login notes, replace it in your project's secrets with your own long random text and keep a safe copy. Any note saved under the old key must then be typed in again.

### 3.4 Settings on the new host

| Name | What it is | Secret? |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `SUPABASE_URL` | Your project address | No |
| `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PUBLISHABLE_KEY` | Public key | No |
| `SUPABASE_SERVICE_ROLE_KEY` | Full database access | **Yes, server only** |
| `MITIGO_ENCRYPTION_KEY` | Your key from 3.3 | **Yes, server only** |

Never put a secret in a name starting with `VITE_`; those are sent to the browser. The `.env` file in the code holds the old public values; replace them.

### 3.5 Sign-in on your own Supabase

1. In **Authentication → URL Configuration**, set the Site URL to your new address and allow `https://YOUR-ADDRESS/auth/callback`.
2. **Google:** create an OAuth client in Google Cloud Console. **Microsoft:** register an app in Microsoft Entra. **GitHub:** create an OAuth app in GitHub developer settings. For each, the callback address is `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`; paste the client ID and secret into Supabase under **Authentication → Providers**.
3. **Email code:** set up your own email sending service (SMTP). The built-in one only delivers to your team and is heavily limited ([docs](https://supabase.com/docs/guides/auth/auth-smtp)). Put `{{ .Token }}` in the "Magic link or OTP" and "Confirm sign up" email templates so people receive a code ([docs](https://supabase.com/docs/guides/auth/auth-email-templates)).

### 3.6 Code changes

1. In `src/mitigo/auth-ui.jsx`, remove the `lovable` import and replace the sign-in call:

```js
const { error } = await supabase.auth.signInWithOAuth({
  provider: provider.identity,            // 'google', 'azure', 'github'
  options: {
    redirectTo: `${window.location.origin}/auth/callback`,
    ...(provider.identity === 'azure' ? { scopes: 'email' } : {})
  }
})
if (error) onError(describe(error.message))
if (!error) return                        // the browser is leaving the page
```

   For GitHub, add `{ id: 'github', identity: 'github', name: 'GitHub' }` to `PROVIDERS` with a logo in `Mark`.

2. In `src/integrations/supabase/client.ts`, remove `brokeredPreviewStorage` (the default browser storage is used), then delete `previewAuthStorage.ts` and the folder `src/integrations/lovable/`.
3. Delete `src/lib/lovable-error-reporting.ts` and the two places that use it in `src/routes/__root.tsx`.
4. Replace `vite.config.ts`:

```ts
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig({
  plugins: [tsconfigPaths(), tanstackStart({ server: { entry: "server" } }), nitro(), viteReact()],
});
```

5. Remove the Lovable packages: `npm remove @lovable.dev/cloud-auth-js @lovable.dev/vite-tanstack-config`
6. Run `npm install`, `npm run build` and `npm test`.

### 3.7 Choose a host

| Host | How |
| --- | --- |
| Vercel | Import the repository and add the settings from 3.4 ([guide](https://vercel.com/docs/frameworks/full-stack/tanstack-start)). |
| Netlify | Import the repository and add the settings ([guide](https://docs.netlify.com/build/frameworks/framework-setup-guides/tanstack-start/)). |
| Cloudflare Workers | See the [TanStack hosting guide](https://tanstack.com/start/latest/docs/framework/react/guide/hosting). |
| Your own server (AWS, Azure, Google Cloud, any VPS) | `NITRO_PRESET=node-server npm run build`, then `node .output/server/index.mjs`, behind HTTPS. |

### 3.8 Check before switching

- Sign in with every method, sign out, and sign out everywhere.
- Create a project and a finding, attach a file, chat from two browsers.
- Open an old asset and check its login note reads correctly.
- Download a report.

Lovable's own migration guide: <https://docs.lovable.dev/tips-tricks/external-deployment-hosting>

## 4. Downloads

| Where | What you get |
| --- | --- |
| A finding's page | That finding with comments, history and attachment list |
| Project report page | One project or all your projects, filtered by All / Open / Closed, with your summary, scope and methodology |
| Projects page | All your projects |

Formats: PDF, Excel, Word, CSV (findings table), JSON, XML, web page, Markdown, and a ZIP containing all of these plus the attached files.

- Project downloads include assets, members and the audit log.
- Project downloads need the **Export** permission in that project.
- Asset login notes are never included.
- PDF uses a Latin, Greek and Cyrillic font. For other scripts, use Word, Excel or the web page.

To add a format, add a function to `BUILDERS` in `src/mitigo/export.js` and a line to `FORMATS` in `src/mitigo/download.jsx`.

## 5. Adding other features

Describe the feature in the Lovable chat, including who may use it. To build it by hand:

1. **Database:** add a new SQL migration. Turn on row level security and give the browser no access, like the other tables.
2. **Server:** add an `on('POST', '/api/...')` handler in `src/mitigo/api.server.js`. Check the caller's permission with `need(...)`.
3. **Action:** add it to `actions` in `src/mitigo/store.jsx`.
4. **Screen:** add a component in `src/mitigo/pages/`; for a new page, add a file in `src/routes/`.
5. **Test:** add a test in `src/test/` and run `npm test`.

### Waiting: email invites

Sending invite emails needs a web domain you own. Buy one (Lovable **Project Settings → Domains** on paid plans, or any registrar), set it up under **More → Emails**, then ask for email invites. Until then, copy the invite link from the Members page.

## 6. Roles, project administration and settings

Roles and permissions live in one shared list, `src/mitigo/roles.js`, used by both the browser and the server.

| Built-in role | Can |
| --- | --- |
| Owner | Everything, including deleting reports and transferring ownership |
| Project Manager | Everything except deleting reports |
| Security Lead | Triage, approvals, rules, settings, audit - no member admin |
| Pentester | Report, retest, assign, export |
| QA / Retester | Verify fixes and record retest evidence |
| Developer | Comment and move findings to Fixed |
| DevOps | Integrations: API keys, webhooks, backup destinations |
| Auditor | Read-only plus full audit log and exports |
| Client | Follow findings, comment, export |
| Viewer | Look only |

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

## 7. Backups to your own storage, tracker graphs and export everything

### Backup destinations (Settings → Backup destinations)

Add where backups go - your VPS or anywhere else:

| Type | Destination | How it is sent |
| --- | --- | --- |
| HTTPS endpoint | Any server you control (your VPS, a tiny script, n8n…) | `PUT` the backup JSON, optional `Bearer` token |
| S3-compatible | AWS S3, MinIO on your VPS, Cloudflare R2, Backblaze B2 | SigV4-signed `PUT` of `mitigo-backup-<timestamp>.json` |
| WebDAV | Nextcloud, rclone serve, Apache/Nginx WebDAV on a VPS | `PUT` with Basic auth (folder created best-effort) |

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

## 8. Markdown reports, CVE connectors, deep workflow and public pages

**Markdown writing.** Description, Impact, Business impact, Steps and Remediation are written in Markdown with a Write/Preview toggle and insert helpers (heading, bold, list, code block, link). Rendering happens in `src/mitigo/markdown.js` - raw HTML is escaped, links are restricted to http(s)/mailto, and code fences/tables/lists render safely (tested in `src/test/markdown.test.ts`). Proof of concept stays literal text. Comments also render Markdown.

**Detailed sections and custom fields.** The editor gained Affected versions, Business impact, a dedicated CVE & references section (multi-link references with an add-link form), and project-defined custom fields (text/textarea/number/select, optionally required) managed in **Project settings → Custom report fields**. Because the reports table has no generic JSON column, the server packs these into the description column inside a `<!--mitigo-details-->` block (`src/mitigo/details.js`) and `/api/state` hands them back parsed as `details`, so exports, backups and the tracker all see clean text. Custom field definitions and project templates live in `rules.data` (sanitized in `PATCH /rules`) and appear in the editor and in every export format.

**CVSS 3.1/4.0 calculator.** Already in the editor: picking options scores live and fills vector, score and severity. With the project setting **Derive severity from the CVSS score**, the server re-derives severity from the score at submission (`severityOf` in `cvss.js`).

**Connectors (free APIs, server-side).** `GET /api/connectors/cve/:id` returns the OSV record (summary, details, best CVSS, CWE, affected packages, references) plus a CISA KEV hit when that CVE is known-exploited (catalog cached 6 h in memory). `GET /api/connectors/latest` returns NVD CVEs modified in the last 7 days (no key; NVD rate-limits unauthenticated calls, hence the friendly retry copy). Hosts are fixed, CVE ids are validated (`/^CVE-\d{4}-\d{4,}$/i`), and the pure mappers live in `src/mitigo/connectors.js` with tests. In the editor, **Look up CVE** fills empty CWE/CVSS/description/affected-versions and appends references; in Settings, **Connectors** shows the same lookup plus the latest-CVE feed.

**Deep workflow customisation** (Project settings → Advanced workflow, all server-enforced): business-day SLAs (weekends skipped everywhere - dashboard, tracker, alerts), require-assignee-before-Fixed, prevent self-approval, drafts on/off, comment notifications on/off, stale-Fixed reminders, plus the extended required-fields list (CVE, endpoint, references, CVSS, affected versions, custom fields).

**Public pages.** `/docs` is the in-app guide (roles matrix is generated from `roles.js`), `/terms` and `/privacy` are templates to replace with your organisation's adopted text - both say so on the page. The landing page now demos the D3 graph and timeline with sample data and links to all three; the app footer carries the same links.

## 9. GitBook-style guide (/docs)

`/docs` is now a full documentation site rendered by `src/mitigo/DocsGuide.jsx` over the content data in `src/mitigo/docs-content-a.js` … `docs-content-e.js`: **131 topics across 14 sections** (Getting started, Reports & writing, CVSS & scoring, CVE intelligence, Tracker views, Workflow, Roles & permissions, Project administration, Members & invites, Personal settings, Exports & backups, API/webhooks/developers, Troubleshooting & errors, Security & privacy).

- **Layout** - collapsible left sidebar with every topic, centre article rendered through the safe Markdown renderer (`markdown.js`, heading ids injected for anchor links), right-hand "On this page" rail with scroll-spy, and previous/next cards across the flattened topic order. On narrow screens the sidebar becomes a toggleable panel and the rail hides.
- **Search** - sidebar search (⌘K / Ctrl+K to focus) matches topic titles, section names and body text, ranked title-first, with a context snippet per result.
- **Deep links** - the active topic lives in the URL hash (`/docs#permission-matrix`); the back button and `hashchange` keep the guide in sync. SSR renders the welcome topic and the mount effect applies the hash, avoiding hydration mismatches.
- **External references** - the sidebar footer links NVD, OSV, the CISA KEV catalog, FIRST CVSS, OWASP and CVE.org, and the Security section's *External resources & references* topic lists them all in context. Connector topics explain rate limits and fallbacks.
- **Troubleshooting** - a dedicated section decodes the errors users actually meet ("Sign in required", "Access denied", required fields, file-size limits, archived projects, invite failures, CVE/NVD/webhook failures, live-update lag), and the right rail's "Stuck?" box links straight to them.
- **Generated content** - the permission-matrix topic is built from `roles.js` at import time (`matrixMd()` in `docs-content-c.js`), so it can never drift from what the server enforces.
- **Guardrails** - `src/test/docs-content.test.ts` pins the 14 sections, ≥100 topics, unique URL-safe slugs, substantive bodies, the troubleshooting/external-resources/matrix topics, and that every body renders to safe HTML.

To add a topic: append `{ slug, title, body }` (Markdown, template literal - escape backticks) to the right section in the relevant `docs-content-*.js` file. It appears in the sidebar, search, welcome-topic index and prev/next chain automatically.

## 10. Dashboard attention queue & clickable public links

**Public navigation is real links now.** The landing hero ("Read the guide", "Create an account", "Sign in", "Open dashboard"), the landing cards, the guide's top bar and the Terms/Privacy "Guide" buttons render as `<a class="btnlink" href="/docs">` anchors (styled `.btnlink` in `styles.css`) instead of JS-driven `<button>`s - so they work before hydration, support right-click/open-in-new-tab, and can never silently do nothing.

**Needs attention (dashboard, top).** `attentionQueues()` in `metrics.js` builds seven queues from the findings you can see - Overdue SLA, Due soon (inside each project's `slaWarnDays` window), Assigned to me, Unassigned, Awaiting revalidation, Awaiting closure approval, and Fixed-going-stale (past `staleFixedWarnDays`) - worst first, each row linking to its finding. The card headline counts *distinct* findings, and shows "All clear" when every queue is empty. The old "My assigned items and overdue SLA" table was removed as redundant with this.

**Project filter & export.** The dashboard header gained a project selector (All projects / one project) that scopes KPIs, trends, charts, the attention queue, recent findings and team activity, plus **Export CSV** for the scoped set. KPI cards (Reported / Open / Overdue / Closed) are now real buttons that open the tracker.

**Getting started.** New accounts see a dismissible three-step checklist (create a project → invite the team → file a finding, with a guide link); dismissal persists in `localStorage`. Empty donut/ageing cards now say so instead of drawing hollow charts, and Recent/Notifications/Audit cards gained "open tracker / view all / audit log" footer links so nothing dead-ends.

## 11. Mobile cleanup, typography, community links and richer landing charts

**No em or en dashes.** A repo-wide sweep replaced every em dash (552 including en dashes) in `src/`, `docs/` and `README.md`: page titles use `| Mitigo`, prose and labels use a spaced hyphen, numeric ranges use a plain hyphen, and empty-value placeholders use `-`. The connector affected-versions join string and its split in the backup UI moved together (`' - '`), so parsing still round-trips. `docs-content.test.ts` now asserts guide copy stays dash-clean.

**Phones and small devices.** Under 640px the app header wraps to a horizontally scrollable nav row (search input hidden, it lives on the Reports page), cards tighten, the KPI grid goes two-up with smaller numerals, tables shrink, toasts span the screen, and the hero title drops to 31px. Under 820px form fields render at 16px so iOS Safari no longer zooms in on focus. The content grid uses `minmax(min(290px, 100%), 1fr)` so nothing overflows a 320px viewport.

**Typography.** Headings carry more weight: global `h2` is 17px/600, card titles 16.5px/600, dashboard section titles 20px in text color. Landing copy uses `<strong>` for the load-bearing phrases and `<em>` for the softer emphasis, with `.land-feat` cards at 17px titles and roomier body text.

**Community.** The landing page gained an **About Mitigo** section and three community cards: **Contribute** (Fork on GitHub, View repository), **Report an issue** (new issue form, browse issues, with a reminder not to paste secrets into public issues), and the guide/troubleshooting. The docs sidebar footer carries the same fork and issue links.

**More landing charts.** The demo row now shows five live visuals from the sample findings: D3 graph, D3 lifecycle timeline, D3 cumulative reported-vs-closed, plus severity donut, SLA-health donut and findings-by-status bars (pure components from `charts.jsx`, computed from `DEMO_REPORTS`).

## 12. Public header and visible mobile navigation

Signed-out visitors now always get a header on the public pages (landing, guide, terms, privacy): Mitigo logo, Guide/Terms/Privacy links, and **Sign in** plus **Create account** buttons. Before this, the signed-out header rendered nothing at all, so Terms and Privacy had no sign-in path anywhere on the page and the landing page only had its hero buttons. The guide top bar is also state-aware now (signed-out: Sign in + Create account; signed-in: Open the app).

On phones the in-app header no longer hides anything: the nav wraps onto its own fully-visible row instead of scrolling sideways off-screen, and the header search box stays visible at 104px (it was previously `display: none` under 640px). The guide's "On this page" contents, previously hidden with the right rail under 1180px, now appear as an expandable block at the top of the article on narrow screens.

## 13. Guest mode (localStorage workspace)

**Guest sign-up and resume.** The sign-in page gained a guest section: optional display name + **Continue as guest** (creates a workspace and a guest ID like `GUEST-AB12CD`, shown in a toast and on Profile), or enter an existing guest ID to **Resume guest workspace**. The landing hero links there too ("Continue as guest"). IDs are normalized (`guest-ab12cd` or bare `AB12CD` both work). Resuming an ID unknown to this browser starts a fresh workspace under it, because guest data never leaves the device.

**Engine (`src/mitigo/guest.js`).** `api.js` detects the guest session (`mitigo-guest-session`) and routes every `api.*` call to `guestRequest()` instead of fetch. The engine keeps one JSON blob per guest ID (`mitigo-guest-data:<id>`) mirroring the server tables, returns the exact `/api/state` shape, and implements the routes the store uses: profile/prefs/onboarding, projects, members/invites/custom roles, assets, reports (required-field gates, details packing via `details.js`, auto-assign, severity-from-CVSS), comments, files, the full lifecycle (fix/closure/revalidation/approve/reject/side/assign/severity), rules sanitization, audit (per-project and global), notifications, API keys and webhooks. Connectors call the public OSV/NVD/CISA endpoints directly from the browser (best-effort KEV). Honest boundaries: backup destinations reject (payloads are built server-side), webhook delivery is not attempted, and invite links/API keys exist only locally.

**Boot and sign-out.** `StoreProvider.boot()` falls back to the guest session when there is no Supabase session, and loads `/api/me` + `/api/state` through the same path. A real sign-in clears the guest session pointer (data blob kept). Guest sign-out keeps data; **Erase guest data** (Profile - Guest workspace, two-click confirm) deletes the blob. A new guide topic, *Guest mode (no account)*, documents limits (browser storage cap, no sync, no teammates).

## 14. Project access & confidentiality, security hardening, obfuscation

**Project access settings** (rules.data.access, no migration): visibility (private / signed_in / public), guestAccess (guests and anonymous visitors may view public projects), confidentiality (public / internal / confidential with server-enforced ceilings: confidential forces private, internal caps at signed_in). Shared pure logic in src/mitigo/access.js used by api.server.js, guest.js and the UI. New optional-auth endpoints GET /api/public/projects and /api/public/projects/:id return sanitized summaries (no PoC/steps/impact/comments/files/creds/emails, 404 oracle-free for private projects). Settings UI card in Project settings (manage_settings gated server-side), badges on project cards, new /public page + route, guide topic "Project access & confidentiality" (131 topics).

**Security fixes from the audit** (see pentest notes below): owner-escalation closed (only an Owner can grant Owner via member patch or invite, and only an Owner can modify an Owner member); asset credential notes in /api/state now decrypt only for manage_assets members; webhook URLs in state only for manage_members/manage_integrations projects; SSRF guard (src/mitigo/netguard.js + DNS resolution check in api.server.js) on webhook and backup-destination URLs at save, test and delivery time, blocking private/loopback/link-local/reserved ranges, metadata endpoints, intranet names and credential-embedded URLs; per-isolate rate limits (invite accept, webhook/connection test+run, connectors, public endpoints); prefs size cap; nosniff/referrer headers on API JSON and at the server entry.

**Obfuscation**: scripts/obfuscate.mjs (javascript-obfuscator) runs after the production build (package.json build script) over client assets in .output/public/assets: string arrays (base64+rc4, rotated/shuffled, call-transformed), identifier mangling to hex names, split strings, number expressions, object-key transforms, unicode escapes, dead code and control-flow flattening on smaller chunks. Sourcemaps are stripped from the client output.

**Branding**: Lovable error telemetry removed (src/lib/lovable-error-reporting.ts deleted, __root no longer forwards errors), user-facing "Lovable Cloud" mentions in Privacy copy and profile replaced with neutral wording, README promo block trimmed. The generated integrations (OAuth broker, preview auth storage) are untouched per AGENTS.md - they are invisible plumbing, not branding. The floating badge on Lovable-published domains is a Lovable project setting (editor settings), not code.

**Pentest pass (this round).** Unauthenticated probes against both the dev server and the built worker bundle: /api/state, /api/me, /api/files/:id, invite accept and the CVE connectors with no token, a forged bearer token and a forged mtg_ key all rejected (401) before any data access, with no-store/nosniff/referrer headers present. Rate limiting verified live (320 hits to /api/public/projects tripped 429 after the 300/min bucket). Path traversal on the public detail route is neutralized by parameterized queries and resolves to the same 404 as a private project. Authenticated two-account attacks (IDOR, SSRF delivery) could not run in the sandbox because SUPABASE_SERVICE_ROLE_KEY is not present locally (production injects it via secrets); those paths are covered by unit tests for the access matrix, SSRF ranges and Owner-escalation guards, plus the guest-engine integration tests that mirror the same rules. Worth a manual two-account check in production: user B must not read, edit or list user A's private project, files or audit.
