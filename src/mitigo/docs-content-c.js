import { BUILTIN_ROLES, PERMS, PERM_LABELS, ROLE_DESCS } from "./roles.js";

const matrixMd = () => {
  const head = "| Permission | " + BUILTIN_ROLES.map((r) => r.name).join(" | ") + " |";
  const sep = "| --- |" + BUILTIN_ROLES.map(() => " --- ").join("|") + "|";
  const rows = PERMS.map(
    (p) =>
      "| " +
      PERM_LABELS[p] +
      " |" +
      BUILTIN_ROLES.map((r) => (r.perms.includes(p) ? " ✓ " : " - ")).join("|") +
      "|",
  );
  const desc = BUILTIN_ROLES.map((r) => `- **${r.name}** - ${ROLE_DESCS[r.name]}`).join("\n");
  return head + "\n" + sep + "\n" + rows.join("\n") + "\n\n## Role summaries\n\n" + desc;
};

export const DOCS_C = [
  {
    id: "workflow",
    title: "Workflow & lifecycle",
    topics: [
      {
        slug: "lifecycle",
        title: "The finding lifecycle",
        body: `
Every finding walks the same road. Knowing the road makes every Mitigo screen obvious.

## The main path

1. **Draft** - being written; invisible to metrics
2. **Reported** - submitted; team notified
3. **Triaged** - confirmed real, severity sanity-checked
4. **Assigned** - an owner exists
5. **In Progress** - work under way
6. **Fixed** - developer claims a fix with evidence
7. **Revalidation Requested** - someone asks for a retest, with a reason
8. **Closure Requested** - fix applied-for closure after retest rules pass
9. **Closed** - approved and done

## Side exits

Reopened (back into play), Risk Accepted (consciously not fixing), Duplicate (same issue twice), False Positive (not an issue). Each is allowed only to approver-role members and is written to history and audit.

## The report page mirrors the road

Buttons on the finding page light up only for your role and the current status - the UI is the workflow rules, rendered.
`,
      },
      {
        slug: "triage",
        title: "Triage patterns",
        body: `
Triage is the 10-minute discipline that prevents 10-week confusion. A healthy triage pass confirms five things:

## The five checks

1. **Real?** Evidence supports the claim (PoC present, not a scanner hallucination)
2. **Right severity?** CVSS sanity-checked against context and exploitation status (KEV!)
3. **Right asset?** Component/endpoint accurate so auto-assign and graph views stay truthful
4. **Duplicate?** Search the tracker - MESG numbers repeat across projects, titles repeat everywhere
5. **Complete?** Required fields present; request missing evidence via chat, not vibes

## Cadence

Daily for Critical/High SLA clocks; weekly batches are fine at low severity if your SLAs reflect them. The **Reported** column on the board is your queue - when it grows, triage throughput is the constraint, not developer throughput.

## Output

Triaged status plus an assignee (manual or auto-assign rules). Anything else is still your backlog, whatever its status says.
`,
      },
      {
        slug: "assignment",
        title: "Assignment strategies",
        body: `
Assignment decides who feels responsible. Mitigo offers three automatic strategies plus manual override:

## Strategies (Project settings → Auto-assign)

- **Asset owner** - the asset's named owner gets the finding. Best when assets have real accountable owners
- **Project Manager** - first manager becomes the holding pen. Best for small teams without asset ownership hygiene
- **Manual** - nobody; triage assigns explicitly. Best for strict intake processes

## Default assignee

A project-wide default assignee (Administration settings) catches anything the strategies miss - a safety net, not a strategy.

## Reassignment

Change the assignee from the finding page any time (assign permission required). History records “Assigned” events; notifications tell the new owner. Unassigned findings with require-assignee-before-Fixed rules cannot be marked fixed - by design.
`,
      },
      {
        slug: "fix-flow",
        title: "The fix flow & commit evidence",
        body: `
“Fixed” is a claim; Mitigo makes it a claim with paperwork.

## Marking fixed

From the finding page (change-status permission): add the **commit or PR link** and **fix notes**, press **Mark fixed**. Status moves to Fixed and the reporter is notified.

## Rules that can insist

- **Commit/PR required** - no link, no Fixed (default on)
- **Assignee required** - unassigned findings cannot be marked fixed (optional, Project settings)
- Labels in errors tell you exactly which rule refused

## After Fixed

The finding is not closed - it is awaiting retest. Request revalidation (or apply for closure if rules allow straight-through). The fix notes and commit stay attached forever, export included.
`,
      },
      {
        slug: "closure-approvals",
        title: "Closure requests & approvals",
        body: `
Closure is the only irreversible-feeling step, so Mitigo gates it three ways.

## Gate 1 - retest

With “Retest is mandatory” on, closure needs status Fixed or a passed revalidation. The server refuses otherwise with an explanatory error.

## Gate 2 - permission

Applying for closure needs change-status; approving needs approve-closure (Project Manager/Owner/Security Lead by default). Optional **prevent self-approval** stops assignees approving their own work.

## Gate 3 - explicit approval

**Apply for closure** notifies managers. **Approve closure** is a deliberate click by an approver - or **Reject** with a mandatory reason, which returns the finding to In Progress with the reason on record.

## Audit

Approvals, rejections and reasons land in the audit log and history. Closure timestamps feed time-to-fix metrics.
`,
      },
      {
        slug: "revalidation",
        title: "Requesting revalidation",
        body: `
Revalidation is the formal “please retest this” - with a reason, a note, and cooldown rules so it cannot be spammed.

## How

On the finding page: choose a **reason** (Fix is deployed, Cannot reproduce, Severity looks wrong, Closed issue needs another check), write **what the pentester should check**, optionally name the **build/environment**, and send.

Status becomes **Revalidation Requested** and the reporter is notified.

## Rules

- Who may request: any member, or developers only per project setting
- **Cooldown**: minimum days between requests (default 2) - the server enforces it
- Retesters see it in the Retest queue

## Outcomes

Passed → Fixed (ready for closure); Failed → Reopened with your evidence note attached.
`,
      },
      {
        slug: "retest-evidence",
        title: "Retest evidence standards",
        body: `
A retest verdict without evidence is an opinion. Mitigo treats it accordingly.

## Passing a retest

Record **retest evidence**: what you ran, where, against which build, and what came back. With “Retest evidence required” on (default), passing without evidence is refused by the server.

## Failing a retest

Say what still works: same PoC steps, fresh output. The finding reopens, the developer gets your note, and the history shows the loop - loops are data, not drama.

## Good evidence checklist

- Build/version and environment named
- Original PoC re-run (or its exact updated equivalent)
- Response excerpt proving the fix, not just “looks patched”
- Screenshots/video attached when behaviour is visual

## Closure link

Passed retest + evidence is what unlocks closure requests under mandatory-retest rules. Evidence quality is closure quality.
`,
      },
      {
        slug: "side-exits",
        title: "Risk accepted, duplicate, false positive",
        body: `
Not every finding ends in a code change. Side exits close findings honestly - but only approver-role members may take them.

## The three exits (+ reopen)

- **Risk Accepted** - real issue, consciously not fixing. Always pair with a reason in chat; future-you needs the context when auditors ask
- **Duplicate** - same underlying issue as another finding. Name the survivor in the chat (“duplicate of MTG-0042”) so metrics stay clean
- **False Positive** - not actually a vulnerability. Explain why; scanner noise dies here with dignity
- **Reopened** - something changed; back into play with a note

## Why gate them

Quietly risk-accepting or false-positiving findings is how trackers lie. Requiring approve-closure permission (and a reason, where the UI asks) keeps exits deliberate and auditable.

## Metrics effect

All three count as closed-or-dismissed for rates, but byStatus in Analytics keeps them distinct - use that distinction in reporting.
`,
      },
      {
        slug: "reopened",
        title: "Reopened findings",
        body: `
Reopening is not failure; it is the system working. Fixes regress, retests disagree, environments differ.

## How a finding reopens

- **Failed revalidation** - automatic, with the retester's evidence note
- **Manual reopen** - approvers can reopen any finding from its page, with a reason in the chat

## What reopening resets

Closed-at timestamps clear, SLA clocks matter again (based on original creation - check your project expectations), and the assignee/reporter are notified.

## Patterns to watch

Use the graph/timeline views: findings that bounce Fixed → Revalidation → Reopened repeatedly usually mean the fix addresses the symptom test, not the root cause. Escalate the pattern, not just the instance.
`,
      },
      {
        slug: "sla-business-days",
        title: "SLAs & business days",
        body: `
Every severity has an SLA in days (defaults: Critical 3, High 7, Medium 30, Low 90, Info 0). The clock starts at creation.

## Calendar vs business days

**Business-day SLAs** (Project settings) skip Saturdays and Sundays when computing due dates - everywhere consistently: dashboard countdowns, timeline diamonds and server escalation use the same math.

## What “overdue” means

Open findings past due show red everywhere. Closing, risk-accepting or otherwise exiting stops the clock; reopening restarts attention.

## Due dates vs SLA

Findings also carry an optional explicit **due date** (editor). SLA is the policy; due date is the plan. Both display - SLA drives escalation notices.

## Tuning

SLAs are promises. Set them from your real throughput data (Analytics → time to fix) rather than aspiration, then tighten quarterly.
`,
      },
      {
        slug: "sla-warnings",
        title: "SLA warnings, escalation & stale fixes",
        body: `
Mitigo nudges before breaches, not just after.

## Early warnings

With SLA warnings on, assignees and managers are notified when a finding comes within N days of its deadline (default 2). Once per day per finding - the server deduplicates via the SLA log.

## Breach escalation

Overdue findings notify managers and the assignee daily while breached (if escalate-overdue is on). Webhooks can receive “sla breach” events for your SIEM/chat pipeline.

## Stale-Fixed reminders

Fixed findings waiting for retest longer than the configured days (default off; set in Advanced workflow) remind reporter and assignee. This closes the most common gap: fix claimed, nobody retested, quarter ends.

## Respecting quiet hours

SLA notifications are the exception that pierces personal quiet hours - by design, since deadlines do not care about sleep schedules. Everything else waits.
`,
      },
      {
        slug: "watching-reports",
        title: "Watching a report",
        body: `
Some reports matter to more people than their reporter and assignee - a QA lead tracking a nasty regression, a client contact awaiting a fix. **Watch** adds you to that report's notifications without assigning you anything.

## Watch or unwatch, step by step

1. Open the report
2. Click **Watch** in the report actions - it switches to **Watching** and saves immediately
3. You now get an in-app notification for **new comments** and **status changes** on that report
4. Click **Watching** again to stop watching; no confirmation, no fuss

## How notifications stack up

- Your own actions never notify you, and the reporter and assignee already receive their own notifications - watchers are the extra audience, not a replacement
- Watch notifications follow the same personal settings as everything else (notification kinds, quiet hours - see the Personal settings topics)
- Watching is per person and per report; there is no project-wide watch switch
- In guest mode, watching works inside the browser workspace exactly like comments and statuses

Use watch for escalations you are advising on, findings you reported that someone else now owns, and anything going to retest where you want first sight of the verdict.
`,
      },
      {
        slug: "comment-reactions",
        title: "Reactions on comments",
        body: `
A comment thread does not always need another comment. Reactions give instant, low-noise signals under any Developer chat message.

## React, step by step

1. Open a report and find the **Developer chat**
2. Tap **+ emoji** under a comment to add your reaction, or tap an existing emoji chip to toggle yours on or off
3. Seven emojis are allowed: thumbs-up (agreed), heart (thanks), eyes (seen), party (celebrating), check mark (done or verified), cross mark (wrong or rejected), double exclamation (important, needs attention)
4. Chips show the count per emoji and highlight when **your** reaction is included; tap again to undo

## Rules

- One reaction per emoji per person (tapping toggles it on or off) - counts are people, not taps
- You need the **comment** permission on the project; reactions ride the same protections as comments
- Reactions are also available to API clients: POST to the comment react endpoint with {emoji}
- They never trigger notifications - pure signal, no inbox cost

Eyes means seen it - pair it with a comment when action is still needed. Party or check mark on the fix comment is how the thread says done without reopening chat. Cross mark says this approach is wrong before more time goes into it, and the double exclamation flags the one message in a long thread nobody should skim past. Reactions also work in guest workspaces, inside the browser.
`,
      },
    ],
  },
  {
    id: "roles",
    title: "Roles & permissions",
    topics: [
      {
        slug: "builtin-roles",
        title: "The 10 built-in roles",
        body: `
Mitigo ships ten roles. Most teams need five of them; the other five exist for specialised access patterns.

## Roster

- **Owner** - everything, including deleting reports and transferring ownership
- **Project Manager** - everything except deleting reports
- **Security Lead** - triage, approvals, rules, settings and audit; no member administration
- **Pentester** - report, retest, assign, export
- **QA / Retester** - verify fixes and record retest evidence
- **Developer** - comment and move findings to Fixed
- **DevOps** - integrations: API keys, webhooks, backup destinations
- **Auditor** - read-only plus full audit log and exports
- **Client** - follow findings, comment, export
- **Viewer** - look only

## Choosing

Start from the work: who finds, who fixes, who verifies, who approves, who watches. Assign the narrowest role that covers the job; custom roles refine further. The permission matrix page shows the exact grid.
`,
      },
      {
        slug: "permissions-explained",
        title: "The 16 permissions, one by one",
        body: `
Permissions are the atoms; roles are molecules. Every permission is named in plain verbs:

## Reading & writing

- **View project** - the prerequisite for everything
- **Create report** - file new findings (drafts are allowed to any member)
- **Edit report** - modify existing findings' content
- **Delete report** - permanent removal (Owner built-in only)

## Flow control

- **Assign** - change who owns a finding
- **Comment** - chat and upload files
- **Change status** - mark fixed, request closure/revalidation
- **Retest** - record pass/fail retest results
- **Approve closure** - approve/reject closures and take side exits

## Administration

- **Manage assets**, **Manage members**, **Manage settings**, **Manage integrations** (keys/webhooks/backups), **Edit rules**
- **Export** - downloads and backup runs
- **View audit** - the full audit log

Custom roles must include View and may combine any of the rest - the server only ever accepts these sixteen.
`,
      },
      {
        slug: "permission-matrix",
        title: "Permission matrix",
        body:
          `
Automatically generated from the shared roles module - this table can never drift from what the server enforces.

` +
          matrixMd() +
          `
`,
      },
      {
        slug: "custom-roles-create",
        title: "Creating custom roles",
        body: `
When no built-in fits (a vendor who may comment but never export, a release manager who only approves), clone and trim.

## Create one

1. **Members → Create custom role**
2. Optionally start **from a built-in role** template to inherit its permissions
3. Untick what they must not do - **View is mandatory** and cannot be removed
4. Name it clearly (“External reviewer”, “Release approver”) and save

## Assign it

The role appears in every member’s role dropdown as “Name (custom)”, and in invite role pickers.

## Design tips

- Name roles by job, not person (“Triage only” beats “Bob”)
- One role per access pattern; reuse everywhere consistency matters
- Review custom roles quarterly - permission creep is silent
`,
      },
      {
        slug: "custom-roles-edit",
        title: "Editing & deleting custom roles",
        body: `
Roles evolve; memberships should follow automatically.

## Editing

On the Members page, each custom role has an editor: rename it, retoggle permissions, save. **Renames propagate to members instantly** (they store the role name, and Mitigo updates them in the same operation). Permission changes take effect on the next request - no re-login theatrics.

## Deleting

Deletion is refused while any member still uses the role; the error tells you how many. Reassign those members to another role first, then delete.

## Safety

Because custom roles can only grant the sixteen canonical permissions, an editing mistake cannot invent new powers - worst case is a slightly wider view. Still review before saving.
`,
      },
      {
        slug: "owner-transfer",
        title: "Owner powers & transferring ownership",
        body: `
The Owner is the project's root user: full permissions, the only built-in that can **delete reports**, and the only role that can transfer ownership itself.

## Who is the Owner

The member who created the project. Their seat is the Project Manager role, so a team can invite the project's owner in as a Pentester if that fits the engagement - the delete right and the transfer control follow the **owner of record**, not the seat. Finding the Owner is easy: it is whoever created the project, until they hand it on.

## Transferring

Project settings → **Ownership**: the Owner picks a fellow member; they become Owner (full control), and the previous Owner steps back to Project Manager so nothing is stranded. The transfer is audited and the new Owner notified. From then on the new Owner holds the powers.

## Protections

- The **last owner of record** cannot be suspended, demoted or removed - transfer first
- Only the Owner sees the transfer control
- Only the Owner can invite someone as Owner, or grant the Owner role

## When to transfer

Vendor handover, lead departure, or promoting a deputy before leave. Transfer is an explicit ceremony, never a side-effect of role edits.
`,
      },
      {
        slug: "suspend-remove",
        title: "Suspend vs remove members",
        body: `
Two ways someone stops having access, with different futures.

## Suspend

Access pauses; **membership and history remain**. Suspended members cannot sign in to the project, keep appearing in history with their past work intact, and can be **Reactivated** in one click. Use for leave, rotation, investigations-in-progress.

## Remove

Membership is deleted. Past activity (comments, history, audit) stays attributed - history is never rewritten - but the person is out and must be re-invited to return.

## Guardrails

- You cannot suspend yourself (another manager must)
- The last Owner can be neither suspended, demoted nor removed

## Choosing

Temporary absence → suspend. Permanent departure → remove. Regret is cheaper with suspend.
`,
      },
      {
        slug: "readonly-roles",
        title: "Auditors & clients done right",
        body: `
Read-only access succeeds when it is genuinely useful and genuinely limited.

## Auditor

View + Export + View audit. Auditors can verify the trail, download evidence and read everything - and can change nothing. Ideal for compliance and SOC reviews.

## Client

View + Comment + Export. Clients follow findings, ask questions in chat and pull reports for their own stakeholders - without touching technical state.

## Viewer

Just View. Dashboards, trackers and finding pages; no comments, no exports. Good for executives who want live numbers.

## Patterns

- Client stakeholders: Client role beats sending PDFs around
- External auditors: Auditor with a time-boxed membership (suspend after the engagement)
- All three: export permission is the sensitive one - grant deliberately
`,
      },
      {
        slug: "permission-recipes",
        title: "Least-privilege recipes",
        body: `
Copyable starting points. Adjust names to your team.

## Small product team

PM (Project Manager), each engineer Developer, one Pentester (internal or consultant), QA/Retester for release verification.

## Agency delivering to a client

Agency: Owner/PM + Pentesters. Client side: one Client (follow + comment), one Viewer (exec). Fixes may need a client-side Developer for their engineers.

## Regulated enterprise

Owner (platform team), Security Lead for triage/approvals, Pentesters file, QA retests, Auditors read-only with audit+export. DevOps manages integrations without member rights.

## Vendor management

Custom role “Vendor-x”: View + Comment only. No export (their evidence stays in your export), no audit. Review quarterly, suspend between engagements.
`,
      },
    ],
  },
  {
    id: "project-admin",
    title: "Project administration",
    topics: [
      {
        slug: "project-basics",
        title: "Project basics & prefixes",
        body: `
Project settings start with identity: **name**, **description**, and the finding **reference prefix**.

## Prefixes

Findings are numbered per project: prefix + sequence (MTG-0001, ACME-0042). Two projects can both have a “-0001” - links always use the finding's own ID internally, so collisions in displayed refs are cosmetic only.

## Changing the prefix

2-6 letters/numbers, applied to findings created afterwards. Existing references never change - reports, exports and audit entries stay stable.

## Description use

Write audience, scope inclusions/exclusions and key contacts here. It appears in exports, so treat it as the engagement one-pager.
`,
      },
      {
        slug: "required-fields",
        title: "Required fields configuration",
        body: `
Required fields are submission gates: a report cannot be submitted (drafts exempt) until they are filled.

## Available requirements

Title, Impact, Steps to reproduce, PoC, Remediation, CVE, Endpoint, References, CVSS, Affected versions - plus any custom fields you mark required.

## Choosing wisely

Every requirement is friction against completeness. The classic bundle (title, impact, steps, PoC, remediation) makes findings actionable on arrival. Add CVE/References requirements when your workflow demands upstream linkage.

## Enforcement

The server checks at submit time and names every missing field in the error. API-key submissions obey the same gates.
`,
      },
      {
        slug: "who-can-report",
        title: "Who can report",
        body: `
**Who can report** is a project rule with two settings:

## Pentesters only

Only pentester-like roles (Pentester, Security Lead, Project Manager, Owner, or custom roles with edit-report) may submit. Everyone else can still save drafts and comment. Best for formal engagements where intake quality matters.

## Any member

Any member with create-report permission may submit. Best for internal bug-bounty-style programmes and product teams.

## Interaction with roles

The rule layers on top of permissions: a Developer custom role with create-report still cannot submit under “Pentesters only” unless it also has edit-report. Drafts always allowed - design your intake accordingly.
`,
      },
      {
        slug: "attachment-limits",
        title: "Attachment limits",
        body: `
Per-finding upload guardrails live in Project settings → Advanced:

- **Max file size (MB)** - 0 means the default 25 MB; 25 MB is the hard ceiling
- **Max files per finding** - 0 means 10; up to 50
- **Storage quota for this project (MB)** - 0 means no total cap; up to 10240

## Enforced everywhere

Editor picker, chat attach, guest mode and API uploads all honour the same limits, with errors naming the project setting or the MB left in the quota.

## Sizing guidance

The default is 25 MB per file. Screenshots are usually a few hundred KB; videos are the heavy case, so set a project quota when evidence libraries grow and lean on backup destinations for off-site copies (their 20 MB per-backup file cap is separate).

## Raising limits

Instantly effective for new uploads. Lowering does not delete existing files - it only blocks additions until counts drop.
`,
      },
      {
        slug: "integration-switches",
        title: "API key & webhook switches",
        body: `
Two project-level kill switches (Advanced settings):

## Allow project API keys

Off → every mtg_ key for this project stops authenticating immediately (403 at the gateway). Session users unaffected. The gateway also checks the switch per request, so toggling is genuinely instant.

## Allow outgoing webhooks

Off → no new webhooks can be added, and existing hooks stop receiving events. Stored hooks remain for re-enabling later.

## Why have switches

Incident response (“revoke all automation now”), client contracts (“no external calls from this engagement”), and quiet periods. Prefer switches for emergencies; delete individual keys/hooks for hygiene.
`,
      },
      {
        slug: "retention",
        title: "Retention guidance",
        body: `
**Retention days** (0 = keep everything) is guidance stamped into exports and backups - a machine-readable hint for your deletion jobs and records schedules.

## What it does not do

Mitigo does not auto-delete findings when the period passes. Deletion stays a deliberate human act (Owner-role report deletion exists for mistakes, not lifecycle).

## Using it well

Set retention from your data policy (for example 730 days for client engagements), download the Everything ZIP on schedule to your backup destination, and let your own storage lifecycle expire what you exported.

## Exports carry it

Backup JSON and export bundles include project rules verbatim - retention included - so downstream tooling can act on the project's intent without scraping prose.
`,
      },
      {
        slug: "archive-mode",
        title: "Archive mode",
        body: `
Archiving makes a project **read-only** without deleting anything.

## What freezes

Finding and asset changes (create/edit/status/files) are rejected with a clear “project is archived” error, for UI and API alike.

## What keeps working

Members and settings administration (so you can unarchive), exports, backups, audit reads. The archived banner announces state on the overview.

## Use it for

Finished engagements, superseded projects, legal-hold snapshots. Unarchiving is one save in Project settings - the archive flag lives in the same rules document as everything else.
`,
      },
      {
        slug: "project-access",
        title: "Project access & confidentiality",
        body: `
Beyond members, every project decides **who else can see it** and **how sensitive it is**. Find both in Project settings, under Access & confidentiality.

## Who can see this project

- **Members only** (default): only people invited to the project. This is the classic behaviour, unchanged.
- **Any signed-in user**: anyone with a Mitigo account can open a read-only summary. Handy for internal transparency across teams.
- **Anyone (public)**: listed in the public API (/api/public/projects) as sanitized summaries. Anonymous visitors can read it read-only via the API; no full project page is published.

## Guest access

When visibility is **Anyone (public)**, a checkbox appears: **Allow guests (no account) to view this public project**. Guests use a browser-local workspace with no Mitigo account (see the guest mode topic in Getting started). With the box ticked, guest viewers are allowed readers of the public summary; unticked - or at any stricter visibility - guests get the same not-found response as anonymous visitors. Real accounts are unaffected either way: this switch only governs the no-account audience. Changing it needs the same Change project settings permission as the rest of this card.

## Confidentiality

- **Public**: no ceiling; any visibility works.
- **Internal**: visibility is capped at signed-in users; the project can never become public (the server adjusts requests automatically).
- **Confidential**: visibility locked to Members only. The project never appears on the public page, even by accident.

## What non-members see (and never see)

Public views are summaries: finding titles, severities, statuses, types, CVE ids and dates, team names and roles, and asset names with environment and criticality. Impact, steps, proof of concept, remediation, comments, files, custom details, asset URLs and credential notes stay inside the membership boundary. Member email addresses are never shown. Private and confidential projects return the same not-found response as projects that do not exist, so their existence is not leaked.

## Who can change it

Changing who can see a project needs the **Change project settings** permission - stricter than editing workflow rules - and the change is written to the audit log. Members keep full access through their roles either way; visibility only governs people outside the project.
`,
      },
      {
        slug: "engagement-timezone",
        title: "Engagement codes & timezones",
        body: `
Two small fields with outsized usefulness in exports and audit conversations:

## Engagement / client code

Free text (ACME-2026-014) stamped via project rules into how you organise deliverables. Use your internal job numbering so exports file themselves correctly downstream.

## Project timezone

An IANA name (Asia/Kolkata, Europe/London…) validated by the server - unknown zones are rejected with an error. It frames how humans interpret timestamps in your engagement, complementing each user's own display timezone.

Both live under Project settings → Administration, alongside the default assignee and archive switch.
`,
      },
      {
        slug: "custom-fields-design",
        title: "Designing custom fields",
        body: `
Custom fields turn “we always forget to ask X” into structure. Project managers define them; the editor renders them; exports carry them.

## Types

- **Text** - short answers (“Jira ticket”, “Build number”)
- **Textarea** - longer notes
- **Number** - counts, ages, scores
- **Select** - closed choices (comma-separated options)

## Design rules

- **Label** for humans; the **key** is slug-generated from the label and never changes afterwards - rename labels freely, keys stay stable
- Mark **required** only when submission should block without it
- Up to 12 fields; delete from settings when retired (values on old findings remain readable by label mapping at definition time - plan removals)

Definitions live in Project settings → Custom report fields.
`,
      },
      {
        slug: "project-templates",
        title: "Project templates",
        body: `
Project templates extend the built-in editor templates with your stack's recurring findings.

## Creating

Project settings → Project templates: name it (“SSRF (internal)”, “GraphQL authz”), start from a built-in body, save. It appears in the editor's Template picker next to SQL injection/XSS/IDOR for everyone in the project.

## What templates prefill

Vulnerability type, CWE, OWASP, description, impact, steps, PoC, remediation skeletons - your wording, your secure-config references, your ticket links pattern.

## Maintaining

Templates are rules data (saved with the project settings button). Review them when your stack changes; stale templates teach stale habits.
`,
      },
      {
        slug: "admin-checklist",
        title: "Project admin checklist",
        body: `
A 10-minute audit for any project, quarterly:

## Identity

- Name/description current; prefix intentional
- Engagement code set; timezone correct

## People

- Members match reality; departed users removed or suspended
- Custom roles reviewed for creep; last-Owner rule understood
- Pending invites pruned or revoked

## Workflow

- Required fields still match intake quality needs
- SLA days and warnings match team throughput (check Analytics)
- Auto-assign strategy produces owners, not orphans

## Integrations & safety

- API keys inventoried; unused ones revoked; project switches as intended
- Webhooks tested; backup destination last-run is recent and OK
- Archive finished projects; retention value set intentionally
`,
      },
    ],
  },
];
