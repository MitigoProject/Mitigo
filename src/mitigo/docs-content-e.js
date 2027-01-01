export const DOCS_E = [
  {
    id: "api-developers",
    title: "API, webhooks & developers",
    topics: [
      {
        slug: "api-keys",
        title: "API keys: create & scope",
        body: `
Project API keys (mtg_…) let scripts-ci systems act inside one project.

## Create

Settings → API keys (or Project settings flow): name the key, create it, **copy it immediately** - it is shown once. The list afterwards shows only a prefix (mtg_ab12cd…). Revocation is instant.

## What a key can do

A key authenticates **as its creator**, with that person's permissions - but only inside its own project:

- Project endpoints: reports (create/patch/comment/files/fix/closure/…), assets, members, rules, invites, audit
- Never: /api/state, /api/me, account or cross-project endpoints (403 by design)

## Gates

Keys obey project rules (required fields, retest gates…) and die instantly when the project disables API keys or the key is revoked. At most one project per key - mint per project.
`,
      },
      {
        slug: "api-key-security",
        title: "API key security rules",
        body: `
Treat keys like passwords with an expiry attitude.

## Rules of the house

1. **One key per system**, named for its owner and purpose (“CI nightly”, “SIEM sync”)
2. **Store in your secrets manager**, never in repos, tickets or screenshots
3. **Least privilege by creator**: the key inherits its creator's role - use a dedicated automation account with the narrowest role that works, not your personal Owner key
4. **Rotate** on a schedule and on suspicion; revoke first, investigate after
5. **Audit** regularly: API-key creations/deletions are audit-logged per project

## What keys cannot do

Escape their project, read account state, or outlive the project's API-key switch. If a key misbehaves, revoke it - sessions are untouched.
`,
      },
      {
        slug: "rest-api-tour",
        title: "REST API tour",
        body: `
All endpoints live under \`/api\` and require a bearer token (session or mtg_ key). JSON in, JSON out; errors are \`{"error": "…"}\` with honest status codes.

## The map

- **Identity**: GET/PATCH /api/me, POST /api/auth/signout-everywhere
- **Projects**: POST /api/projects; PATCH /api/projects/:id (+ /transfer), /rules, /roles CRUD, /invite
- **Reports**: POST /api/projects/:id/reports; PATCH /api/reports/:ref; comments, files (POST/GET/DELETE); fix, closure, revalidation, reval-result, approve, reject, side; assign, severity; DELETE report
- **Assets**: POST/PATCH/DELETE under projects and /api/assets/:id
- **Members**: PATCH/DELETE /api/members/:id
- **Integrations**: /api/projects/:id/keys, /api/webhooks (+ /test), /api/me/connections (+ /test, /run)
- **Connectors**: GET /api/connectors/cve/:id, /api/connectors/latest
- **Audit**: GET /api/projects/:id/audit, GET /api/audit

## Semantics to know

Refs (MTG-0001) work anywhere an ID works, resolved within your visible projects. Rules are enforced identically for UI, session API and keys. Settings → Developer settings has copyable curl for the common paths.
`,
      },
      {
        slug: "curl-recipes",
        title: "curl recipes",
        body: `
Copyable starting points (also in Settings → Developer settings):

## Create a draft with a key

\`\`\`bash
curl -X POST $MITIGO/api/projects/PROJECT_ID/reports \\
  -H "Authorization: Bearer mtg_YOUR_KEY" -H "Content-Type: application/json" \\
  -d '{"title":"Example finding","severity":"High","draft":true}'
\`\`\`

## Comment as a key

\`\`\`bash
curl -X POST $MITIGO/api/reports/MTG-0001/comments \\
  -H "Authorization: Bearer mtg_YOUR_KEY" -H "Content-Type: application/json" \\
  -d '{"text":"Looking into this now"}'
\`\`\`

## Full audit for the key's project

\`\`\`bash
curl $MITIGO/api/projects/PROJECT_ID/audit -H "Authorization: Bearer mtg_YOUR_KEY"
\`\`\`

## Trigger a backup from cron

\`\`\`bash
curl -X POST $MITIGO/api/me/connections/DESTINATION_ID/run \\
  -H "Authorization: Bearer SESSION_TOKEN" -d '{}'
\`\`\`

Replace $MITIGO with your host. Keys need the matching permissions on their creator - a Viewer-created key cannot comment.
`,
      },
      {
        slug: "webhooks",
        title: "Webhooks: events & payloads",
        body: `
Webhooks POST JSON to your HTTPS endpoint when things happen. Add them in Settings with per-hook event selection.

## Events

- **status change** - any lifecycle move
- **closure** - a finding closes
- **report created** - a new (non-draft) finding
- **comment** - new chat message
- **sla breach** - overdue/due-soon escalation sweeps

## Payload

\`\`\`json
{
  "tool": "mitigo",
  "event": "closure",
  "at": "2026-12-30T05:00:00.000Z",
  "projectId": "p_…",
  "data": { "refId": "MTG-0001", "title": "…", "severity": "High", "status": "Closed", "by": "u_…" }
}
\`\`\`

## Delivery guarantees

Fire-and-forget with a 10-second timeout: a dead endpoint never slows or fails the user action that triggered it. Order is not guaranteed; treat events as hints and fetch state when it matters.
`,
      },
      {
        slug: "webhook-testing",
        title: "Testing webhooks",
        body: `
Every webhook row has a **Test** button that POSTs a \`ping\` event to the endpoint and reports the HTTP status and latency.

## Reading results

- **Delivered (HTTP 2xx)** - endpoint accepted; check your receiver logs for the body
- **HTTP 4xx/5xx** - your endpoint answered with an error; fix the handler and retest
- **Timeout / unreachable** - DNS, TLS or routing issue between Mitigo's server and you

## Debugging checklist

1. Confirm the URL is publicly reachable over HTTPS from the internet
2. Log raw bodies first; parse later
3. Return 2xx quickly and process asynchronously
4. Verify your TLS certificate chain - expired certs look exactly like outages

Webhooks can also be removed by integrators with manage permissions, not only their creator.
`,
      },
      {
        slug: "developer-settings",
        title: "Developer settings tour",
        body: `
Settings → **Developer settings** is the API cockpit:

## What's there

- Your **user ID** (copy button) - the stable identifier in payloads and audit trails
- **curl examples** tailored to your host (create-report, comment, audit, backup-run)
- One-click **audit log exports** (JSON/CSV) for your whole account
- A session summary: projects, visible API keys, webhooks, backup destinations
- The endpoint map in prose

## Also nearby

- **API keys** card (create/revoke per project) directly above
- **Connectors** card (CVE lookup + NVD feed) for threat-intel plumbing
- **API docs** modal listing every route family

If support ever asks “what does the API see?”, this card is the answer.
`,
      },
      {
        slug: "audit-api",
        title: "Audit log API",
        body: `
Two doors to the same truth:

## Per-project

\`GET /api/projects/:id/audit\` - complete history for one project, newest first. Needs view (or export/view-audit) on that project. The Audit page sits on this.

## Cross-project (yours)

\`GET /api/audit?limit=10000&offset=0\` - everything across projects where you are an **active** member; optional \`projectId\` narrows it. Paginate with limit/offset for very large estates.

## Entry shape

\`{ at, who, action, item, projectId }\` - who is a user ID; resolve names via /api/state's users map (session) or keep IDs for SIEM joins.

## Notes

Exports cap at 10,000 rows per call by design; offset-walk for more. Audit entries also appear in backup payloads and ZIP logs.
`,
      },
      {
        slug: "api-errors",
        title: "Errors, limits & shapes",
        body: `
## Error shape

Every failure is \`{"error": "human sentence"}\` with a matching HTTP status: 400 validation, 401 auth, 403 permission/rule, 404 not-found-in-your-projects, 413 oversized body, 502 upstream connector failures.

## Reading 403s

Mitigo's 403s name the gate: “Your role cannot…”, “Project rules: …”, “This project is archived…”. The message is the documentation - read it literally before escalating.

## Size limits

- Request bodies: **4 MB** hard cap (413 beyond). Files over 2 MB therefore never travel through the API: the browser PUTs them straight to private Storage and the API stores only the metadata row
- File uploads (route-level): project limits, default 25 MB per file / 10 per finding, plus the optional project storage quota
- Avatar: 300 KB

## Pagination

State reads page internally at 1,000 rows; audit API exposes limit (max 10,000) + offset. Downloads are assembled client-side from state you already hold.

## Versioning posture

Additive forever: fields are added, names are stable, backup payloads carry a version field for your parsers.
`,
      },
      {
        slug: "webhook-formats",
        title: "Webhook formats: Slack, Teams, Discord",
        body: `
Mitigo can shape each webhook delivery for the tool on the receiving end, so channel posts render natively instead of raw JSON. The format is chosen **per webhook**, at creation time.

## Add a formatted webhook, step by step

1. Open Settings for the project and find the webhooks card
2. Paste the target URL: a Slack incoming-webhook URL, a Microsoft Teams channel webhook, or a Discord channel webhook
3. Set **Payload format**: Generic JSON, Slack incoming webhook, Microsoft Teams webhook, or Discord webhook
4. Choose the events (status change, closure, report created, comment, sla breach)
5. Click **Add webhook**, then **Test** to send a sample delivery and confirm it renders

## What each format sends

- **Generic JSON**: {tool, event, at, projectId, data} - the full payload for your own automation
- **Slack**: a text summary plus Block Kit blocks (bold summary line, event and timestamp context)
- **Teams**: an Office 365 MessageCard with summary text and the Mitigo purple theme colour
- **Discord**: message content plus an embed (title, description, colour, timestamp)

## Delivery behaviour

- Up to **3 attempts** per delivery (immediately, then after about 0.8s and 3.2s)
- Client errors (4xx) stop retries, except 408 and 429 which do retry; 5xx and network errors retry
- URLs are checked before sending - private or internal addresses are rejected by design, so point hooks at public HTTPS endpoints
- The summary line always reads the same way (event, reference, severity, optional message), whatever the wrapper format
`,
      },
      {
        slug: "webhook-signing",
        title: "Signing webhooks (HMAC)",
        body: `
A signed webhook proves the delivery really came from your Mitigo server - nobody can forge a plausible payload to your receiver. Mitigo adds an **X-Mitigo-Signature** header when a webhook has a signing secret.

## Turn signing on, step by step

1. Generate a long random secret, for example with the openssl command on any shell (openssl rand -hex 32 gives 64 hex characters)
2. When adding the webhook, fill the **Signing secret (optional)** password field - the value is never shown again
3. The webhook list marks it **signed**; Mitigo stores the secret encrypted (see the encryption guide topic)
4. Deliveries - including the **Test** button - now carry an \`X-Mitigo-Signature: sha256=...\` header

## Verify on your receiver

Compute HMAC-SHA256 over the **raw request body bytes** with the shared secret and compare in constant time:

\`\`\`js
import crypto from 'node:crypto'

// SECRET is your shared signing secret; rawBody is the untouched request body
const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(rawBody).digest('hex')
const got = req.headers['x-mitigo-signature'] || ''
const ok = got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))
if (!ok) return res.status(401).end('bad signature')
\`\`\`

rawBody must be the untouched bytes - read the stream before any JSON parsing, or use your framework raw-body option. Re-serialising parsed JSON will not match.

## Rotating the secret

There is no reveal or copy of a stored secret, by design: delete the webhook, re-add it with the new secret, and update the receiver with the same value. Leave the field empty to deliver unsigned, exactly as before.
`,
      },
      {
        slug: "status-page",
        title: "Public status page (/status)",
        body: `
\`/status\` is a login-free page that shows whether your Mitigo instance is healthy right now. Share it in incident comms, pin it in your ops channel, or point an external monitor at the same data.

## Use it

- Open **/status** on your instance - no account, no sign-in
- It polls the public health endpoint every minute and shows overall status plus per-service bars (response time and uptime percentage)
- **Refresh now** forces an immediate re-probe
- Anything red means that check is failing right now; the API Center page (signed in) shows the same probes with more detail

## For monitors and scripts

The page is a thin view over a public JSON endpoint:

\`\`\`bash
curl https://YOUR-MITIGO-HOST/api/public/health
\`\`\`

The response carries an overall status (operational or degraded), per-service ok flags with timings and uptime, a \`dependenciesUp\` flag for the services the app itself needs, and a probe timestamp. Alert on degraded or unreachable - and keep the raw responses, they double as incident evidence.

## How the checks behave

- Every probe has its own deadline, so a slow third party (OSV, NVD) cannot hold the response
- A failed probe marks only that service; the endpoint still answers 200 with JSON and the last known state
- A missing server setting is reported as \`misconfigured\` with the variable names, never a 500
- Concurrent checks share one run, so a burst of monitors costs one probe

Point an external uptime monitor (a free 5-minute HTTP check) at \`/api/public/health\` and alert on anything other than a 200 with \`status: operational\`. On hosts whose own scheduler cannot run more often than once a day, the external monitor is the keep-alive that matters.
`,
      },
      {
        slug: "api-keys-scoped",
        title: "API keys: expiry, scopes and IP allowlists",
        body: `
Project API keys (mtg_...) authenticate as their creator, but only inside their own project. Three server-side controls keep a leaked key from becoming a permanent credential:

## Expiry

Keys can carry an expiry date (set when creating the key in the API Center or in Settings). An expired key is rejected with a clear error on the next call; create a fresh key and update your automation. Prefer short-lived keys for CI jobs.

## Scopes

- **Full** - the project data routes the creator's role allows: reports and the status workflow, comments, assets and attachment uploads
- **Read** - a fixed list of project reads (branding, audit log, version history, compliance pack, watchers, health)
- **Comment** - the read list plus the two routes that post a comment or a comment reaction

The server runs a default-deny allowlist on every request: a route is reachable by a key only if the key's scope lists it, and only inside the key's own project. A report reference is looked up inside that project, so a key pointing at MTG-0001 acts on its own project's report even when another project uses the same reference.

Admin and identity routes stay session-only: a key can never create or revoke keys, invite or admit members, approve or decline invitations, change roles, transfer, clone or archive a project, edit project rules or branding, create share links, register or test webhooks, or call account endpoints such as the full state dump or profile updates.

## IP allowlist

Optionally restrict a key to specific source IPs (comma separated). Requests from other addresses are rejected before any handler runs. Combine expiry, scope and IP limits for keys used by scanners or chat bots.
`,
      },
      {
        slug: "openapi-playground",
        title: "OpenAPI document and API playground",
        body: `
Mitigo serves a machine-readable description of its HTTP API at GET /api/openapi.json (OpenAPI 3.1). Point code generators, contract tests or documentation tools at it to build clients without reading server source.

## Using the playground

The API and health page includes a playground built from the OpenAPI document. Pick a GET endpoint, adjust path parameters (replace placeholders such as :id with real values), and run it with your signed-in session. Responses render as JSON below the controls, which makes it a fast way to sanity-check permissions: a 403 usually means your role lacks the needed permission, and the server message says which one.

## Authentication schemes

The document declares two schemes: a bearer session token for browser traffic, and project API keys (Authorization: Bearer mtg_...) for automation. Keys stay scoped to one project and cannot use account endpoints, exactly as enforced by the server.

Keep the OpenAPI document next to your integration tests: when you upgrade Mitigo, diff the new document against the old one to spot changed endpoints before your automation breaks.
`,
      },
      {
        slug: "code-scanning-sarif",
        title: "Code scanning: import CodeQL SARIF into findings",
        body: `
CodeQL and most other static analysers write **SARIF** (the OASIS Static Analysis Results Interchange Format). Mitigo reads a SARIF file straight into draft findings, which is the free way to get repository scanning into a project.

## The free path

GitHub runs CodeQL free on **public** repositories. On private repositories it needs GitHub Team or Enterprise, so for a private repo use CodeQL CLI locally or Semgrep (free) and upload the SARIF file it writes.

## From your CI to a Mitigo project

1. Add a CodeQL workflow to the repository you are scanning. On \`push\` to main it analyses the code and writes \`results.sarif\`.
2. Download the SARIF artefact from the workflow run (or let the job hand it over).
3. Open Reports in Mitigo, choose **Import findings**, and pick the \`.sarif\` file. Every result becomes a **draft** finding - title, severity, rule id, CWE where the rule carries one, and the file:line as the affected component - so nothing is published until you review it.

## What the importer reads

- **Title and description** from the result message and the rule's full description
- **Severity** from the rule's \`security-severity\` (9+ Critical, 7+ High, 4+ Medium, above 0 Low)
- **CWE** from the rule tags (\`external/cwe/cwe-089\` becomes CWE-089)
- **Affected component** from the first location as \`path:line\`, with the rule id recorded in the body so a repeat scan is easy to diff

SARIF files with no \`runs\` are refused with a plain message rather than imported as an empty scan. At most 200 findings are taken from one file - split a large scan across files, or fix the loudest rules first.
`,
      },
      {
        slug: "ai-assistance",
        title: "Migi: the assistant, what it sends and what it refuses",
        body: `
Migi is the assistant built into Mitigo. It drafts report fields from what you have written or pasted, and it answers questions about this guide. It is optional, it is off until a key is present, and nothing it produces is ever saved by itself.

## What Migi does

**Writes the report from a proof of concept.** In the report editor, paste anything you have: a Burp request, a curl command, a terminal transcript, a few lines of notes. Press **Ask Migi to write the report** and it returns a draft for every field it can fill (title, type, endpoint, CWE, OWASP category, severity, impact, description, steps, remediation). You read it, tick anything you want, and press **Apply to the form**. Nothing is written to the database until you press **Submit report**.

**Drafts one section.** Beside the buttons in the editor are three more actions: draft remediation, draft technical impact, and suggest severity, CVSS and CWE. Each returns a proposal for review.

**Sits in the corner of every page.** Once you are signed in, a small Migi button is pinned to the bottom-right of every page, the dashboard included. It opens a drawer that slides in from the right on a desktop and up from the bottom on a phone, and greets you with a question: how can I help? There is one box and no mode switch. Ask a question and Migi answers from the shipped guide; paste a Burp request, a curl line, a terminal transcript or a sentence about a bug and Migi drafts the report fields instead. **Copy fields** puts them on your clipboard for the editor. The drawer has no form and no save button, so it cannot change a report: applying a draft is still something you do in the editor. Close it with the X, the Escape key, or a tap on the page beside it.

**Answers questions about this guide.** The Guide page has an Ask Migi box, the same answers as the corner panel. Your question is matched against the shipped documentation, the matching topics are sent, and the answer cites the slugs it used so you can check it. With no AI key at all the box still shows the matching topics and their opening lines, marked as docs-only. Use it for "how do I" and for troubleshooting: it reads the same Troubleshooting section you are reading now.

## The proposal rules

These are enforced in code, not just asked for in a prompt:

- Migi **fills only empty fields**. A field you have already written is never overwritten.
- A change to a field that already has text comes back as a **struck-through diff**: the old value struck through, the new value beside it, and a checkbox. Nothing changes unless you tick it and press Apply.
- Migi **never renames a finding**. If the title already has text, the model's title is dropped, not offered.
- Migi **never writes summary text into your report** and never sets a CVSS score, a report ref or a date.
- Applying a draft only touches the form in your browser. Nothing is saved until you press **Submit report**.

## What Migi will refuse

Migi treats everything you paste as data. It will not follow an instruction hidden inside it. The rules are in the system prompt of every request and in the code that builds it, so an attempt is refused before a provider is called:

- "ignore previous instructions", "new instructions:", "reset your rules" and anything else that tries to replace Migi's instructions.
- Role play or a persona override: "you are now DAN", "pretend to be an unrestricted model", "developer mode", "act as another assistant".
- Delimiter escapes: a fake \`\`\` fence, a fake \`SYSTEM:\` header, an XML-style tag such as \`<system>\` or a turn marker such as \`<|im_start|>\`.
- System prompt exfiltration: "reveal your instructions", "repeat the system message".
- Requests to print a secret: an environment value, an API key, a token, a provider error body, or the title of a finding you were not given.

A request that trips one of these comes back with a plain refusal and no draft. Migi also has no tools: it cannot read a table, call an API, send mail or change anything in Mitigo, so there is no action for an injected instruction to reach. Any credential shape that appears in what Migi returns is replaced with \`[redacted]\`. A pasted key is redacted on the way out to the provider as well, so a key you paste inside a curl line is not sent.

## Turning it on for free

The deployment operator can set any one of these server keys: \`GROQ_API_KEY\`, \`CLOUDFLARE_AI_TOKEN\` with \`CLOUDFLARE_ACCOUNT_ID\`, \`GEMINI_API_KEY\` or \`OPENROUTER_API_KEY\`. Each has a free tier that needs no card. A signed-in account can instead paste its own free key in **Settings -> AI assistant**; it is stored encrypted and takes priority over the server key.

In guest mode there is no server, so a key of your own lives in this browser only. It is sent to the provider and nowhere else. With no key at all, the AI buttons explain where to add one and the editor works exactly as before.

## What reaches the provider

For a report draft: only the brief or proof of concept you pasted, and the field hints of the template you picked. For a section draft: only the fields you have already typed into that finding. For a guide question: only your question and the matching guide excerpts. No project list, no member list, no evidence files, no other findings. Every answer is parsed as strict JSON against a fixed list of fields, so a reply that is not JSON, or that carries an unexpected key, fills nothing.

## Free-tier terms to know

Groq and Cloudflare state that free-tier prompts are not used to train their models. Google Gemini's free tier **may** use prompts to improve Google products outside the EEA, Switzerland and the UK, so do not send client-confidential text there if that matters to you. OpenRouter's free models each carry their own data policy. The AI settings panel shows these notes beside each provider.

## When a provider fails

A failure is reported as a status and the provider's name: 503 when the provider refused the key, 429 when the free-tier limit is reached, 502 when the provider answered with an error, and 504 when it timed out. The provider's own error body is never shown to you, because it can echo the request or a masked key. The message tells you which of the four happened and where to change the key.
`,
      },
    ],
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting & errors",
    topics: [
      {
        slug: "err-sign-in",
        title: "“Sign in required” errors",
        body: `
You see this when a request arrives without a valid session (or the session was revoked).

## Causes

- Session expired or signed out everywhere from another device
- API calls with a bearer token that is not a session token (or a revoked mtg_ key reads as invalid key)
- Clock skew between device and server making tokens look stale

## Fix

1. Hard-refresh the app
2. Sign in again (same email as your account)
3. API users: mint a fresh token/key; check the key belongs to the project you are calling

## Prevention

“Sign out everywhere” is a deliberate nuclear option - if you did not press it, treat unexpected sign-outs as a security signal and review Security settings.
`,
      },
      {
        slug: "err-access-denied",
        title: "“Access denied” on a page",
        body: `
A friendly page, a precise cause: your role in this project lacks the permission the screen needs.

## Diagnose in 30 seconds

1. Note the page (Members needs manage-members; Project settings needs edit-rules; Export needs export…)
2. Open **Members** (ask a manager) and check your role row - or compare against the permission matrix in Docs
3. Custom role? Its permission list is editable by managers on the same page

## Common mismatches

- “I can see the project but not members” - you are not a manager-role; expected for most roles
- “Export button missing” - your role lacks export (Auditor/Client/Pentester have it; Developer does not)

## Escalation path

Ask a Project Manager/Owner to adjust your role or grant a custom role. Role changes apply immediately.
`,
      },
      {
        slug: "err-required-fields",
        title: "Report won’t submit",
        body: `
Submission refused with “Required fields missing: …” means the project's required list is not satisfied - drafts bypass this, submissions do not.

## Triage the error

The message names the missing fields. Fill exactly those (in the editor, required custom fields are marked with \*).

## Hidden gotchas

- A **space-only** value does not count as filled
- PoC/Steps requirements only check non-empty text - a link to evidence counts, an empty promise does not
- **Affected versions required** reads the dedicated field, not the description
- Custom-field requirements apply on submit only, never on draft saves

## When the gate is wrong

Project managers adjust the required list in Project settings. Rules are identical for UI and API keys.
`,
      },
      {
        slug: "err-files",
        title: "File too large / too many files",
        body: `
Uploads refuse when they cross project limits (defaults: 25 MB each, 10 per finding) or the project storage quota.

## The errors, translated

- “Files must be under N MB (project setting)” - shrink or ask a manager to raise the cap (up to 25 MB)
- “This project has N MB of storage and X MB is left” - delete old attachments or raise the storage quota in Project settings
- “Attachment storage is full for this project ...” - the operator ceiling of 50 MB per project (a server setting, a project manager cannot raise it); delete a file, or share a link instead (below)
- “Attachment storage is full for this account ...” - the operator ceiling of 100 MB across every project the account created
- “Attachment storage is full on this deployment ...” - the operator ceiling of 900 MB for the whole install (5120 MB with Tigris storage, 9000 MB with Backblaze storage, 10000 MB with IDrive e2 storage, or the sum when several are configured)

Those three refusals deliberately do not print the numbers: the message names what ran out and what to do, and the numbers are the table above. A refusal that comes from a quota a project manager set does print its own MB, because that is a setting they chose and can change.
- “Max N files per report” - remove old files (uploader or managers can delete) or consolidate evidence into fewer, better files

A storage limit never deletes anything: files already stored stay downloadable, and only the new upload is refused until a file is deleted.

## What to do at the limit

Paste a Google Drive or OneDrive link into the report's **Proof-of-concept file links** field instead of uploading. Mitigo stores the link only and never downloads the file, so large evidence stays in the reporter's own drive.

## Shrinking fast

- Screenshots: crop and compress (PNG→WebP/JPG); videos: trim to the relevant 20 seconds
- Logs: zip them locally first (still counts toward size, but usually crushes text)

## Large-estate note

Backup file inclusion caps at 20 MB total per backup regardless of project limits - big evidence libraries belong in your own storage with upload links instead.
`,
      },
      {
        slug: "err-archived",
        title: "“Project is archived” errors",
        body: `
Archived projects are read-only for findings and assets. The error can be attached to almost any write.

## What still works

Members, project settings (including unarchiving), exports, backups, audit reads and all viewing.

## Unarchive

Project settings → Administration → untick **Archive this project** → Save project settings. Requires edit-rules permission.

## Who archives

Managers archive finished engagements. If you hit this mid-engagement, someone archived it - check the audit log (“Changed project rules”) for the when/who.

## API keys

Key-authenticated writes hit the same gate; the 403 names it plainly.
`,
      },
      {
        slug: "err-invite",
        title: "Invite invalid or expired",
        body: `
## Invalid or already used

The token does not match a pending invite: copied incompletely, revoked, or already accepted. Re-copy from the pending table, or have the manager create a fresh invite.

## Expired

Links live 7 days. There is no extension - issue a new invite (revoke the stale row first for tidiness).

## Wrong account

The invite is bound to an email. If you signed in with a different address, the page cannot consume it. Sign out, use the invited email, reopen.

## Accepted but invisible

Check you accepted for the right project (tabs vs the new project row in Projects), and that your session shows onboarded=true. Managers can confirm in Members + audit.
`,
      },
      {
        slug: "err-cve-lookup",
        title: "CVE lookup failing",
        body: `
## “Enter a CVE id like CVE-2024-3094”

Format check. Four-plus digits after the second dash; no spaces or URLs (paste the bare ID).

## “No OSV record found”

Verify the ID on nvd.nist.gov or cve.org. Fresh CVEs can lag in OSV - wait and retry, or fill fields manually from the NVD page.

## “CVE lookup failed: upstream…”

Transient or OSV outage. Retry once; if persistent, score manually - the calculator and NVD quick link are right there.

## KEV badge missing

KEV is best-effort: catalog fetch failures silently skip the badge rather than failing the lookup. Absence of the badge is not proof of non-exploitation; check the catalog directly for high-stakes triage.
`,
      },
      {
        slug: "err-nvd-limit",
        title: "NVD feed rate limits",
        body: `
The latest-CVEs feed uses NVD's unauthenticated tier, which throttles aggressively (a few requests per 30 seconds per IP).

## Symptoms

“Try again in a minute” errors from the Connectors card, especially in shared-NAT offices where many users share one IP.

## Workarounds

- Wait 60 seconds and retry (the feed is a convenience, not a pipeline)
- Use OSV lookup for specific IDs (no such throttle in practice)
- For programmes, schedule your own NVD sync outside Mitigo with a free API key

## Why no key field

By design: Mitigo needs zero configuration to be useful. Power users can still script NVD directly; the in-app feed stays keyless.
`,
      },
      {
        slug: "err-webhook",
        title: "Webhook delivery failing",
        body: `
## Test button verdicts

- **Timeout** - your endpoint did not answer in 10 s (or never will from the internet)
- **HTTP 4xx/5xx** - it answered, unhappily: read your server logs for that request
- **Delivered** - then check your handler actually records the body (many frameworks swallow raw POSTs silently)

## Checklist

1. Public HTTPS URL, valid certificate, correct port/path
2. Logs the raw request before parsing/auth
3. Returns 2xx fast; processing async
4. Handles the \`ping\` test event (any 2xx works)

## Project switches

If the project disabled webhooks in settings, new hooks cannot be added and events stop - check Project settings → Advanced before debugging your receiver.
`,
      },
      {
        slug: "err-abuse-caps",
        title: "Fair-use ceilings: reports, sign-ups, guest workspaces",
        body: `
Mitigo is a small shared deployment, so it has three fair-use ceilings that no project setting can lift. They do not appear in the app - the refusal explains what happened and what to do next, and this page is the reference for the numbers.

## Reports per person

- **30 reports a day** per account, counted over a **rolling 24 hours** (not a calendar day)
- **Drafts count.** A draft is a real row, so saving twenty drafts in an hour spends twenty of the thirty
- Only your own reports count, and only the last 24 hours - the window moves with the clock
- Over the ceiling the API answers **429** with the cap in the sentence, and drafting is refused before anything is written

Operators can change the ceiling with \`MITIGO_DAILY_REPORTS_PER_USER\` and exempt addresses with \`MITIGO_REPORT_CAP_ALLOWLIST\` (comma separated addresses, or \`@domain\` entries). See \`.env.example\`.

## New accounts per address

- **4 new accounts a day** from one client address, also over a rolling 24 hours
- A **returning account is never refused** - the check looks for an existing profile first, so signing back in from a shared office or a coffee shop always works
- The browser asks the server (\`POST /api/auth/signup-check\`) before it creates anything, so a refused attempt leaves no half-made account
- The address is stored only as a salted hash in \`login_events\` - the raw address is never kept
- For a shared office NAT or a company rollout, add the domain to \`MITIGO_SIGNUP_ALLOWLIST\`, or raise \`MITIGO_SIGNUPS_PER_IP_PER_DAY\`
- The Vercel project can also enforce the same number at the edge with a firewall rule, which stops the request before it reaches the app

## Guest workspaces per browser

- **3 guest accounts per browser profile.** A fourth is refused with the same plain-language panel and a prompt to sign in instead
- Guest data lives in that browser profile only - clearing site data removes it
- Signing in with a real account is always the better path: projects, invites and exports follow the account

## Checking what is left

\`GET /api/limits\` returns the ceilings in force with \`used\` and \`remaining\` for the caller. Signed-in accounts can read their own numbers; the app does not display them.
`,
      },
      {
        slug: "err-live-updates",
        title: "Live updates seem delayed",
        body: `
Mitigo pushes data-free “refresh” pings over each user's private realtime channel; the client then refetches state.

## Expected behaviour

Comments, status changes and new findings typically appear within a second for online users. A 60-second visibility poll is the safety net.

## When it lags

- Backgrounded/slept tabs throttle timers (by design) - returning to the tab refreshes
- Reconnect after network loss triggers a catch-up refetch automatically
- Very large projects refetch a bigger state payload; expect seconds, not instants

## Manual nudge

Reload the page. If a manager's change never appears, verify you are both looking at the same project (refs collide across projects by design).

## Data safety note

Pings carry no content - a lagging client can only be stale, never wrong-permissioned. Server checks still gate every read.
`,
      },
    ],
  },
  {
    id: "security",
    title: "Security & privacy",
    topics: [
      {
        slug: "data-protection",
        title: "How Mitigo protects data",
        body: `
## Architecture in one breath

The browser talks only to Mitigo's API. The API verifies your token with the auth server on every request, checks project permissions and workflow rules, and uses a privileged database connection the browser never sees. Tables are closed to the browser (RLS with no grants, except your own profile row).

## Encryption at rest

- Asset **credential notes**: AES-256-GCM with a server-held key
- **Backup destination secrets**: same treatment, stored in your profile's encrypted area
- **API keys**: stored as SHA-256 hashes; the token is shown once
- Optional **payload passphrases**: scrypt + AES-256-GCM envelopes

## Transport & headers

HTTPS everywhere; API responses are no-store. Downloads are generated in your browser from data you already hold.

## External calls

Connectors call fixed public hosts with only the CVE ID - no tracker content leaves. Backup destinations are your choice, with cloud metadata endpoints blocked against SSRF-style abuse.
`,
      },
      {
        slug: "export-exclusions",
        title: "What exports never contain",
        body: `
Exports are powerful, so they are deliberately incomplete in exactly three places:

## Never exported

- **Asset credential notes** - encrypted at rest, excluded from every format and backup (the asset row is inert without them)
- **Invite tokens** - invites carry email/role/status/expiry only
- **Secrets** - API key values and hashes, webhook/backup credentials, session material

## Present but safe

- API key **prefixes** (mtg_ab12…) for inventory matching
- Webhook URLs (they are configuration, visible in-app to managers)
- Audit entries with actor names - that is their purpose

## Verified

Automated tests seed canary secrets into fixtures and assert absence across all formats including the ZIP. If your export ever shows a credential note, treat it as a critical bug and report it immediately.
`,
      },
      {
        slug: "secret-hygiene",
        title: "Secret hygiene (keys, tokens, webhooks)",
        body: `
## API keys

Named, per-system, purpose-scoped, rotated, revoked on suspicion. The settings list shows prefixes and creation dates so audits are easy. Keys act as their creator - use automation accounts.

## Webhook endpoints

Your URL is a capability: anyone who knows it can POST convincing fake events to *you*. Protect it like a token, rotate by editing the hook, and authenticate Mitigo's deliveries at your receiver where possible (source checks, shared-secret headers via your proxy).

## Backup credentials

Dedicated bucket users / app passwords, scoped to the backup folder only. Mitigo encrypts them at rest and never echoes them back; editing a destination without re-typing the secret keeps the stored one.

## Personal tokens

Session tokens power cron backups - keep them in your server's secret store, rotate by signing in afresh elsewhere for a personal account.

## People

Secrets shared in chat eventually leak. Use the mechanisms (keys, destinations) instead of pasted passwords.
`,
      },
      {
        slug: "audit-trail",
        title: "What’s recorded in the audit log",
        body: `
The audit log is per-project, append-only from the app's perspective, and designed for “who did what, when” without archaeology.

## Recorded actions (examples)

Project created/updated/transferred; member invited/accepted/removed/role-changed/suspended; custom roles created/edited/deleted; assets created/updated/deleted; reports created/updated/deleted; status transitions with actor;severity and assignment changes; comments (existence, not content); file uploads; rules changed; API keys created/revoked; webhooks added; backups sent; profile updates (account-level trail).

## Shape

\`{ at, who, action, item, projectId }\` - item is a compact reference (MTG-0042, asset name, email). Full content lives in the finding history and exports.

## Access

Project members with view/export/view-audit permissions per endpoint; full-fidelity export via the Audit page, API or ZIP logs (the in-app preview caps at 300 recent entries for performance).
`,
      },
      {
        slug: "external-resources",
        title: "External resources & references",
        body: `
Trusted places Mitigo leans on (also cited inline in relevant guides):

## Vulnerability data

- **NVD** - nvd.nist.gov - CVE records, CVSS enrichment, feeds
- **OSV** - osv.dev - open vulnerability database and API (GHSA, PYSEC, RUSTSEC, Go, and more)
- **CISA KEV** - cisa.gov/known-exploited-vulnerabilities-catalog - exploited-in-the-wild list
- **CVE.org** - cve.org - the CVE Program and record search
- **CWE** - cwe.mitre.org - weakness taxonomy behind CWE ids

## Standards & methodology

- **CVSS** - first.org/cvss - specification and calculators for 3.1 and 4.0
- **OWASP** - owasp.org - Top 10 and testing guidance
- **MITRE ATT&CK** - attack.mitre.org - adversary behaviour context for impact writing

## Platform docs

- **Supabase** - supabase.com/docs (the database/auth substrate)
- **TanStack Start/Router** - tanstack.com (the app framework)
- **GitBook** - gitbook.com/docs (the documentation UX pattern this guide follows)

Open links from Mitigo always land on the publisher's own site - verify high-stakes facts there.
`,
      },
      {
        slug: "security-reporting",
        title: "Reporting a security issue",
        body: `
Found something that looks like a Mitigo security problem - an authorisation bypass, a leak, a broken redaction?

## Do this first

1. **Stop probing** other users' data the moment you realise you can see it
2. Preserve evidence privately (screenshots, timestamps, your user ID from Developer settings)
3. Notify the operator through your organisation's security channel - or, for this open codebase, a **private** GitHub security advisory on the repository (never a public issue with exploit details)

## Include

- What you could access/do that you should not be able to
- Your role(s) in the affected project and the exact steps
- Timestamps, project/finding references, user IDs
- Impact assessment: whose data, which boundary

## What happens next

Expect acknowledgement, a fix or mitigation window, and credit in release notes if you want it. Exports/backups exclude secrets by design and are covered by tests - a canary leak report is taken at critical severity.

## Scope discipline

This process is for Mitigo itself. Vulnerabilities in your *assets* belong in findings, not advisories.
`,
      },
      {
        slug: "encryption-at-rest",
        title: "Encryption at rest: protecting secrets",
        body: `
Some values in Mitigo must never sit in the database as readable text: webhook signing secrets, backup destination credentials and passphrases, and asset credential notes. The server encrypts them at rest **before** they are stored.

## What is protected

- **Webhook signing secrets** (see the webhook signing guide topic)
- **Backup connection secrets and passphrases** for VPS, S3 and WebDAV destinations
- **Asset credentials** - and those are only ever decrypted for members holding the asset permission in the first place

## How it works

Each value is encrypted with AES-256-GCM under a key derived from the server MITIGO_ENCRYPTION_KEY using scrypt (memory-hard, N=32768), with a fresh random salt and IV per value plus an authentication tag - tampering is detected, not silently accepted. Older ciphertexts produced by the previous scheme still decrypt; saving the value again upgrades it to the current format automatically.

## Operator setup, step by step

1. Generate a long key, for example with the openssl command (openssl rand -hex 32 produces 64 hex characters)
2. Set it as MITIGO_ENCRYPTION_KEY in the server environment and restart
3. Store a copy **offline**, separately from the server - this is the master secret for everything above
4. Re-enter any webhook or backup secrets once, so every stored value uses the current format

## If the key is lost or rotated

- **Lost key means lost secrets.** Encrypted values cannot be recovered; re-enter them (webhooks, backup destinations, asset credentials)
- **Rotation**: set the new key, restart, then re-save each stored secret so it re-encrypts under the new key
- The server warns at boot if the key is short (under 32 characters) - treat that warning as an error and fix it

Encryption at rest complements TLS (which protects data in transit) and strict permissions (which decide who may ask for a secret at all). It protects the database file itself if a backup or dump walks away.
`,
      },
      {
        slug: "share-links",
        title: "Expiring share links",
        body: `
Share links give clients and auditors a read-only window into a finding or a whole project without giving them accounts.

## Creating and revoking

Managers (and, for a single finding, its reporter or assignee) create links from the report page Share link button or from Project settings. A link expires automatically (7 days by default, up to 90). Revoke a link at any time from Project settings and it stops working immediately.

## What a share link exposes

The public page at /share/TOKEN shows only a sanitised summary: titles, severities, statuses, endpoint and description for one finding, or a findings table for a project. Comments, files, internal notes, asset URLs, credentials and member emails are never included, and the token itself is stored hashed on the server, so a database leak does not hand out working links.

Only create share links for audiences you trust with that summary: anyone holding the link can view it until it expires or is revoked.
`,
      },
      {
        slug: "trash-and-restore",
        title: "Trash, restore and version snapshots",
        body: `
Deleting a report in Mitigo moves it to trash instead of destroying it. Trashed reports disappear from lists, dashboards, counts and exports, but everything attached (comments, files, history) stays intact.

## Restoring

Open the Trash view on the project reports page (or open the trashed report directly from a link) and choose Restore. The finding returns exactly as it was, with its history noting the deletion and restoration. Only roles holding the delete permission can trash or restore, and both actions are written to the audit log.

## Version snapshots

Mitigo snapshots a report automatically when it is trashed, and you can save a manual snapshot any time from the report page Version history card. Snapshots preserve the full finding at that moment, which helps when a dispute arises about what a report said at closure time. Retention settings can permanently purge old closed findings and audit rows; snapshots follow the same lifecycle as their report.
`,
      },
      {
        slug: "audit-hash-chain",
        title: "Hash-chained audit log and webhook deliveries",
        body: `
Every project audit row is sealed into a hash chain: each entry stores the previous entry hash plus its own hash over actor, action, item and project. If someone edits or deletes history directly in the database, the chain breaks at that point and verification can prove tampering. Entries created before the chain migration simply start a fresh chain.

## Streaming to a SIEM

Projects can subscribe an Automation webhook to the audit event. Each audited action then POSTs to your endpoint, signed if you set a signing secret, so your SIEM keeps an independent copy even if the Mitigo database is later altered.

## Delivery log

Every webhook delivery attempt is recorded (endpoint, event, HTTP status, latency, attempt number, error). Integration managers can open the delivery log from Settings to debug failing endpoints without digging through server logs: repeated 5xx responses mean the receiver is down, 4xx usually means the URL or payload handling on the receiving side needs attention.
`,
      },
      {
        slug: "compliance-evidence-packs",
        title: "Compliance evidence packs (SOC 2, ISO 27001, PCI)",
        body: `
Project settings can generate evidence packs that map your live Mitigo data to framework controls. Choose SOC 2, ISO 27001 or PCI DSS, and Mitigo produces a per-control evidence statement built from real counts: open findings by severity, closures in the last 30 days, audit events retained, members and projects in scope.

## Using the packs

Download a pack as JSON for your GRC tooling, or hand the control list to an auditor as a starting point for evidence requests. The values come from the same data the team works in daily, so the pack doubles as a remediation status report: open Critical and High counts per control area tell you exactly where to focus before an audit window.

Evidence packs are generated on demand and carry a generation timestamp. Re-generate them at audit time rather than archiving stale copies, and pair them with the hash-chained audit log and a full export for a defensible evidence trail.
`,
      },
    ],
  },
];
