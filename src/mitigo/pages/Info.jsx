// Public information pages: GitBook-style user guide (/docs, see DocsGuide.jsx),
// Terms (/terms) and Privacy
// (/privacy). Reachable signed-out; linked from the landing page and footer.
// Terms/Privacy are honest templates - replace with your organisation's
// adopted text before relying on them.
import React from 'react'
import { Card, Grid, Head } from '../comps.jsx'
import { DocsGuide } from '../DocsGuide.jsx'

export function Docs() {
  // GitBook-style guide: sidebar + search + on-page TOC + prev/next.
  // Content lives in src/mitigo/docs-content-*.js (129 topics, 14 sections).
  return <DocsGuide />
}

const P = ({ children }) => <p className="m" style={{ fontSize: 13, marginBottom: 10 }}>{children}</p>

export function Terms() {
  return (
    <>
      <Head title="Terms of use" muted="template - have your organisation adopt its own text"
        actions={<a className="btnlink" href="/docs">Guide</a>} />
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
      <Head title="Privacy" muted="template - have your organisation adopt its own text"
        actions={<a className="btnlink" href="/docs">Guide</a>} />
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
