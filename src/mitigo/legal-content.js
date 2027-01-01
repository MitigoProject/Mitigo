// Content for the public Privacy and Terms pages. Written to match what the
// code in this repository actually does: no invented certifications, no
// placeholder organisation. Every factual claim here should be checkable
// against the source (api.server.js, appearance.js, cookies.js, export.js).

export const LEGAL_UPDATED = "30 December 2026";

export const PRIVACY = {
  title: "Privacy notice",
  subtitle: "what Mitigo stores, where it lives, and how you control it",
  intro:
    "Mitigo is an open source vulnerability tracker and management workspace. It is not operated by a company " +
    "and it is not a hosted service you are buying. It is software you run yourself, or a public test deployment " +
    "maintained by its contributors so people can try it. This notice explains exactly what happens to data in " +
    "both cases, in plain language, and points at the code for anything you want to verify.",
  sections: [
    {
      heading: "1. Who is responsible for your data",
      body: [
        "Mitigo is an open source project. The source is at github.com/MitigoProject/Mitigo under the MIT licence. There is no operating company, no data broker and no analytics vendor behind it.",
        "**If you run your own copy**, as in self-hosting from the repository, you are the controller of everything stored in it: your database, your files, your backups, your copies of notes and evidence. The project contributors never see that data.",
        "**If you use a public test deployment** run by a contributor, that contributor holds the database for that instance only. The test instances are for demos and evaluation, not for your real work: do not put live client data, real credentials or personal information about third parties into them.",
        "You can always stand up your own instance and move your data with the built-in export.",
      ],
    },
    {
      heading: "2. What data Mitigo processes",
      body: [
        "Mitigo is a tracker, so by design it stores the security work you give it. The categories below map one to one to tables in the database schema published with the source.",
      ],
      table: {
        head: ["Category", "What it contains", "Where it lives"],
        rows: [
          [
            "Account identity",
            "Email address, display name, avatar image, and the identity provider id from Google or Microsoft sign-in. No password is ever created or stored.",
            "profiles table, Supabase Auth",
          ],
          [
            "Profile details",
            "Job role label, organisation, timezone, skills, notification and appearance preferences.",
            "profiles row for your account",
          ],
          [
            "Project content",
            "Projects, assets (including optional encrypted credential notes), findings, comments and reactions, attachments, custom fields, rules and custom roles.",
            "project tables in your database",
          ],
          [
            "Membership and access",
            "Who is a member of which project, their role, invite records and expiry, custom permission sets.",
            "members, invites, roles tables",
          ],
          [
            "Audit and activity",
            "An append-only record of who changed what: status changes, edits, invites, exports, logins (hashed IP and user agent).",
            "audit and login_events tables",
          ],
          [
            "Settings and integrations",
            "API keys (stored as a hash), webhook URLs with optional signing secret, backup destination details with encrypted secrets.",
            "api_keys, webhooks, profiles",
          ],
          [
            "Session and preferences on this device",
            "Your sign-in token, last view, theme, accent, font, size and guest workspace.",
            "browser storage and a few functional cookies",
          ],
        ],
      },
      after: [
        "Finding content is free text. Pentest findings often include hostnames, URLs, stack traces and sometimes extracted credentials in proof of concept material. That is your working data and it belongs to you, not to the project contributors. Redact evidence before you upload it if you do not want it stored.",
      ],
    },
    {
      heading: "3. What Mitigo never collects",
      body: [
        "- **Passwords.** Sign-in is passwordless: Google, Microsoft or an emailed one-time code. There is no password field and no password hash.",
        "- **Payment details.** Mitigo is free software and has no billing, subscriptions or advertisements.",
        "- **Advertising or analytics identifiers.** There is no Google Analytics, no tracking pixel, no fingerprinting, no session recording and no cross-site advertising cookie. The only storage on a device is listed in section 6.",
        "- **Your screening content for marketing or model training.** Findings are not sent to any third party except the ones you explicitly configure (your own backup destination, your chosen notification webhook, your identity provider).",
      ],
      post: "Credential notes on assets are encrypted at rest with AES-256-GCM using a server-side key. They are excluded from exports and from backups. API key secrets are stored as a one-way hash and shown once at creation.",
    },
    {
      heading: "4. Why Mitigo processes it (purposes)",
      body: [
        "- **To run the tracker**: authenticate you, show the projects and findings your role permits, enforce workflow rules and permissions on every request.",
        "- **To move work forward**: notifications and digests you enable, SLA and overdue signals, mentions and assignments.",
        "- **To let you get data out**: reports in eight formats, full exports including the audit log, backups to destinations you configure.",
        "- **To let you integrate**: API keys and webhooks that you create, scoped to your project and revocable at any time.",
        "",
        "The legal basis, for as much as data protection law applies to a self-hosted tool, is performing the workspace function you are using. Nothing is processed for profiling, advertising or automated decision making.",
      ],
    },
    {
      heading: "5. Who else touches the data (sub-processors)",
      body: [
        "The set is deliberately small because everything is wired through environment variables you control. These are the services involved when they are configured:",
      ],
      table: {
        head: ["Service", "Why it is used", "What it receives"],
        rows: [
          [
            "Supabase (or your Postgres provider)",
            "Database and authentication. Idle sessions, storage of all tracker tables.",
            "All data in your instance",
          ],
          [
            "Google / Microsoft",
            "Optional sign-in providers. Only if you choose them.",
            "Your sign-in email and basic profile from your identity provider",
          ],
          [
            "OSV, NIST NVD, CISA KEV, FIRST EPSS",
            "Free public vulnerability feeds for the CVE lookup and recent vulnerabilities section.",
            "Only the CVE id or search term sent by the server. Never your findings or account.",
          ],
          [
            "Your own machine or server",
            "Runs the application. Mitigo is self-hosted: no hosting provider is configured in the code.",
            "Whatever the application stores, plus normal server logs",
          ],
          [
            "Mail provider, if the operator configures one",
            "Email OTP codes, invite links and digests.",
            "Recipient address and message content",
          ],
          [
            "Destinations you configure",
            "Your own backup endpoint (HTTPS, S3-compatible or WebDAV) and webhook receivers.",
            "A copy of the data you chose to send",
          ],
        ],
      },
      after: [
        "No tracker content is sent to the CVE feeds. The lookup sends the CVE id you typed, and nothing else. There is no other outbound traffic from the app.",
      ],
    },
    {
      heading: "6. Cookies and browser storage",
      body: [
        "Mitigo sets no advertising or analytics cookies, and no cross-site cookies. What exists is functional, first-party and short. Everything listed here is what the code writes; nothing else is set.",
      ],
      table: {
        head: ["Name", "Purpose", "Duration"],
        rows: [
          [
            "mitigo_appearance",
            "Remembers accent colour, font and text size so the page loads in your chosen look.",
            "1 year",
          ],
          [
            "mitigo_theme",
            "Remembers Dark, Light or System so first paint is not the wrong theme.",
            "1 year",
          ],
          ["mitigo_view", "Remembers your default tracker view and landing page.", "1 year"],
          ["mitigo_guest", "Marks that this browser holds a guest workspace id.", "Session"],
          [
            "Browser local storage",
            "Local copies of the preferences above, the guest workspace itself, and your signed-in session token from the auth client.",
            "Until cleared",
          ],
        ],
      },
      after: [
        "Signing out clears the session token from this browser. Clearing site data removes the preferences too; your account data stays in the database.",
      ],
    },
    {
      heading: "7. Retention and deletion",
      body: [
        "- **While a project exists**, its findings, comments, files and audit entries are retained so the history stays verifiable.",
        "- **Deleting a finding** moves it to the trash where it can be restored, and a permanent delete removes it.",
        "- **Removing a member** keeps their past activity and remarks in the audit trail, attributed, so a handover is still readable.",
        "- **Requesting account deletion** flags the account for the instance operator to complete; you can also erase guest data instantly in the browser.",
        "- **Self-hosted instances**: retention is whatever the operator configures on their own database. Project settings include a retention field so you can stamp your own policy into exports.",
        "You can export everything at any time: a report bundle in eight formats, all attachments, the complete audit log and a redacted state snapshot. Asset credentials, invite tokens and API key secrets are never included.",
      ],
    },
    {
      heading: "8. Security measures, and what they do not cover",
      body: [
        "- Every API request re-checks the caller and re-evaluates the permission for the action, server side. Client-side hiding of buttons is never the control.",
        "- API keys are stored hashed, can carry an expiry, a scope and an IP allowlist, and are rejected when the project disables them.",
        "- Credential notes are encrypted at rest with AES-256-GCM; backup destination secrets are encrypted with a server key; backup passphrases let you encrypt the archive itself.",
        "- Webhook payloads can be signed with an HMAC secret so the receiver can verify them.",
        "- Backups only go to destinations you configure, and the server refuses metadata and internal addresses to defend against server-side request forgery.",
        "- An append-only, hash-chained audit trail per project records who changed what and when, so tampering is visible.",
        "- Transport is HTTPS with HSTS, nosniff and a strict referrer policy on responses; file downloads are short-lived.",
        "**Honest limits.** No software is bug free. An instance run by a volunteer on a free tier has no uptime guarantee, no managed backup and no security team; you should not assume a public test instance is as protected as your own infrastructure. If you self-host, backup encryption, key rotation and patching are yours to operate. Treat a test instance as public-facing and choose your evidence accordingly.",
      ],
    },
    {
      heading: "9. Your rights and how to use them",
      body: [
        "Wherever you are, the practical rights work the same way, and Mitigo gives you the controls directly:",
        "- **Access**: export everything from the project or account, including the audit log.",
        "- **Rectification**: edit your profile and any finding you can edit.",
        "- **Erasure**: delete findings, remove members, request account deletion.",
        "- **Portability**: all eight export formats, plus a JSON snapshot of the state you can see.",
        "- **Objection to processing**: turn off notification kinds, digests, email and quiet-hour boundaries in Settings; revoke API keys and webhooks yourself.",
        "For a self-hosted instance, ask its operator, who is the controller. For a public test instance, open an issue on the repository and it will be addressed by a contributor.",
      ],
    },
    {
      heading: "10. Third-party data and children",
      body: [
        "Do not store third-party personal data, customer data or live credentials in a public test instance. You are responsible for having a legal basis to process any personal data you put into a finding, a comment or an evidence file.",
        "Mitigo is a professional tool for security work and is not intended for children. It is not offered to anyone under the age at which they can consent to data processing in their jurisdiction.",
      ],
    },
    {
      heading: "11. Changes and contact",
      body: [
        "This notice is versioned with the source. If the app changes how it handles data, the notice changes in the same pull request, so you can read the history in the repository.",
        "It was last reviewed on ' + LEGAL_UPDATED + '. Questions, corrections or a withdrawal request: open an issue at github.com/MitigoProject/Mitigo/issues, or raise it against the operator of the instance you used.",
      ],
    },
  ],
};

export const TERMS = {
  title: "Terms of use",
  subtitle: "the deal for using Mitigo, in plain language",
  intro:
    "Mitigo is open source software for tracking security findings from first report to verified closure. It is not " +
    "sold, and it is not offered as a service with a Service Level Agreement. By creating an account or using a " +
    "test deployment you accept these terms. If you self-host it, the licence is also the MIT licence in the " +
    "repository, which governs the code itself.",
  sections: [
    {
      heading: "1. What Mitigo is, and what it is not",
      body: [
        "Mitigo is a workspace: projects, assets, findings, a workflow with roles and rules, retests and approvals, exports, API keys, webhooks and backup destinations.",
        "It is **not** a scanner. It does not look for vulnerabilities for you. It does not certify that a finding is real, fixed or closed. The judgement stays with the humans using it. Data pulled from public feeds (NVD, OSV, CISA KEV, EPSS) is provided for triage convenience, can be wrong, late or missing, and must be verified at the source before you act on it.",
      ],
    },
    {
      heading: "2. Accounts",
      body: [
        "Sign-in is passwordless: Google, Microsoft or an emailed one-time code. There is no Mitigo password. Keep the mailbox and identity provider you sign in with secure; activity under your account is attributed to you. Use the sign-out-everywhere control if you suspect a session is compromised.",
        "Use one email consistently. A different email creates a different account, and data does not merge across accounts. If you are invited, sign in with exactly the address the invite was sent to.",
        "The first account that creates a project becomes its Owner. The last Owner cannot be removed, demoted or suspended; transfer ownership first.",
      ],
    },
    {
      heading: "3. Acceptable use",
      body: [
        "Use Mitigo only for security work you are authorised to do. You agree not to:",
        "- probe, scan or attack a test instance or another user\\'s workspace;",
        "- upload content you have no right to store, including third-party customer data or live credentials beyond encrypted asset notes;",
        "- interfere with other users\\' projects, evade rate limits, or share your session token or API key;",
        "- use exports, API keys or backups to reach data your role does not entrust you with;",
        "- submit knowingly false findings, or use the tracker for harassment or for anything unlawful in your jurisdiction.",
        "Reports you file about a vulnerability in Mitigo itself belong in the repository issue tracker or a private report to the maintainer, not in a project.",
      ],
    },
    {
      heading: "4. Your data stays yours",
      body: [
        "Everything you put into Mitigo is yours, or your client\\'s if that is the engagement. The project claims no licence to your findings, evidence, comments or exports beyond the minimum needed to store them for you and send them where you pointed.",
        "You are responsible for having the right to process the data you upload, and for exporting anything you need to keep before deleting an account or a project.",
        "If you run Mitigo yourself, the database is yours outright and these terms are simply the licence terms of the software.",
      ],
    },
    {
      heading: "5. Security work and legal responsibility",
      body: [
        "A tracker records findings; it does not authorise a test. Authorisation to test a target comes from the target owner, in writing, from you and your client, not from Mitigo. Mitigo is not a party to that engagement and does not validate scope.",
        "Nothing in the app is a legal record in itself. The audit trail shows what was entered, with a hash chain to make tampering visible; it is evidence you can choose to use, not a certified statement.",
      ],
    },
    {
      heading: "6. Availability, changes and discontinuation",
      body: [
        "The project aims to be useful and stable, with no warranty that a deployment stays up, keeps a feature, or is reachable at all. Test instances may be reset, paused or taken down without notice, which is another reason not to use one for your real work.",
        "Features change in public pull requests. Migrations are applied deliberately: some SQL in this project is not idempotent and is documented as run-once. If you self-host, take a backup before a schema change.",
        "Contributors accept no liability for downtime, data loss, or for decisions taken on the basis of CVE data the app fetched for you.",
      ],
    },
    {
      heading: "7. Integrations and outbound destinations",
      body: [
        "API keys, webhooks and backup destinations are created by you and are your responsibility to manage, rotate and revoke. A key acts as its creator inside its own project, subject to the same permissions. A backup destination receives a copy of whatever you send it, on infrastructure you control. Mitigo refuses to send backups to loopback or internal metadata addresses, but it cannot protect a destination you misconfigure.",
      ],
    },
    {
      heading: "8. Suspension and termination",
      body: [
        "You can stop using Mitigo at any time, export everything first, and delete the data. A contributor running a public test instance may suspend or remove an account that abuses the deployment, attacks the service, or stores unlawful or clearly third-party personal data in it.",
        "The MIT licence is perpetual for the code; these terms cover using a particular instance, which ends when the instance is gone or the account is removed.",
      ],
    },
    {
      heading: "9. Changes to these terms",
      body: [
        "These terms live in the source with the app. A change arrives as a pull request you can read. Continued use after a change means you accept the updated version. This version was last reviewed on ' + LEGAL_UPDATED + '.",
        "Questions about these terms belong in the repository issue tracker, or with the operator of the instance you are using.",
      ],
    },
  ],
};

// Flatten either document into the paragraph/table stream the PDF and HTML
// builders already understand, so the legal pages export like any report.
export function legalBlocks(doc) {
  const out = [{ h: 1, text: doc.title }];
  if (doc.intro) out.push({ p: doc.intro });
  for (const sec of doc.sections) {
    out.push({ h: 2, text: sec.heading });
    for (const body of sec.body || []) out.push({ p: body });
    if (sec.table) out.push({ table: sec.table });
    for (const after of sec.after || []) out.push({ p: after });
    if (sec.post) out.push({ p: sec.post });
  }
  return out;
}
