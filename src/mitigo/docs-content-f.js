export const DOCS_F = [
  {
    id: "appearance-vulnerabilities",
    title: "Appearance, cookies & legal",
    topics: [
      {
        slug: "appearance-accent",
        title: "Accent colour, fonts and text size",
        body: `
Mitigo adapts to the way you read a dense tracker. Open **Settings → Appearance** to change the accent colour, the font family and the base text size. Choices are saved to your profile so they follow you between devices, and mirrored into a first-party cookie on each browser so the page paints in your colours before your account finishes loading.

## What you can change

- **Theme** - Dark, Light, or System to follow your operating system light or dark setting automatically
- **Accent colour** - choose from the preset palette or set a custom hex code
- **Font** - Nohemi (default), Inter, System UI, Serif, or Monospace
- **Text size** - Small, Default, or Large

## Good to know

- The accent drives links, focus rings, card borders and the highlight bars behind chart cards, so one choice updates the whole interface coherently
- The accent is darkened or lightened automatically for text and hover states so contrast stays readable on both dark and light themes
- **Reset to defaults** puts everything back to the shipped look at any time
- Your font and colour choices are applied before React boots, so you will not see a flash of the default look on reload
`,
      },
      {
        slug: "appearance-themes",
        title: "Dark, light and system themes",
        body: `
Mitigo ships with a dark interface by default because that is what most security teams want on a long engagement, but a light theme is fully supported.

## How the theme is decided

1. **Dark** - always the dark palette
2. **Light** - always the light palette
3. **System** - reads your operating system's light or dark preference and follows it live, so a laptop that flips to night mode flips the app with it

## Where it is stored

Your theme choice is saved on the profile and remembered in a first-party preference cookie on the device you chose it on. If you choose **System**, Mitigo keeps listening for the operating system's light or dark signal and switches without a reload.

## Readable contrast

The light theme is not a simple inversion. Background colours, borders, muted text and code blocks are separately tuned so tables of findings stay legible and copy buttons remain visible. If a custom accent is too pale for light mode, choose one of the presets; they are chosen to sit well on both themes.
`,
      },
      {
        slug: "appearance-density",
        title: "Density and date formats",
        body: `
Dense trackers reward compact layouts, but readability matters more on a large screen.

## Density

- **Comfortable** - the default spacing, with taller rows and generous card padding
- **Compact** - tighter table rows, smaller card padding and slimmer controls, useful when you are scanning dozens of findings at once

## Date formats

- **Regional** - the day-month-year style most people read (31 Dec 2026)
- **ISO** - the machine-friendly year-month-day (2026-12-31), best for exports and spreadsheets
- **US** - month-day-year (12/31/2026)

Both settings are stored with your profile and applied everywhere in the interface, including report history and the audit log view. Exports keep ISO timestamps so a spreadsheet can sort them correctly regardless of the display format you chose.
`,
      },
      {
        slug: "appearance-cookies",
        title: "Cookies and browser storage: the full list",
        body: `
Mitigo sets no advertising, analytics, cross-site or fingerprinting cookies. Everything it writes to a browser exists to remember a choice you made, and every entry is listed on the privacy page as well.

## Cookies Mitigo sets

- **mitigo_appearance** - your accent colour, font and text size, one year
- **mitigo_theme** - Dark, Light or System, one year
- **mitigo_view** - your default tracker view and landing page, one year
- **mitigo_guest** - whether this browser holds a guest workspace id, session length

## Local storage

- **mitigo-appearance** and **mitigo-theme** - local copies used to paint the page before the account loads
- **mitigo-guest-session** and the guest data key - your guest mode workspace, which never leaves this browser
- **mitigo-next** - the page you were heading to before you signed in
- **supabase auth token** - your signed-in session, written by the auth client

## Clearing them

Signing out removes the session token. Clearing site data in your browser removes every preference. Nothing in browser storage contains your findings or your account data beyond the session token.
`,
      },
      {
        slug: "privacy-page-explained",
        title: "The privacy page, section by section",
        body: `
The privacy notice at /privacy is written to describe what the published code actually does, not a generic template. It has no placeholder organisation because Mitigo is an open source project, not a company.

## What it covers

- Who is responsible for data (you, if you self-host; the instance operator for a public test deployment)
- What the tracker processes, in categories that map to the database schema
- What is never collected: passwords, payment details, advertising identifiers
- Why the data is processed, in plain purposes
- The sub-processors: your database, optional sign-in providers, the free CVE feeds, your hosting, and the destinations you configure
- Cookies and browser storage, listed individually
- Retention and deletion, including self-hosted expectations
- Security measures and, honestly, what they do not cover
- Your rights and the controls that implement them

## Exporting it

Every legal page has a **Download PDF** button that renders the same content through the built-in exporter, plus Markdown, plain text and a print view. Export it once if you need a copy for a client's procurement process, but remember it is versioned with the source and should be re-read after an update.
`,
      },
      {
        slug: "terms-page-explained",
        title: "The terms page, in plain language",
        body: `
The terms at /terms set out what Mitigo is and what it is not, in the same plain-language style as the privacy notice.

## The key points

- Mitigo is a **tracker**, not a scanner. It does not find vulnerabilities and does not certify that a finding is real, fixed or closed
- CVE data from public feeds is a triage aid that can be late or wrong, and should be verified at the source
- Authorisation to test a target comes from the target owner, not from the tool
- Your data stays yours; the project claims no licence to it beyond storing it for you
- A public test instance may be reset or taken down without notice; do not put real client data in one
- The code is MIT licensed; the terms cover using a particular instance

## Exporting

Like the privacy page, the terms export to PDF, Markdown, plain text and HTML. A procurement or legal review can take the PDF away with the date it was last reviewed.
`,
      },
      {
        slug: "cookie-consent-position",
        title: "Why there is no cookie banner",
        body: `
Most cookie banners exist to get consent for tracking the law requires consent for. Mitigo does not do that tracking, so a banner would be asking for permission you do not need to give.

## The reasoning

- The only cookies are first-party, strictly functional preferences you set yourself in Settings
- No analytics, no advertising, no third-party embeds and no cross-site identifiers are loaded
- The one genuinely necessary item, your session token, is required to keep you signed in and is cleared when you sign out

## What that means in practice

Because nothing is used for tracking, the app does not need to interrupt your first visit with a consent dialog. It does still tell you exactly what is stored, in the privacy notice and in the appearance card, so you can see the inventory without accepting anything. If you are adapting Mitigo for a jurisdiction that wants a notice anyway, the inventory in the privacy page is the list to show.
`,
      },
      {
        slug: "helpful-free-apis",
        title: "Helpful free security APIs (no key)",
        body: `
Mitigo uses free, public, no-key vulnerability APIs so you get live intelligence without purchasing a subscription. Every one of them is fetched server-side so your session and your findings never reach the upstream service.

## Used by the app

- **NVD 2.0** - the US National Vulnerability Database, for recent CVEs, CVSS vectors, weaknesses and references
- **OSV** - Open Source Vulnerabilities, for ecosystem advisories (npm, PyPI, Maven, Go and more)
- **CISA KEV** - the Known Exploited Vulnerabilities catalog, to flag CVEs actively exploited in the wild
- **FIRST EPSS** - daily exploitation probability scores for individual CVEs

## Best free APIs for your own toolkit

- **OSV** (api.osv.dev) - no key, good for dependency advisories and package lookups
- **NVD** (services.nvd.nist.gov) - no key but rate limited, an API key raises your quota if you register one
- **CISA KEV** (cisa.gov feeds) - a single JSON file, perfect for offline flagging
- **EPSS** (api.first.org) - bulk or per-CVE scoring, no key
- **GitHub Advisories** - GraphQL endpoint, richer ecosystem data, free tier
- **AbuseIPDB / VirusTotal / Shodan** - free tiers for IOC and asset enrichment, but these need accounts and keys, so Mitigo does not embed them

## Rate limits matter

Unauthenticated NVD calls are throttled. If a search fails with a rate-limit message, wait a minute and try again. The app caches KEV entries for several hours so repeated lookups do not hammer CISA.
`,
      },
      {
        slug: "recent-vulnerabilities-section",
        title: "The Recent vulnerabilities section",
        body: `
The Recent vulnerabilities section keeps newly published CVEs one glance away. It is available without signing in on the landing page, and again on the API and health page once you are in.

## How to use it

1. Open **Recent vulnerabilities**
2. Search a **product, vendor or keyword** - \`apache\`, \`openssl\`, \`wordpress\`, or a CVE id
3. Pick the **window**: 24 hours, 7 days, 14 days or 30 days
4. Press **Search recent CVEs**
5. Open a row with **Details, KEV, EPSS** for the OSV description, the CISA exploited-in-the-wild flag and the EPSS probability

## What each row shows

- The CVE id, linked to its NVD detail page
- The severity band and CVSS base score from the advisory
- The CWE weakness class when the record carries one
- The publication date and a short summary

## Caveats

- NVD publishes at its own pace, so very new CVE ids may not have a full record yet
- Recent lists are built from publication date, which is why a CVE updated today but published months ago will not appear
- Everything is read-only here; to turn a CVE into a finding, use the CVE lookup inside the report editor which can prefill a draft
`,
      },
      {
        slug: "recent-cves-search",
        title: "Searching recent CVEs by product",
        body: `
The keyword box narrows the feed from the whole of NVD to the products you actually care about.

## Useful searches

- \`apache\` - the Apache project and its many components
- \`openssl\` - the TLS library
- \`sharepoint\` - a common enterprise target
- \`wordpress plugin\` - plugin ecosystem issues
- \`kubernetes\` - cluster components

## Tips

- Keep the window short when you search a broad term; a busy month can fill the result cap
- The search is a keyword match on the advisory text, so vendor names and product names both work
- If a search returns nothing, widen the window first, then try a shorter product name
- Copy a CVE id from the list and paste it into a finding, or look it up with the detail toggle for its KEV and EPSS values
`,
      },
      {
        slug: "legal-export-pdf",
        title: "Exporting the legal pages as PDF",
        body: `
Both the privacy notice and the terms of use export as PDF, Markdown, plain text and HTML, so you can attach either to a client engagement, a vendor review or a procurement pack.

## From the page

1. Open **Privacy** or **Terms**
2. Press **Download PDF** - the same layout engine that exports findings produces the document
3. Or choose **Markdown**, **Text** or **Print** for other formats

## What is inside the PDF

The exported file carries the same headings, paragraphs and tables you see on screen, including the cookie and storage appendices on the privacy notice. Each export is named with the date the notice was last reviewed, so an attached file can be matched to a version.

## If PDF generation fails

Print to PDF uses your browser's own dialog as a fallback. If the direct PDF button falls back to a print window, choose "Save as PDF" there; the resulting file carries the same content.
`,
      },
      {
        slug: "self-hosting-liability",
        title: "Self-hosting: who is responsible for what",
        body: `
Mitigo is software you can run yourself. That is the point of an open source tracker, and it also splits responsibility in a way worth understanding before you put real engagements into it.

## You own, when you self-host

- The database and any backups of it
- The encryption key that protects credential notes and backup secrets
- The identity provider configuration and any mail provider you connect
- Patching the deployment and applying schema migrations in the right order

## The project provides

- The source under its own licence, with no warranty
- The export formats and the audit trail so you can get data out and prove what happened
- Documentation for the migration steps that must be run once and carefully

## A public test instance

A test instance run by a contributor is for evaluation. It has no uptime promise, may be reset, and should never hold real client data or live credentials. Treat it as a demo, keep a copy of anything you care about, and stand up your own instance when the work is real.
`,
      },
    ],
  },
];
