// Docs content, part A: Getting started + Reports & writing.
// Bodies are Markdown (rendered by markdown.js in DocsGuide.jsx).
// Keep bodies free of unescaped backticks/`${}` - this is a template literal.

export const DOCS_A = [
  {
    id: 'getting-started', title: 'Getting started', topics: [
      { slug: 'welcome', title: 'Welcome to Mitigo', body: `
Mitigo is a vulnerability tracker built around one idea: a finding should travel a clear, auditable path from discovery to verified closure - and every step should be enforceable by rules, not goodwill.

## What you can do here

- File rich pentest findings with Markdown, PoC evidence, CVSS scoring and attachments
- Track work in table, board, graph and timeline views
- Assign owners, set SLA deadlines, request retests and approve closures
- Enrich reports with live CVE data (OSV, CISA KEV, NVD)
- Export everything - eight formats, full audit logs, complete snapshots
- Back up to your own VPS, S3-compatible bucket or WebDAV server

## The shape of the work

Draft → Reported → Triaged → Assigned → In Progress → Fixed → Revalidation Requested → Closure Requested → Closed, with side exits for risk acceptance, duplicates and false positives. Project settings decide who may move a finding at each step.

## Start here

1. Create your first project (two minutes)
2. Invite your team
3. File your first finding
4. Export the ZIP and see what a complete handover looks like
` },
      { slug: 'creating-your-account', title: 'Creating your account', body: `
Mitigo uses passwordless sign-in. There is nothing to install and no password to choose.

## Ways to sign in

- **Google or Microsoft** - one click with your existing account
- **Email code** - we email you a one-time code; no password ever exists

## Create an account

1. Open the landing page and choose **Create an account**
2. Pick Google, Microsoft, or email code (enter your work email and confirm the code)
3. Complete the short profile setup - name, job role, organisation, timezone, skills
4. You land on your dashboard

## Notes

- Use the **same email** everywhere. A different email creates a separate account, and projects do not merge across accounts.
- You can connect additional sign-in methods later under **Settings → Connected accounts**.
- Invited by email? Sign in with that exact address, then open your invite link.
` },
      { slug: 'your-profile', title: 'Your profile', body: `
Your profile is how teammates recognise you in assignee lists, chats and the audit log.

## What is on it

- **Name** - shown everywhere; keep it recognisable (mentions use first names)
- **Job role** - a label (Pentester, Developer, Project Manager, QA, Other). Permissions come from project roles, not this field
- **Organisation** - your company or client name
- **Timezone** - used for display defaults
- **Skills** - free text (“SSRF, cloud, mobile”) that helps managers route work
- **Avatar** - PNG/JPG/GIF/WebP up to 300 KB

## Keeping it useful

Good profiles make assignment faster: a accurate job role, current skills, and a real photo or initials avatar. Update them when your focus changes.

Open **Profile** from the account menu (top-right avatar) to edit.
` },
      { slug: 'first-project', title: 'Your first project', body: `
A project is the container for everything: findings, assets, members, roles, rules and the audit log. Your first project takes about a minute.

## Create it

1. Go to **Projects**
2. Enter a name (for example the client or system under test) and a shortdescription
3. Press **Create project**

You become its **Project Manager** automatically - full control except deleting reports, which is reserved to the Owner role (transfer ownership later if you need that power).

## What gets created for you

- Default workflow rules (SLA days, required fields, retest mandatory)
- A reference prefix such as **MTG**, so findings become MTG-0001, MTG-0002…
- An editable rules page under **Project settings**

## Next steps

Add assets (the things being tested), invite the team, and file the first finding. Everything else can be tuned as you learn how your team works.
` },
      { slug: 'project-overview', title: 'Project overview tour', body: `
The project overview is the home page of a project. You reach it from **Projects → Open**, or from the project name on most screens.

## What you see

- **Open findings** - everything not yet closed or dismissed
- **SLA health** - percentage of open findings still inside their deadline
- **Members and assets** - quick counts
- **Latest findings** - newest first; click any row to open it
- An **archived banner** when the project is archived (read-only)

## Header actions

Assets, Members, Project settings, Audit log, Reports, Graph and Timeline take you straight to each workspace. The name in the header is the project - when left unlabelled, pages default to your first project.

## Tip

Pin the overview in your routine: it answers “are we healthy?” in five seconds: open count, SLA health, and the newest findings.
` },
      { slug: 'inviting-teammates', title: 'Inviting teammates', body: `
People join projects through invite links. There is no email server required - you share the link, they sign in with that email, and they land in the project.

## Invite someone

1. Open the project → **Members**
2. Enter their **email** and choose a **role** (start narrow; you can promote later)
3. **Create invite**, then **Copy** the link and send it however you normally communicate

## Important details

- Links expire in **7 days** and can be revoked any time
- The invitee must sign in with the **invited email address**
- Bulk invites accept one email per line - handy for onboarding a whole team
- Roles at invite time can be changed immediately from the Team table

See **Members & invites** for expiry, revocation and troubleshooting.
` },
      { slug: 'dashboard-tour', title: 'Dashboard & analytics tour', body: `
The dashboard aggregates every project you belong to. It answers three questions: what changed, what is late, and what is risky.

## Period switcher

Day / Week / Month / Year controls the trend windows and headline deltas.

## Headline numbers

- **Reported this period** with change vs the previous period
- **Open now**, **overdue SLA**, **closed** and closure rate
- **Average time to fix** (when anything has closed)

## Breakdowns

Trends (reported vs patched, severity donut), SLA health, findings by status, ageing buckets, top vulnerability types, busiest assets - then your assigned work, recent findings, notifications and team activity.

## Analytics page

Deeper cuts: time-to-fix by severity against SLA targets, OWASP distribution, and per-member fixed/reopened counts. The CSV export button downloads the headline dataset.
` },
      { slug: 'navigation-search', title: 'Navigation & search', body: `
## The header

Dashboard, Analytics, Reports (tracker), Projects, Settings and Docs sit in the top bar. The right side holds **Search**, your **Inbox** (with unread count), and the **account menu** (Profile, sign out).

## Search

Type in the header search box and press Enter. Results group into reports (title, type, CWE, reference), assets and people. Click to jump straight in.

## Project context

Many pages accept an optional project: without one they default to your first project. The Reports header shows the current project; use **Projects** to switch context deliberately.

## Keyboard tips

- Enter on a focused table row opens it
- In Docs, press **/** to focus search, **Esc** to clear
` },
      { slug: 'guest-mode', title: 'Guest mode (no account)', body: `
Guest mode gives you a full Mitigo workspace **without signing up**: no email, no password, and nothing leaves this browser.

## Continue as guest

On the sign-in page, choose **Continue as guest** (optionally with a display name). Mitigo creates a workspace and shows you a **guest ID** such as GUEST-AB12CD. After a short first-time profile step you land on the dashboard, and everything works as usual: projects, reports, Markdown writing, CVSS, assets, lifecycle actions, exports.

## Where the data lives

Everything is stored in this browser's **local storage** under your guest ID: projects, findings, files, comments, rules, settings and the audit log. Clearing site data, using private browsing, or switching browser or device loses the workspace - a guest ID typed into a different browser starts a fresh, empty workspace there.

## Resume, sign out, erase

- **Resume**: sign-in page, enter your guest ID, **Resume guest workspace**
- **Sign out of guest** (profile menu): keeps the data in this browser; resume any time with the ID
- **Erase guest data** (Profile - Guest workspace): permanently deletes the workspace from this browser
- **Copy guest ID**: on the Profile page, next to your workspace details

## Limits to know

- Backup destinations need a real account: payloads are built and sent server-side
- Invite links, API keys and webhooks created as a guest exist only in this browser; other people cannot join a guest workspace
- CVE lookup still works (OSV, KEV and NVD are public APIs)
- Storage is capped by your browser (roughly 5 MB), so attach large evidence sparingly and export often

Guest mode is ideal for trying Mitigo, demos and offline drafting. Create a real account when you need sync, teammates or backups.
` },
    ]
  },
  {
    id: 'reports', title: 'Reports & writing', topics: [
      { slug: 'filing-a-report', title: 'Filing a report (quick start)', body: `
## The 60-second version

1. **Reports → New report** (or the dashboard button)
2. Pick the project and **asset**, give the finding a precise title (“IDOR on invoice download”, not “Bug in invoices”)
3. Fill Description, Impact, Steps, PoC and Remediation - Markdown is welcome in most of them
4. Score it: open the CVSS calculator, or hit **Look up CVE** if there is a CVE
5. Set severity and assignee (or leave auto-assign to the project rules)
6. **Submit report** - or **Save draft** to finish later

## What happens next

Status becomes **Reported**, the team is notified, and (depending on rules) an assignee is chosen automatically. The finding page then carries the conversation, fix evidence, retests and exports.

## Required fields

Projects can require specific fields at submit time. If submission is refused, the error names the missing fields - drafts are your friend while gathering evidence.
` },
      { slug: 'markdown-headings', title: 'Markdown: headings & structure', body: `
Good structure is kindness to the reader. Mitigo renders a Markdown subset safely (raw HTML is escaped).

## Headings

Lines starting with # become headings. Use them like an outline:

- \`#\` top-level title (rarely needed - the page already has one)
- \`##\` main sections: Summary, Evidence, Impact
- \`###\` subsections inside those

## Paragraphs

Blank lines separate paragraphs. Single line breaks are treated as spaces, so wrap long sentences freely.

## A skeleton that works

\`\`\`
## Summary
What is wrong, in two sentences.

## Evidence
Steps or PoC below.

## Impact
What an attacker gains.
\`\`\`

Keep headings descriptive - they double as skimmable navigation in long reports and exports.
` },
      { slug: 'markdown-emphasis-links', title: 'Markdown: emphasis & links', body: `
## Emphasis

- **Bold** with double asterisks - for the one thing the reader must not miss
- *Italic* with single asterisks - for terms, filenames or gentle emphasis
- Inline code with backticks - for endpoints, parameters, flags and file names

## Links

Use square brackets for text and parentheses for the URL. Only http, https and mailto links render; anything else is shown as plain text, which keeps reports safe to share.

\`\`\`
See the [NVD entry](https://nvd.nist.gov/vuln/detail/CVE-2024-3094)
and the vendor advisory for details.
\`\`\`

## References section

Put durable links in the **References** field, one per line. The editor's add-link form formats common cases for you, and CVE lookup appends upstream references automatically.
` },
      { slug: 'markdown-lists', title: 'Markdown: lists & checklists', body: `
Lists are how humans scan steps. Mitigo supports bullet lists and numbered lists.

## Bullets

\`\`\`
- First observation
- Second observation, with an \`endpoint\` mentioned
- Third
\`\`\`

## Numbered steps

Numbered lists renumber automatically:

\`\`\`
1. Open the target page
2. Send the request
3. Observe the response
\`\`\`

## Tips for steps-to-reproduce

- One action per item; verbs first (“Open”, “Send”, “Observe”)
- Name the exact parameter, header or button
- End with the observable result, not your interpretation

Checklist-style lines with brackets are rendered as plain text bullets - fine for evidence notes, just do not expect tick-box interactivity.
` },
      { slug: 'markdown-code', title: 'Markdown: code & proof of concept', body: `
## Inline code

Wrap single tokens in backticks: \`grant_type\`, \`../etc/passwd\`, \`403\`. The renderer escapes anything dangerous inside.

## Fenced code blocks

Three backticks open a block; three more close it. Everything inside is shown literally:

\`\`\`
POST /api/orders HTTP/1.1
Host: example.com
Content-Type: application/json

{"id": "1001", "owner": "other-tenant"}
\`\`\`

## PoC field

The **Proof of concept** field is deliberately literal text - paste the exact request and response there. Description and Steps can use fences too, but keep the PoC field as the canonical evidence; exports preserve it verbatim.
` },
      { slug: 'markdown-tables', title: 'Markdown: tables', body: `
Pipe tables render when a header row is followed by a separator row of dashes.

## Example

\`\`\`
| Field | Value |
| --- | --- |
| Severity | High |
| Endpoint | POST /api/export |
\`\`\`

## Rules that matter

- Header, then a dashes row, then data rows - in that order
- Cells cannot contain line breaks; keep them short
- Alignment colons in the separator row are accepted and ignored

Tables shine in test matrices (“role × endpoint → result”), environment inventories and before/after comparisons. For long prose, prefer lists.
` },
      { slug: 'markdown-images-quotes', title: 'Markdown: images, quotes & rules', body: `
## Images

\`![alt text](https://…)\` embeds an image from an http(s) URL. Mitigo **attachments** are usually better: they travel inside exports and backups, while hot-linked images depend on the host staying up.

## Blockquotes

Lines starting with \`>\` become quoted blocks - handy for quoting vendor statements or log excerpts:

\`\`\`
> Vendor confirms the endpoint was unauthenticated in builds < 2.3.4.
\`\`\`

## Horizontal rules

A line of three or more dashes, asterisks or underscores separates major sections. Use sparingly; headings usually do the job better.

## Safety

Everything you type is escaped first, so HTML and scripts in findings render as inert text. JavaScript URLs in links are neutralised.
` },
      { slug: 'poc-best-practices', title: 'Proof of concept best practices', body: `
A PoC should let a stranger reproduce your finding and convince a sceptic. Treat it as evidence, not decoration.

## Include

- The **exact request** - method, path, headers that matter, body
- The **response** that proves impact (status, revealing fields)
- **Both sides** when authorisation is the issue: your account getting someone else's data
- Timestamps or build/env notes when behaviour is version-specific

## Exclude

- Live credentials or tokens (redact; describe what was redacted instead)
- Personal data of real users - use your own test accounts
- Volume: one clean request beats forty screenshots

## Format

Paste into the PoC field literally. If the request is long, trim noise headers but keep everything the server needed to act.
` },
      { slug: 'steps-to-reproduce', title: 'Steps to reproduce that work', body: `
Steps are a script another engineer can perform. Write them for a competent stranger with access to the same environment.

## A reliable shape

1. **Precondition** - account, role, build, feature flag
2. **Action** - one per item, exact values where it matters
3. **Observation** - what you saw, verbatim where possible
4. **Expected vs actual** - one crisp sentence each

## Anti-patterns

- “Hack around until it breaks” - no starting point
- Steps that only work with your browser state - name the session/role
- Screenshots without the matching request - pair them via the PoC field

## Markdown help

Numbered lists renumber themselves; keep backticks around parameter names and endpoints. If step 3 needs a payload, either inline it in a code fence or point at the PoC field.
` },
      { slug: 'impact-writing', title: 'Writing impact (technical & business)', body: `
Impact answers: **so what?** Mitigo keeps two impact boxes because the audiences differ.

## Technical impact

What an attacker gains, in system terms: data read/written, privileges reached, persistence, lateral movement. Be specific about scope (“any authenticated tenant can read any invoice”) rather than dramatic (“total compromise”).

## Business impact

What the organisation loses: regulatory exposure, fraud potential, downtime, support load, contractual penalties. This text lands in executive-facing exports - write it plainly.

## Calibration

Match words to severity. A Critical with a business impact paragraph that says “minor inconvenience” reads as inflated; align the story with the CVSS score and the technical facts.

Both boxes support Markdown - short paragraphs and bullets beat walls of text.
` },
      { slug: 'remediation-writing', title: 'Remediation that gets followed', body: `
Remediation text decides whether the fix is right or merely plausible. Write for the engineer who opens it at 9 a.m. with three other tickets.

## Include

- **Root cause**, one sentence (“object IDs were not ownership-checked”)
- **The fix pattern** - parameterised queries, output encoding, server-side authorisation check
- **Where** - files, functions or config keys when you know them
- **Verification** - exactly what the retest will try

## Avoid

- “Sanitise inputs” with no specifics
- Library names without versions or functions
- Restating the impact section

## Code snippets

Markdown code fences are welcome here. A five-line correct snippet outperforms five paragraphs of advice. Reference the project's own patterns when they exist (“mirror the check already in \`InvoicePolicy\`”).
` },
      { slug: 'attachments', title: 'Attachments & evidence files', body: `
Attach screenshots, short videos, logs and request/response dumps directly to the finding.

## Limits

- **2 MB per file** by default (projects can raise this up to 25 MB)
- **10 files per finding** by default (projects can raise to 50)
- Upload while editing or from the finding page's chat attach button

## What travels with exports

The **Everything (.zip)** download includes every attachment organised by project and finding. Single-format exports list filenames and sizes. Backup destinations can include file contents (base64, up to a 20 MB total cap per backup).

## Good hygiene

- Name files meaningfully: \`01-session-cookie-reuse.png\` beats \`screenshot.png\`
- Redact real user data and live tokens before attaching
- Keep the PoC field textual - attachments complement it, they do not replace it
` },
      { slug: 'templates-drafts', title: 'Templates & drafts', body: `
## Finding templates

Start from a built-in template (SQL injection, XSS, IDOR) or your project's own templates in the editor's **Template** picker. Templates prefill type, CWE/OWASP, description, steps, PoC and remediation skeletons - edit everything afterwards.

Projects define templates in **Project settings → Project templates**, cloned from a built-in and then tailored to your stack.

## Drafts

**Save draft** stores a work-in-progress finding that skips required-field checks. Drafts are visible to the project but excluded from metrics and most views (toggle “Include drafts” in the graph).

## When drafts are off

A project can disable drafts entirely: the button disappears and submissions must be complete. Plan evidence gathering accordingly - the error message names missing fields precisely.
` },
    ]
  }
]
