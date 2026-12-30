// Public information pages: user guide (/docs), Terms (/terms) and Privacy
// (/privacy). Reachable signed-out; linked from the landing page and footer.
// Terms/Privacy are honest templates — replace with your organisation's
// adopted text before relying on them.
import React from 'react'
import { Card, Grid, Head, Btn, Table, List } from '../comps.jsx'
import { BUILTIN_ROLES, PERMS, PERM_LABELS } from '../roles.js'

export function Docs() {
  return (
    <>
      <Head title="Mitigo guide" muted="everything in one page"
        actions={<><Btn go="login">Sign in</Btn><Btn go="dashboard">Open the app</Btn></>} />
      <Grid>
        <Card title="The shape of the work" className="wide">
          <p className="m" style={{ fontSize: 13 }}>
            A finding travels: <b style={{ color: 'var(--txt)' }}>Draft → Reported → Triaged → Assigned → In Progress → Fixed → Revalidation Requested → Closure Requested → Closed</b> —
            with Reopened, Risk Accepted, Duplicate and False Positive as side exits. Project rules (Project settings) decide who may
            move it at each step, what is required, and whether retesting is mandatory. All of it is enforced by the server, on every
            request, for signed-in users and API keys alike.
          </p>
        </Card>

        <Card title="Writing a great report">
          <List items={[
            'Use Markdown in Description, Impact, Business impact, Steps and Remediation — toggle Preview to see the rendered result. Headings, lists, code fences, tables and links are supported; raw HTML is escaped for safety.',
            'Proof of concept stays literal — paste the exact HTTP request/response.',
            'The CVSS calculator (3.1 and 4.0) scores as you pick options and fills the vector, score and severity.',
            'Look up the CVE: the OSV connector can fill CWE, CVSS, references, affected versions and a summary draft, and warns you if the CVE is in CISA’s Known Exploited catalog.',
            'Templates (built-in plus your project’s own) prefill common finding types.',
            'Project-defined custom fields appear in their own section when a manager has added them.'
          ]} />
        </Card>

        <Card title="Tracker views">
          <List items={[
            'Table — the classic list with severity/status/asset filters.',
            'Board — Kanban by workflow column. Click a card to open the finding.',
            'Graph (D3) — findings linked to assets, people and types; hover to highlight, drag to rearrange, click to open.',
            'Timeline (D3) — lifecycle bars segmented by status with SLA due markers, or the cumulative reported-vs-closed chart.',
            'Set your preferred view under Settings → Appearance and defaults.'
          ]} />
        </Card>

        <Card title="Exports: everything, everywhere">
          <List items={[
            'Download on any finding, project or from Settings → Export everything.',
            'Eight formats: PDF, Excel, Word, CSV, JSON, XML, HTML, Markdown — the ZIP adds every attachment, logs/audit-log.json + .csv (the full audit log), backup/state.json (complete redacted snapshot: members, rules, roles, invites, notifications, key/webhook metadata) and a manifest.',
            'Credential notes, invite tokens and key secrets are never exported (this is covered by automated tests).',
            'Projects can also be backed up straight to a VPS HTTPS endpoint, S3-compatible bucket or WebDAV folder — Settings → Backup destinations.'
          ]} />
        </Card>

        <Card title="Connectors (free APIs)" className="wide">
          <List items={[
            'OSV (api.osv.dev) — CVE/GHSA details: summary, CVSS vectors, CWE ids, affected packages and references.',
            'CISA KEV — flags CVEs known to be exploited in the wild, with remediation due dates. The catalog is cached on the server for 6 hours.',
            'NVD — the “latest CVEs” feed (recently modified, last 7 days). Unauthenticated NVD calls are rate-limited, so an occasional retry prompt is normal.',
            'All connector calls happen server-side against fixed hosts: no keys in the browser, no arbitrary URLs fetched.'
          ]} />
        </Card>

        <Card title="Roles and permissions" className="wide">
          <Table cols={['Role', ...PERMS.map(p => PERM_LABELS[p])]}
            rows={BUILTIN_ROLES.map(r => [r.name, ...PERMS.map(p => r.perms.includes(p) ? '✓' : '—')])} />
          <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
            {BUILTIN_ROLES.map(r => `${r.name} — ${r.desc}`).join('  ')}
            Custom roles combine any of these permissions (View is mandatory) and are managed on the Members page.
          </p>
        </Card>

        <Card title="Project administration, deeply">
          <List items={[
            'Basics: name, description, finding reference prefix (MTG-0001…).',
            'Ownership transfer (Owner only); the last Owner cannot be suspended, demoted or removed until ownership moves.',
            'Workflow: required fields (including CVE, references, CVSS, affected versions and custom fields), who can report, auto-assign rules, retest/closure gates, self-approval prevention, drafts on/off, comment notifications, business-day SLAs, stale-Fixed reminders.',
            'Limits: attachment size/count, API-key and webhook switches, retention guidance stamped into exports.',
            'Administration: engagement code, project timezone, archive mode (read-only but exportable and backable-up).',
            'Members: bulk invites, invite revocation, suspend/reactivate.'
          ]} />
        </Card>

        <Card title="API, webhooks and backups for developers">
          <List items={[
            'Project API keys (mtg_…) act as their creator, scoped to their own project; they cannot call account endpoints. Copyable curl examples live in Settings → Developer settings.',
            'Webhooks fire for status changes, closures, new findings, comments and SLA breaches, with an HMAC-friendly JSON payload and a Test button.',
            'Backup destinations accept a PUT (HTTPS), SigV4-signed PUT (S3/MinIO/R2/B2) or WebDAV PUT of a full JSON backup — manually, after every download, or from cron. Secrets are encrypted at rest; an optional passphrase encrypts the payload itself (scrypt + AES-256-GCM).',
            'Full audit log: Audit page buttons or GET /api/audit (CSV/JSON).'
          ]} />
        </Card>

        <Card title="Settings that follow you">
          <List items={[
            'Notification kinds and quiet hours (held instead of delivered; SLA alerts still arrive).',
            'Density, date format, landing page, tracker default view, default severity.',
            'Sign-in security: connected accounts, sign out everywhere, profile with avatar.'
          ]} />
        </Card>
      </Grid>
    </>
  )
}

const P = ({ children }) => <p className="m" style={{ fontSize: 13, marginBottom: 10 }}>{children}</p>

export function Terms() {
  return (
    <>
      <Head title="Terms of use" muted="template — have your organisation adopt its own text"
        actions={<Btn go="docs">Guide</Btn>} />
      <Grid><Card className="wide">
        <P>These terms govern your use of Mitigo, the vulnerability tracker operated by [INSERT ORGANISATION NAME] (“we”, “our”). By creating an account or using the service you agree to them.</P>
        <P><b style={{ color: 'var(--txt)' }}>1. The service.</b> Mitigo lets authorised teams record, track and report security findings, with role-based access, exports, API keys, webhooks and optional backups to destinations you configure. Features may change over time; material changes will be announced in the product or by email where we hold one.</P>
        <P><b style={{ color: 'var(--txt)' }}>2. Accounts.</b> You sign in with Google, Microsoft or an emailed code. Keep access to your mailbox and identity provider secure; activity under your account is attributed to you. Tell an administrator promptly if you suspect compromise.</P>
        <P><b style={{ color: 'var(--txt)' }}>3. Acceptable use.</b> Use Mitigo only for authorised security work. Do not: probe or attack the service itself; upload content you have no right to store (including live credentials beyond encrypted asset notes, or third-party secrets); interfere with other users’ projects; or use exports/backups to exfiltrate data you are not entitled to under your role.</P>
        <P><b style={{ color: 'var(--txt)' }}>4. Your data.</b> Findings, comments, files and settings you store remain yours (or your organisation’s). You grant us the limited permission needed to host, back up and transmit them solely to operate the service and the destinations you configure. Asset credential notes are encrypted at rest with AES-256-GCM; secrets for backup destinations and API keys are stored hashed or encrypted server-side.</P>
        <P><b style={{ color: 'var(--txt)' }}>5. External data.</b> CVE, KEV and NVD connector results come from OSV, CISA and NIST respectively and are provided as-is for triage convenience. They may be incomplete or delayed; verify against the source before acting.</P>
        <P><b style={{ color: 'var(--txt)' }}>6. Availability.</b> We aim for reliable operation but do not warrant uninterrupted service. We may maintain, update or discontinue parts of Mitigo; backups to your own destinations are your responsibility to test.</P>
        <P><b style={{ color: 'var(--txt)' }}>7. Liability.</b> To the maximum extent permitted by law, we are not liable for indirect or consequential losses arising from use of the service, including decisions taken on the basis of imported CVE data.</P>
        <P><b style={{ color: 'var(--txt)' }}>8. Suspension and termination.</b> We may suspend accounts that breach these terms. You may stop using Mitigo at any time; project owners can export everything (reports, attachments, full audit log) before leaving.</P>
        <P><b style={{ color: 'var(--txt)' }}>9. Changes.</b> We may update these terms; continued use after notice constitutes acceptance. Questions: [INSERT CONTACT EMAIL].</P>
      </Card></Grid>
    </>
  )
}

export function Privacy() {
  return (
    <>
      <Head title="Privacy" muted="template — have your organisation adopt its own text"
        actions={<Btn go="docs">Guide</Btn>} />
      <Grid><Card className="wide">
        <P><b style={{ color: 'var(--txt)' }}>Who we are.</b> Mitigo is operated by [INSERT ORGANISATION NAME]. This notice explains what personal data the service processes and why. Contact: [INSERT CONTACT EMAIL].</P>
        <P><b style={{ color: 'var(--txt)' }}>What we collect.</b> Account basics from your sign-in provider (name, email, avatar); your profile fields (role, organisation, timezone, skills); the tracker content you and your team create (findings, comments, attachments, members, rules, audit entries and notifications); encrypted backup-destination secrets; and preference settings. Exports and backups contain only what your role entitles you to see, minus secrets.</P>
        <P><b style={{ color: 'var(--txt)' }}>What we never collect.</b> Passwords (sign-in is handled by your provider or an emailed code). Asset credential notes are encrypted with AES-256-GCM and excluded from exports and backups. API keys are stored as hashes; backup secrets are encrypted at rest.</P>
        <P><b style={{ color: 'var(--txt)' }}>Why.</b> To operate the tracker: authenticate you, enforce project permissions and workflow rules, deliver notifications, and send backups only to destinations you configured. External CVE connectors are queried server-side with the CVE id you supply; no tracker content is sent to them.</P>
        <P><b style={{ color: 'var(--txt)' }}>Processors & hosting.</b> The app runs on its hosting provider with a managed Postgres/auth backend (Supabase/Lovable Cloud by default). Live-update signals are data-free pings; content is fetched over authenticated API calls. Backups you configure go to your chosen VPS/S3/WebDAV destination under your control.</P>
        <P><b style={{ color: 'var(--txt)' }}>Retention.</b> Data is kept while your projects exist. Project owners can export everything at any time (including the full audit log). Retention guidance per project is stamped into exports to support your deletion schedules.</P>
        <P><b style={{ color: 'var(--txt)' }}>Your rights.</b> Access, correct or delete your personal data, and export your data (Settings → Export everything / Danger zone), subject to project rules and legal obligations. Quiet hours and notification toggles limit non-essential notifications.</P>
        <P><b style={{ color: 'var(--txt)' }}>Security.</b> Server-side permission checks on every request, encrypted credential notes, hashed API keys, blocklisted metadata endpoints for backups, and an append-only audit log per project.</P>
        <P><b style={{ color: 'var(--txt)' }}>Cookies & local storage.</b> We store your session and small preferences (theme, density, date format, tracker filters) on your device. No advertising trackers.</P>
      </Card></Grid>
    </>
  )
}
