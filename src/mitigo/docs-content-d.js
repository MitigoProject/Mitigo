export const DOCS_D = [
  {
    id: "members",
    title: "Members & invites",
    topics: [
      {
        slug: "invite-single",
        title: "Inviting one person",
        body: `
## The flow

1. Project → **Members**
2. Enter the **email** they will sign in with, choose a **role** (start narrow)
3. **Create invite** → **Copy** the link → send it your preferred way

## Rules

- The invite is bound to that email: signing in with a different address will not consume it
- Links live **7 days**
- The invitee signs up/signs in, opens the link, and lands in the project as an active member
- Managers are notified when invites are accepted

## Roles at invite time

Pick the ended-up role directly; it can be changed instantly afterwards from the Team table. Unsure? Invite as Viewer and promote after first sign-in.
`,
      },
      {
        slug: "invite-bulk",
        title: "Inviting everyone at once",
        body: `
Onboarding a team member-by-member is nobody's joy. Bulk invites fix that.

## How

On the Members page, paste **one email per line** into the bulk box (commas and spaces also separate), keep the shared role selector set, and press **Invite everyone in the box**.

## What happens

- Each valid, de-duplicated address gets its own invite and link
- Pending invites appear in the table below with copy/revoke actions - distribute links from there
- Invalid lines are ignored; double-check the pending list before sharing

## Tips

- Bulk-invite with the **narrowest shared role**, then adjust individuals
- Split cohorts by role (developers in one batch, viewers in another) rather than fixing stragglers later
`,
      },
      {
        slug: "invite-links",
        title: "Invite links, expiry & revocation",
        body: `
## Anatomy

Links look like \`https://your-host/invite/TOKEN\` - unguessable, single-purpose, and tied to one email and one project role.

## Expiry

Seven days from creation. Expired links fail with a clear message; just create a fresh invite. The pending table shows expiry dates.

## Revocation

**Revoke** on a pending invite kills the link instantly and writes an audit entry. Use it for typos, departed contacts and mistaken roles - no need to wait out the week.

## Sharing safely

Anyone holding the link still must sign in with the invited email, so leakage risk is bounded - but treat links as credentials anyway and share narrowly.

## Join links

When **How people join** is set to **Anyone with the join link**, a manager can create a link that is not tied to an email. Opening it while signed in joins the project immediately with the role the link was made for. Each join link works once and expires after 30 days; revoke it from the pending table like any other invite.
`,
      },
      {
        slug: "accepting-invite",
        title: "Accepting an invite",
        body: `
Invited to a project? Here is your two-minute path in.

## Steps

1. Open the invite link you received
2. **Sign in** with the exact email the invite was sent to (Google, Microsoft or email code)
3. On the invite page, confirm **Accept invite** - you join as the stated role
4. You land on the project overview; your name appears in the Team table

## If something is off

- **“Invalid or already used”** - the link was consumed or revoked; ask for a fresh one
- **“Expired”** - past 7 days; request a new invite
- **Wrong email signed in** - sign out and return with the invited address

## After joining

Set your profile (name, role label, skills) so assignees and mentions work well, then check your Settings for notification preferences.
`,
      },

      {
        slug: "join-policy",
        title: "How people join a project",
        body: `
A project manager decides how new people get in. The setting lives in **Project settings** under **Access & confidentiality**, on the **How people join** dropdown, and it is stored per project.

## The three choices

**Invite only** (the default) - a manager sends an email invite. Nobody can add themselves to the project. Email invites still work under every policy.

**Anyone with the join link** - a manager creates a join link from the Members page. Anyone signed in who opens it joins at once, with the role the link was made for. Each link works once and expires after 30 days.

**Request to join** - signed-in people can ask to join from the project page. The request lands in **Join requests** on the Members page and grants nothing until a manager with the members permission approves it. Rejected or approved, the request leaves the queue and the decision is written to the audit log.

## Who can change it

Members whose role includes **Change project settings**. Switching back to invite only turns off every existing join link at once - they fail with a clear message instead of joining.

## Working with several accounts in one browser

Guest workspaces can be stacked: from the sign-in page, add another guest account, then switch between them from the list. Each guest account is a separate member, so one guest account can invite and the other can accept, exactly like two people on two machines.
`,
      },
      {
        slug: "member-statuses",
        title: "Member statuses",
        body: `
Members are either **Active** or **Suspended** - and the difference is reversibility.

## Active

Full access per their role. Shown in assignee pickers, member counts and notifications.

## Suspended

Membership retained, access paused:

- Cannot sign in to the project (the rest of Mitigo is unaffected)
- History, comments and audit attribution stay intact
- Disappears from New assignee conveniences while suspended
- **Reactivate** restores everything instantly

## Removed (not a status)

Removal deletes the membership row entirely; past work remains attributed in history and audit. Return requires a fresh invite.

## Guardrails

You cannot suspend yourself, and the last active Owner cannot be suspended, demoted or removed.
`,
      },
      {
        slug: "invite-troubleshooting",
        title: "Invite troubleshooting",
        body: `
## “This invite is invalid or already used”

The token is wrong, was revoked, or was already accepted. Copy the link again from the pending table, or revoke and re-create.

## “This invite has expired”

Links live 7 days. Create a fresh invite - there is no renewal button, by design.

## I signed in but nothing happened

You probably used a different email than the invite's. Sign out, sign in with the invited address, reopen the link.

## The link works but joins the wrong project

Tokens are project-bound; double-check you copied the row for the intended project when juggling several.

## Managers got no notification

Acceptance notifies project managers; check the Inbox. Audit log also records “Accepted invite”.

## Still stuck

Revoke the old invite, create a new one, and watch the pending table expiry - 90% of cases end there.
`,
      },
    ],
  },
  {
    id: "settings",
    title: "Personal settings",
    topics: [
      {
        slug: "profile-avatar",
        title: "Profile & avatar",
        body: `
Your profile (account menu → **Profile**) is your name tag across projects.

## Fields

- **Name** - used in assignees, mentions (@first-name works) and audit “who”
- **Job role** - a label only; permissions come from project roles
- **Organisation** - employer/client name shown in exports
- **Timezone** - display default for your timestamps
- **Skills** - helps managers route findings (“mobile, GraphQL”)

## Avatar

PNG, JPG, GIF or WebP up to **300 KB**. It appears in the header, member lists and chat. Upload from the Profile page; removing is not offered because initials avatars render automatically when none exists.

## Save

One **Save profile** button writes everything; teammates see updates immediately.
`,
      },
      {
        slug: "notification-kinds",
        title: "Notification kinds",
        body: `
Notifications are created server-side and filtered by your preferences **before** creation - toggles off means the entries never exist, not merely hidden.

## Kinds

- **In-app** - master switch for the Inbox
- **Mentions** - someone @-mentioned your first name in a comment
- **Assignments** - a finding was assigned to you
- **Status changes** - movement on findings you reported or own
- **SLA warnings** - due-soon and overdue alerts

## Where they appear

The header **Inbox** badge counts unread; the Notifications page lists everything with read state. Clicking a notification marks it read and opens the finding.

## Defaults

Everything on. Tune down the noisy kinds rather than the master switch - mentions and assignments are usually worth keeping.
`,
      },
      {
        slug: "quiet-hours",
        title: "Quiet hours",
        body: `
Quiet hours hold non-urgent notifications during your off-hours window.

## How it works

Set a start/end (overnight windows wrapping midnight are supported, like 22:00-07:00). During the window:

- **Held**: mentions, assignments, status changes, comments
- **Still delivered**: SLA warnings - deadlines pierce quiet hours deliberately

After the window, new notifications arrive normally (held ones are not back-delivered; check the Inbox for the project's own activity).

## Enforcement

Server-side, using the server clock - toggle state is evaluated when notifications are created, so behaviour is identical across devices and API flows.
`,
      },
      {
        slug: "appearance",
        title: "Density & date formats",
        body: `
Two display preferences that follow you across devices (for accent colour, font family and text size, see the Appearance, cookies & legal section):

## Density

**Comfortable** (default spacing) or **Compact** (tighter cards, tables and inputs). Compact is popular on laptops with long tables; comfortable wins on touch.

## Date format

- **Regional** - 31 Dec 2026 style
- **ISO** - 2026-12-31 (sortable, unambiguous; export-friendly)
- **US** - 12/31/2026

## Theme lives separately

Dark/Light/System is in Settings → Appearance and syncs like density. Styled variables keep every report artefact readable in both themes.
`,
      },
      {
        slug: "landing-defaults",
        title: "Landing page & tracker defaults",
        body: `
Decide where you arrive and what you see first:

## Landing page

After sign-in, “/” can redirect once per session to your choice: **Dashboard**, **Reports tracker**, or **Projects**. Set under Settings → Appearance and defaults.

## Tracker default view

Opening a project's Reports can land you on Table, Board, Graph or Timeline - once per session per project, then it respects your manual navigation.

## Why once-per-session

Preferences should guide, not trap. After the first redirect, the back button and links behave normally.

## Pairings

Fast triage: Dashboard landing + Table tracker. Reviews: Reports landing + Graph. Deadline audits: Dashboard + Timeline.
`,
      },
      {
        slug: "default-severity",
        title: "Default severity",
        body: `
New findings start at your preferred severity (default Medium), set in **Settings → Appearance and defaults**.

## Scope

Applies to the editor's initial severity for new reports only. It does not change existing findings, template presets (templates set their own), or server-side severity-from-CVSS derivation when a project enables it.

## Why bother

If your queue is mostly Highs, starting there saves a click per finding. If you file mostly informational hardening notes, start at Info and only escalate deliberately.

## Overriding

The editor severity selector always wins for that report. CVE lookup may also set severity from the computed CVSS band when your project derives severity from score.
`,
      },
      {
        slug: "connected-accounts",
        title: "Connected accounts & sessions",
        body: `
Settings shows your sign-in posture at a glance.

## Connected accounts

See which identity providers are linked to your account (Google, Microsoft, email). Connect additional methods with the same email address - a different email signs you into a **separate** account.

## This device

The Security card names the current browser/OS, shows last sign-in time, and offers per-device sign-out.

## Why it matters

Shared workstations and lost laptops: knowing which sessions exist, and being able to kill them, is table-stakes hygiene.
`,
      },
      {
        slug: "sign-out-everywhere",
        title: "Signing out everywhere",
        body: `
**Sign out everywhere** revokes every session for your account, on every device, immediately.

## When to use it

- Lost or stolen device
- Suspected account compromise
- Handing back a shared workstation mid-session

## What happens

1. The server revokes all refresh tokens (global sign-out)
2. You are returned to the sign-in page
3. Every device must sign in afresh - projects and data are untouched

## Granularity

Per-device sign-out (Security card → “Sign out this device”) only ends the current browser session. Choose based on blast radius.
`,
      },
      {
        slug: "settings-sections",
        title: "Settings, one section at a time",
        body: `
Settings is grouped, not one long scroll. A strip of section buttons sits under the page title, and picking one swaps the panel below it.

## The sections

- **Personal** - profile, appearance, notification preferences, home project
- **Account** - sign-in methods, connected accounts, sessions, sign out everywhere
- **Storage** - how much space this deployment has left and what is using it
- **Integrations** - connectors, webhooks, API keys
- **Data** - exports, backups, retention
- **System** - deployment diagnostics and health

## It remembers your pick

The open section is part of the address (\`/settings?tab=storage\`), so a reload, a bookmark or a link in a chat lands on the same section. With no address it opens the section you last used in this browser.

## Project settings and the docs page

**Project settings** uses the same strip: Basics & access, Workflow & SLA, Branding & digests, Advanced rules, Share links. Every field is still there, just one click from the top instead of a long scroll past thirteen cards.

Saving still saves the whole page - pick any section, change what you came for, press **Save project settings**.
`,
      },
      {
        slug: "home-project",
        title: "Home project: where sign-in lands",
        body: `
By default every sign-in lands on the Dashboard. If you live in one project, point Mitigo at it and skip the click.

## Set it, step by step

1. Open **Settings**
2. Set **On sign-in, open** to your project (or back to the dashboard default)
3. It saves immediately - no save button needed
4. Sign out and back in (email, OAuth or magic link): you land on that project Overview

## The fine print

- A **specific link wins**: opening an email notification, an invite or a shared URL still takes you to that exact page, home project or not
- **Fallbacks are safe**: if the project was deleted, archived for you, or you lost access, sign-in falls back to the Dashboard instead of erroring
- It is a personal preference - teammates each land where they work best
- Guest mode keeps the same preference inside the browser workspace
`,
      },
    ],
  },
  {
    id: "exports-backups",
    title: "Exports & backups",
    topics: [
      {
        slug: "storage-and-quotas",
        title: "Storage, quotas & your own cloud",
        body: `
Settings → **Storage** shows what every project is using, as a folder per project you can open to see each finding's files and sizes.

## Reading the Storage card

- One row per project with a **usage bar** against its quota
- The header totals: used across projects, project count, projects with a quota
- Click a folder to list its findings and attachments
- Per-file limit and project quota are printed under each folder
- When the deployment is full, an amber note says so and points at the link option instead

The operator ceilings themselves are not printed in the app: the note under the header says only that a ceiling exists, cannot be raised from project settings, and that reaching it never deletes anything. The numbers live in this page, below.

## Setting the limits (Project settings)

Under **Advanced - limits and integrations**:

| Setting | Meaning |
| --- | --- |
| Max attachment size in MB | Per file, 0 = default 25, **hard cap 25** |
| Storage quota for this project in MB | Whole project, 0 = no quota |

The quota is enforced on upload, on the server and in guest mode: a request that would cross it is refused with the MB left, and the same check runs again when a direct-to-storage upload registers.

## Server limits (operator settings)

Three ceilings come from the server environment, not from any project setting, so a project manager cannot raise them:

| Environment variable | Default | Limits |
| --- | --- | --- |
| \`MITIGO_STORAGE_PROJECT_MB\` | 50 | One project |
| \`MITIGO_STORAGE_OWNER_MB\` | 100 | One account, across all the projects it created |
| \`MITIGO_STORAGE_TOTAL_MB\` | 900 | The whole deployment |

With the Tigris driver on, the default total becomes 5120 MB (its 5 GB free tier). With the Backblaze B2 driver on it becomes 9000 MB. With the IDrive e2 driver on it becomes 10000 MB. With **more than one** configured the deployment ceiling is the sum: B2 plus Tigris is 9000 MB + 5120 MB = 14.1 GB, and adding IDrive e2 behind them makes it 24120 MB (about 23.6 GB). The other two defaults stay as they are, and zero or unreadable values fall back to the defaults.

## Two buckets: B2 first, Tigris as overflow

Setting \`MITIGO_STORAGE_DRIVER=b2\` and also filling in the four \`TIGRIS_*\` settings gives the deployment two buckets. Uploads fill Backblaze B2 first; once B2 has used its 9000 MB allowance, new uploads spill into the Tigris bucket (another 5120 MB) instead of being refused. Fill in the four \`IDRIVE_E2_*\` settings as well and a third bucket joins behind Tigris (another 10000 MB): the stack fills B2, then Tigris, then IDrive e2. Each file records which bucket holds it, so downloads and deletes follow the file - nothing is moved between buckets, and the per-project and per-owner ceilings are unchanged. \`/api/public/health\` shows the stack as \`storage: { driver: "b2", stack: ["b2", "tigris", "idrive"] }\`.

## Where attachment bytes live

Supabase holds the database and the user data (auth, profiles) only. Attachment bytes live in object storage, chosen with \`MITIGO_STORAGE_DRIVER\`:

| Value | Store | Default total |
| --- | --- | --- |
| \`tigris\` | Tigris, S3-compatible (\`TIGRIS_ACCESS_KEY_ID\`, \`TIGRIS_SECRET_ACCESS_KEY\`, \`TIGRIS_BUCKET\`) | 5120 MB |
| \`b2\` | Backblaze B2 (\`B2_KEY_ID\`, \`B2_APP_KEY\`, \`B2_BUCKET\`, \`B2_ENDPOINT\`, \`B2_REGION\`) | 9000 MB |
| \`idrive\` | IDrive e2, S3-compatible (\`IDRIVE_E2_ACCESS_KEY_ID\`, \`IDRIVE_E2_SECRET_ACCESS_KEY\`, \`IDRIVE_E2_BUCKET\`, \`IDRIVE_E2_ENDPOINT\`) | 10000 MB |
| unset | legacy Supabase Storage bucket | 900 MB |

A driver only activates when every setting it needs is present; until then uploads keep using the legacy bucket, and \`/api/public/health\` names the missing settings. Tigris rejects path-style URLs, so the bucket is addressed as a subdomain (\`https://<bucket>.t3.storage.dev\`) and its name must not contain a dot. IDrive e2 buckets are addressed path-style and the endpoint is the cluster host shown in the e2 console; its region is optional and defaults to \`us-east-1\`. Every upload goes straight from the browser with a presigned URL, and the bucket needs a CORS rule allowing PUT/GET/HEAD/DELETE from your origin.

A ceiling only refuses a **new** upload: files already stored are never deleted for being over it and stay downloadable. The project quota is still checked as well - whichever is tighter wins.

## Sharing a PoC file as a link instead of uploading

On any report, **Proof-of-concept file links** takes Google Drive or OneDrive links, one per line: \`drive.google.com\`, \`docs.google.com\`, \`onedrive.live.com\` and \`1drv.ms\`. Only https links are accepted and Mitigo never fetches the link - the file stays in the reporter's own drive, which suits large archives and sensitive evidence. Uploads still work for smaller files.

## Connecting your own cloud storage

Under the same card, **Set up cloud storage** opens the destination form. Pick a provider, fill the fields and run **Test connection** before relying on it.

### S3-compatible (AWS, Cloudflare R2, Backblaze B2, Tigris, MinIO)

1. Create a bucket (private) and an access key scoped to it
2. Endpoint: blank for AWS, or the provider's URL (for example \`https://<account>.r2.cloudflarestorage.com\`)
3. Bucket, region, access key id, secret access key
4. Optional key prefix, for example \`mitigo\`

### WebDAV (Nextcloud, ownCloud, your VPS)

1. Folder URL, for example \`https://cloud.example.com/remote.php/dav/files/you/mitigo/\`
2. WebDAV username and password (an app password is best)
3. Optional subfolder prefix

### Your own HTTPS endpoint

1. Any URL that accepts an HTTP PUT with a JSON body
2. Optional bearer token - the server sends it as \`Authorization: Bearer <token>\`
3. A ten-line script on your VPS is enough to receive it

## How it is kept safe

Destination secrets are encrypted server-side (AES-256-GCM) and never shown again. Cloud metadata hosts are refused as destinations. Add a **payload passphrase** to store the backup as an encrypted envelope (scrypt + AES-256-GCM) - keep the passphrase with the backup, it cannot be recovered. Attachment bytes themselves live in a private Storage bucket that the browser key cannot reach: only the API server mints short-lived signed URLs.
`,
      },
      {
        slug: "export-formats",
        title: "Download formats compared",
        body: `
Every finding and project can be downloaded in eight formats plus the Everything ZIP.

## Format guide

| Format | Best for |
| --- | --- |
| PDF | Client-ready reports, signing and archiving |
| Word (.docx) | Client edits, tracked changes, templates |
| Excel (.xlsx) | Analysis: findings, comments, history, attachments, assets, members, rules, roles, invites, notifications, keys, webhooks, audit sheets |
| CSV | Piping into other tools (single findings sheet) |
| JSON | Machine consumption, the full bundle structure |
| XML | Legacy enterprise imports |
| HTML | Opening anywhere, emailing as a page |
| Markdown | Docs sites, wikis, LLM ingestion |
| ZIP | Everything: all formats + files + logs + snapshot |

## Where to download

Finding page (that finding), Reports/Project report (filtered project), Projects (all, exportable ones), Settings → Export everything (all your projects, plus standalone audit CSV/JSON).
`,
      },
      {
        slug: "everything-zip",
        title: "The Everything ZIP, contents",
        body: `
Choose **Everything (.zip)** in any format picker to get the complete handover pack:

## Inside

- \`report.*\` - the report in all eight formats above
- \`attachments/\` - every finding file, organised by project and finding reference
- \`logs/audit-log.json\` and \`.csv\` - the **full** audit log (not just the newest 300 shown in the app)
- \`backup/state.json\` - complete redacted snapshot: projects, members, rules, roles, invites, notifications, API-key and webhook metadata
- \`manifest.json\` + \`README.txt\` - contents list and per-project counts

## Redaction guarantee

Asset credential notes, invite tokens and API-key secrets/hashes are excluded from every file - enforced in code and covered by automated tests.

## Size

Attachments dominate. For attachment-free evidence packs, choose JSON or PDF instead.
`,
      },
      {
        slug: "audit-export",
        title: "Exporting the full audit log",
        body: `
The app shows the newest 300 audit entries; exports go to the source.

## Ways to get it all

- **Audit page** (per project): Export full log (CSV)/(JSON) buttons fetch the complete project log from the server
- **Developer card**: whole-account audit CSV/JSON across your projects
- **Everything ZIP**: \`logs/audit-log.csv/.json\` included
- **API**: \`GET /api/audit?limit=10000\` (and per-project \`/api/projects/:id/audit\`)

## Columns

When, who (resolved name), project, action, item. CSV exports carry a UTF-8 BOM so spreadsheet apps open them cleanly, and formula-leading cells are neutralised.

## Use cases

Compliance evidence, SIEM ingestion, dispute timelines. Pair with backup destinations for scheduled archival.
`,
      },
      {
        slug: "backup-overview",
        title: "Backup destinations overview",
        body: `
Settings → **Backup destinations** sends a complete JSON backup of everything you can export to storage you control.

## Destination types

- **HTTPS endpoint** - any server that accepts a PUT (your VPS, a tiny script, n8n, a serverless webhook)
- **S3-compatible** - AWS S3, MinIO on your VPS, Cloudflare R2, Backblaze B2, Tigris, Filebase (SigV4-signed PUT)
- **WebDAV** - Nextcloud, rclone serve, Apache/Nginx WebDAV on a VPS

## What a backup contains

Per exportable project: findings with comments, history and attachment files (base64, 20 MB total cap per backup - the project quota above is separate), assets (credential notes excluded), members, custom roles, rules and settings, invites (no tokens), full audit log, API-key/webhook metadata, plus your notifications.

## Safety

Destination secrets are encrypted server-side (AES-256-GCM) and never displayed again. Cloud metadata hosts are blocked as destinations. Optional payload passphrase encrypts the backup file itself. Run **Test connection** before trusting a new destination; every run updates its status card and writes audit entries.
`,
      },
      {
        slug: "backup-https-vps",
        title: "HTTPS backups to your VPS",
        body: `
The most flexible destination: any HTTPS server that accepts a PUT with a JSON body.

## Receiver sketch (Python, stdlib only)

\`\`\`python
from http.server import BaseHTTPRequestHandler, HTTPServer
import os
class H(BaseHTTPRequestHandler):
    def do_PUT(self):
        if self.headers.get("Authorization") != "Bearer " + os.environ["MITIGO_TOKEN"]:
            return self.send_error(401)
        n = int(self.headers.get("Content-Length", 0))
        name = self.path.strip("/").split("/")[-1] or "backup.json"
        with open("/var/backups/" + name, "wb") as f:
            f.write(self.rfile.read(n))
        self.send_response(204).end()
HTTPServer(("127.0.0.1", 8765), H).serve_forever()
\`\`\`

Run it behind your HTTPS reverse proxy, create an HTTPS destination pointing at it with the same bearer token, then **Test connection**.

## Notes

Mitigo sends header \`X-Mitigo-Backup: 1\`. Filenames are \`mitigo-backup-<timestamp>.json\`. Point cron at object storage policies (versioning, lifecycle) as usual.
`,
      },
      {
        slug: "backup-s3",
        title: "S3-compatible backups",
        body: `
Works with AWS S3, MinIO (great on a VPS), Cloudflare R2, Backblaze B2, Tigris and Filebase.

## Configure

- **Endpoint**: blank for AWS; otherwise your S3 endpoint (MinIO example: http://minio:9000 or https://s3.example.com)
- **Bucket** and optional **prefix** (folder-like path inside the bucket)
- **Region**: “auto” signs as us-east-1 (right for most non-AWS); set your bucket's region for strict AWS setups
- **Access key ID + secret**: scoped to a single bucket with PutObject (and HeadBucket if you want tests to pass cleanly) if your platform allows

## Behaviour

Backups land as \`mitigo-backup-<timestamp>.json\` under your prefix, SigV4-signed. **Test connection** probes the bucket (HEAD) and reports bucket-not-found vs access-denied distinctly.

## Hardening

Use a dedicated bucket/user for backups, enable versioning + lifecycle expiry, and consider the payload passphrase for defence in depth.
`,
      },
      {
        slug: "backup-webdav",
        title: "WebDAV backups",
        body: `
WebDAV speaks HTTP PUT with Basic auth - perfect for Nextcloud folders, rclone serve mounts and Apache mod_dav on your VPS.

## Configure

- **Folder URL** - the WebDAV collection URL (for example https://files.example.com/remote.php/dav/files/mitigo/)
- **Username / password** - an app password scoped to that folder is ideal
- **Prefix** - optional subfolder; Mitigo attempts MKCOL to create it (best-effort)

## Behaviour

Each backup is PUT as \`mitigo-backup-<timestamp>.json\` into the folder/prefix. Test writes and removes a small ping file.

## Caveats

- Your server must allow PUT (many default installs are read-only!) and accept the auth method
- Plain http URLs are accepted for LAN/VPN setups - prefer https anywhere the internet can reach
`,
      },
      {
        slug: "backup-passphrase",
        title: "Payload passphrase encryption",
        body: `
Destination encryption protects secrets in transit/at rest on Mitigo's side. A **payload passphrase** additionally encrypts the backup file itself, so whoever holds the bucket file still cannot read it without your passphrase.

## Format

The stored file is a JSON envelope:

- Algorithm AES-256-GCM, key stretched with scrypt (salt per backup)
- Salt, IV and auth tag are in the envelope; ciphertext is base64

## Decrypting

Any environment with scrypt + AES-GCM can open it (Node, Python cryptography, Go). The envelope is self-describing so future filters/timing policy can evolve without format guesses.

## Discipline

Store the passphrase separately from the destination credentials (password manager). Losing it means the encrypted backups are unrecoverable - by design. Removing the passphrase in settings applies to future backups only.
`,
      },
      {
        slug: "backup-auto",
        title: "Auto-backup after download",
        body: `
Tick **Send a backup automatically after every download** on a destination and every successful Download (finding, project, or Export-everything) triggers a fresh backup of the same projects right after the browser download starts.

## Why

Downloads and backups stay in sync without remembering the second step. The toast confirms each auto-backup (or explains its failure).

## Behaviour details

- Runs for destinations you own with the toggle on; failures never block the download itself
- The backup covers the projects in that download (export permission still required per project)
- Manual **Back up now** remains available any time

## Caution

Frequent large downloads × large backups = egress. The toggle is per destination; use a local/VPS target if bandwidth matters.
`,
      },
      {
        slug: "backup-cron",
        title: "Cron-scheduled backups",
        body: `
Schedule unattended backups with one curl from your server's crontab.

## The recipe

Developer settings shows a ready-made curl. In essence:

\`\`\`
curl -X POST https://your-mitigo-host/api/me/connections/DESTINATION_ID/run \
  -H "Authorization: Bearer YOUR_SESSION_TOKEN" \
  -d '{}'
\`\`\`

Add it to crontab (remember the session token will eventually expire - re-mint it by signing in, or use a dedicated automation account whose token you rotate).

## Body options

Send \`{"projectIds": ["…"]}\` to scope a run; omit or empty for all your exportable projects. The response includes byte size and project count; failures return a human-readable message.

## Verification

Each run updates the destination card (last run, status, error) and writes per-project audit entries - your cron success check can watch the UI or the audit API.
`,
      },
      {
        slug: "backup-database",
        title: "Database backups to Filebase (nightly)",
        body: `
In-app backups export what a user can see. The **database itself** (users, profiles, projects, findings, audit log, API keys) needs its own nightly copy, and Supabase Free has none built in.

## How it works

The repository ships a scheduled GitHub Actions workflow (\`.github/workflows/db-backup.yml\`) that runs at 03:17 UTC daily. It installs the Postgres client, dumps the database with \`pg_dump\` in custom format, verifies the file with \`pg_restore --list\`, optionally encrypts it, and uploads it to a **private Filebase bucket** (S3-compatible, 5 GB free tier) with a small SigV4 signer (\`scripts/db-backup-put.mjs\`, no AWS CLI needed). The newest eight files are kept and older ones pruned.

## What the operator sets up

- A private Filebase bucket and an access key pair
- The Supabase **Session pooler** connection string (port 5432). The direct \`db.\` host is IPv6-only and unreachable from GitHub runners, and the transaction pooler on 6543 cannot run \`pg_dump\`
- GitHub secrets: \`SUPABASE_DB_URL\`, \`FILEBASE_KEY_ID\`, \`FILEBASE_SECRET_KEY\`, \`FILEBASE_BUCKET\` and (recommended) \`BACKUP_PASSPHRASE\`

## What you get back

Run the workflow by hand once from the Actions tab, then let the schedule run. To restore, download the file, decrypt it when a passphrase was set, and \`pg_restore\` it into a new Supabase project. The dump covers every public table and \`auth.users\`, but never attachment bytes: those live in Backblaze B2 / Tigris and the \`files\` rows still point at them.

## The limits

Backups live in a different provider from the database, and the passphrase lives in your password manager, not beside the bucket. A restore drill into a throwaway project is the only proof the backup works. Full steps are in the operator guide, \`docs/DATABASE-BACKUP.md\`.
`,
      },
      {
        slug: "backup-troubleshooting",
        title: "Backup troubleshooting",
        body: `
## Test says HTTP 401/403

Credentials or scope: bearer token mismatch (HTTPS), bucket policy (S3), WebDAV app-password. Check the destination card's exact error text first.

## “Bucket not found”

Name, region or endpoint mismatch. For MinIO/self-hosted, the endpoint must include scheme and port and the bucket must pre-exist.

## Timeouts

Large backups (attachment-heavy) on slow links: reduce **Include files**, or extend your server's patience. The destination card timestamps the attempt.

## PUT not allowed (405)

Your HTTPS receiver or WebDAV server rejects PUTs. Reconfigure the receiver/proxy; plain GET/POST-only endpoints cannot receive backups by design.

## Empty backup / nothing sent

Your role lacks Export on the selected projects, or no destination projects were in scope. The run response explains; Settings → Export everything shows which projects are exportable for you.

## Still failing

Open the destination's last error, test again, and check the audit log for “Backup sent” entries - the pair usually pinpoints it.
`,
      },
      {
        slug: "restore-reading",
        title: "Reading & restoring from a backup",
        body: `
Backup files are plain JSON (or a passphrase envelope). They are your disaster-recovery source of truth - understanding them is a core admin skill.

## Structure

- \`tool\`, \`version\`, \`exportedAt\`, \`exportedBy\`, \`destination\`
- \`projects[]\` - per project: findings (with comments, history, files as base64 or \`omitted:true\` past the 20 MB cap), assets (no credential notes), members, roles, rules, invites, audit, apiKeys (prefix only), webhooks
- \`myNotifications\` - your latest notifications

## Reading tips

- \`jq\` is your friend: \`jq '.projects[] | {\{.name}, findings: (.findings|length)}'\`
- File contents are base64 in \`findings[].files[].b64\`; decode with \`base64 -d\` when needed

## Restoring

Mitigo does not one-click import backups (by design - restores are deliberate admin acts). Use the JSON to rebuild in a fresh Mitigo/database with scripts, or hand a project team their slice for manual recreation. Parse-verify backups regularly: a backup you have never opened is a hope, not a plan.
`,
      },
    ],
  },
];
