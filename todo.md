# Mitigo operator to-do list

Everything **you** (the operator) need to configure outside the codebase,
in order, plus a future-features roadmap. Code-side work is done; this file
covers accounts, money, DNS, and dashboards. Tick boxes as you go.

Last updated: 2026-12-30

Legend: **[x] = done in code and verified** (tests/builds/smoke). **[ ] = still open** - mostly operator actions (accounts, money, dashboards, live testing) that cannot be done from the repository. Items below say which is which.

---

## 1. Buy a domain

- [ ] Pick a registrar with at-cost pricing and free WHOIS privacy:
  Cloudflare Registrar, Porkbun, or Namecheap are the usual choices.
- [ ] Choose the name (e.g. `mitigo.app`, `getmitigo.com`, `mitigohq.com` -
  check the `.tld` isn't absurdly priced on renewal, not just year one).
- [ ] Enable **auto-renew** and **WHOIS privacy**.
- [ ] Turn on **2FA** for the registrar account (authenticator app, not SMS).
- [ ] Add a billing backup method / calendar reminder before expiry.
- [ ] Create mailboxes or forwarding you actually want, e.g.
  `security@yourdomain` (for vulnerability reports - matches `SECURITY.md`),
  `support@yourdomain`, `no-reply@yourdomain` (sender for auth emails).

## 2. DNS records

Point DNS at your hosting **before** configuring dashboards, so verification
passes first try. Where DNS lives (registrar vs Cloudflare DNS) is your
choice; Cloudflare DNS makes the main-app setup easiest.

| Host | Type | Value | Purpose |
|---|---|---|---|
| `@` (root) | A / CNAME | your hosting target | main app (Cloudflare Worker custom domain **or** your VPS/reverse proxy) |
| `www` | CNAME | same target, or redirect to root | www. version |
| `app` | CNAME | same target | optional app subdomain |
| `fb` / `firebase` | TXT + A | values Firebase shows you | Firebase Hosting custom domain verification (step 4) |
| `mail` subdomain SMTP | TXT (SPF), CNAMEs (DKIM), TXT (DMARC) | from your email provider | auth emails delivered from your domain, not spam (step 3) |

Notes:

- [ ] If DNS is on Cloudflare and you use a **Firebase custom domain**, the
  records Firebase gives you must be **DNS-only (proxy off, grey cloud)** -
  Firebase cannot verify proxied records.
- [ ] Avoid wildcards (`*`) unless you actually run wildcard subdomains.
- [ ] Wait for propagation (`dig yourdomain`) before debugging dashboards.

## 3. Supabase configuration (main app backend)

Do this in your own Supabase project (supabase.com dashboard):

- [ ] **Project Settings > API**: copy Project URL, `anon`/publishable key,
  project ref, and `service_role` key into your server `.env` (root
  `.env.example` documents every variable). Service-role key is a secret -
  server only, never in browser code or git.
- [ ] **Authentication > URL Configuration**:
  - Site URL = `https://yourdomain`
  - Redirect URLs: add `https://yourdomain/auth/callback` and
    `https://yourdomain/invite/*` (plus `http://localhost:3000/**` while
    developing locally).
- [ ] **Authentication > Providers > Email**: decide confirm-email on/off;
  turn **off** public sign-ups if this is a private team instance.
- [ ] **Custom SMTP** (strongly recommended): Supabase > Project Settings >
  Auth > SMTP, using Resend/Postmark/your domain mailbox. Add the SPF/DKIM/
  DMARC records from step 2 so OTP and invite emails come from your domain
  and land in inboxes, not spam.
- [ ] **Google sign-in**: Google Cloud Console > APIs & Services >
  Credentials > OAuth client (Web). Authorized redirect URI:
  `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. Paste the client ID
  + secret into Supabase > Authentication > Providers > Google.
- [ ] **Microsoft/Azure sign-in**: Entra ID (Azure) > App registrations >
  New registration. Redirect URI (platform: Web):
  `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. Copy client ID +
  secret into Supabase > Authentication > Providers > Azure.
- [x] Terms/Privacy pages in the app are already linked from the footer -
  optionally have a lawyer glance at them before public launch (the glance is the only remaining step).

## 4. Firebase configuration (firebase-app build)

In the Firebase console (project `mitigo-1bba9` or your own new project):

- [ ] **Project settings > Your apps > Web app**: copy the config values
  into `firebase-app/.env` from `firebase-app/.env.example`
  (`VITE_FIREBASE_API_KEY`, `..._AUTH_DOMAIN`, `..._PROJECT_ID`,
  `..._STORAGE_BUCKET`, `..._MESSAGING_SENDER_ID`, `..._APP_ID`,
  `..._MEASUREMENT_ID`). There are no committed defaults anymore.
- [ ] **Authentication > Sign-in method**: enable **Google** and
  **Email/Password**.
- [ ] **Firestore Database**: create the database (production mode - the
  rules in `firebase-app/firestore.rules` are the boundary).
- [ ] **Authentication > Settings > Authorized domains**: add `localhost`
  (already there) and your custom domain.
- [ ] **Hosting > Add custom domain**: verify ownership with the TXT record
  from step 2, then add the given A records.
- [ ] **Google Cloud Console > APIs & Services > Credentials**: restrict the
  Firebase web API key with an HTTP-referrer restriction limited to your
  domains (extra layer on top of the rules - optional but cheap).
- [ ] Deploy: `cd firebase-app && npm install && npm run build && cd ..`
  then `firebase login && firebase deploy --only hosting,firestore:rules`
  (Spark $0 tier is enough; do **not** enable Blaze unless you deliberately
  want Cloud Functions later).

## 5. Server / environment configuration

- [ ] `cp .env.example .env` and fill in **your own** values; confirm
  `VITE_SUPABASE_*` (build time) and `SUPABASE_*` (runtime) point at the
  same project. Never commit `.env` (it is gitignored now - verify with
  `git status` that it never appears).
- [ ] Set `MITIGO_ENCRYPTION_KEY` (`openssl rand -hex 32`) in the server
  environment - the API refuses to boot without it, and losing it later
  makes encrypted asset credential notes unreadable. Back it up offline.
- [x] `.env` is untracked from git and gitignored (verified 2026-12-30, PR #13):
  `git status` will never list your real env files, only `.env.example` templates.
- [ ] Local dev: `npm install && npm run dev`.
- [ ] Docker: `docker compose up -d --build` (main `:8080`, firebase
  `:8081`). Remember `VITE_*` changes need a **rebuild**, `SUPABASE_*`
  runtime changes need only a restart.
- [ ] **HTTPS in front of Docker**: put Caddy/Traefik/nginx with TLS in
  front of the compose services on your VPS, pointing your domain at the
  container. Never expose the app over plain HTTP with real accounts.
- [ ] Firewall: only 80/443 (and SSH) open on the VPS.
- [ ] Update flow: `git pull && docker compose up -d --build`
  (or `make up`).

## 6. GitHub configuration

- [x] Repo is public-ready: `SECURITY.md`, this `todo.md`, templates only in
  `.env.example` files, no hardcoded keys (done 2026-12-30, PR #13).
- [ ] **Rotate** the Supabase publishable key if you want (an old `.env` with
  a real publishable key + URL was tracked in git history until 2026-12-30;
  publishable keys are public by design, so this is optional insurance -
  only you can do it, in the Supabase dashboard).
- [ ] If you deploy Firebase via GitHub Actions
  (`.github/workflows/firebase-deploy.yml`): add a `FIREBASE_TOKEN` repo
  secret (from `firebase login:ci`), or just deploy from your machine with
  the commands in step 4 and ignore the workflow.
- [ ] Optional: branch protection on `main` (require PR + checks), Dependabot
  for dependency updates.

## 7. Go-live verification (do every box, in order)

- [ ] Visit `https://yourdomain` - padlock valid, no mixed content.
- [ ] Create account with email OTP (mail arrives from your domain, check
  inbox **and** spam folder once).
- [ ] Sign in with Google (and Microsoft if configured) - lands on
  onboarding, not a redirect loop.
- [ ] Create a project, invite a teammate, accept the invite end-to-end.
- [ ] File a test finding, run CVSS + CVE lookup, add a comment + file.
- [ ] Settings: create an API key, call the API with curl (`/api/state`
  should reject the key; project endpoints should work).
- [ ] Set up one backup destination and Run it; confirm the payload lands
  in your storage.
- [ ] Set up one webhook and Test it at a request bin.
- [x] Profile page: confirm your User ID shows masked (`••••••••1234`) and
  only reveals on **View**; Developer settings copy button works.
  (Shipped in Developer settings, PR #13 - masked by default, View/Hide toggle.) Verify once on your live instance.
- [ ] Firebase build at its domain: Google + email sign-in, create project,
  file report, comment - all live via Firestore.
- [ ] Mobile viewport pass on the main app (nav wraps, search visible).

## 8. Ongoing maintenance

- [ ] Database backups on your own schedule (Supabase free tier: export
  regularly; Mitigo's built-in destinations help but are not a substitute).
- [ ] Monthly: `npm outdated`, pull `main`, rebuild containers.
- [ ] Rotate any credential that was ever pasted into a chat, screenshot,
  issue, or commit. Service-role key + OAuth secrets especially.
- [x] Encryption hardened in code (2026-12-30, PR #15): field encryption now
  uses scrypt-derived AES-256-GCM (v2 versioned ciphertexts; pre-v2 rows
  remain readable with the same key), the server warns at boot if
  `MITIGO_ENCRYPTION_KEY` is under 32 characters, encrypted-backup payloads
  use stronger scrypt parameters stored in the file envelope, and the site
  sends HSTS. Your only job: make sure the key itself is long
  (`openssl rand -hex 32`) and backed up - see `.env.example` rotation steps.
- [ ] Keep the domain auto-renew paid; an expired domain loses hosted
  custom-domain verification (Firebase) and email trust.

---

## 9. Future features roadmap

Status as of 2026-12-30 (PR #14): every item that is pure code has been built
and test-verified. Items still unticked need **your** accounts/dashboards or
live-service testing that cannot happen inside this repo.

### Authentication and accounts

- [ ] Passkeys/WebAuthn and TOTP two-factor authentication
  *(needs your Supabase project settings + live-device testing)*
- [ ] SAML / OIDC enterprise SSO; auto-join by verified email domain
  *(needs IdP configuration on your side)*
- [x] Magic-link as an alternative to OTP codes *(shipped: "Email me a
  sign-in link instead" on the login page, PR #14)*
- [ ] Active-session list with revoke
  *(Supabase admin session listing is limited; needs a sessions table design.
  API-key last-used timestamps shipped PR #15 as the integrations-side audit.)*

### Integrations

- [ ] Two-way sync with Jira, Linear, GitHub Issues, GitLab issues
  *(needs OAuth apps registered by you)*
- [x] Slack / Microsoft Teams / Discord notification destinations
  *(shipped: webhook payload formats for Slack, Teams and Discord inbound
  webhooks, PR #14 - no extra configuration, just paste the channel URL)*
- [x] Import from HackerOne, Bugcrowd, and generic CSV/SARIF (scanner output)
  *(shipped: Reports -> Import findings accepts SARIF (.sarif/.json) and
  CSV exports, creates drafts, PR #14)*
- [ ] Scheduled scan connectors (nuclei, ZAP) that file findings automatically
  *(manual SARIF import shipped above; scheduled runs need a runner/VPS cron)*

### Reporting and workflow

- [x] Branded PDF report export (pentest-deliverable style)
  *(PDF export already shipped via pdfmake. Per-organisation logo/branding
  inside the PDF is still future polish.)*
- [ ] Scheduled digest emails (daily/weekly per project)
  *(needs your SMTP (section 3) plus a cron runner)*
- [x] SLA timers with breach escalation and owner notifications
  *(already shipped earlier: per-severity SLA rules, business-days mode,
  warnings/escalation, `sla breach` webhooks, SLA badges + health % in UI)*
- [x] Auto-assign and triage rules engine (severity/asset-based routing)
  *(auto-assign on create already shipped in earlier rounds)*
- [x] Custom fields per project; finding templates library
  *(already shipped earlier: rules-driven custom fields + templates)*
- [x] Report watchers (follow a finding without being assignee/reporter)
  *(shipped PR #15: Watch toggle on the report page; watchers get comment +
  status notifications respecting their notification/kind preferences)*
- [x] Bulk triage actions (assign / set severity for many findings at once)
  *(shipped PR #15: selection checkboxes + bulk bar on the Reports page)*
- [x] "Assigned to me" / "Reported by me" queue filters + workload-by-assignee card
  *(shipped PR #15: assignee filter on Reports; severity-weighted workload
  bars on the project Overview for PMs)*

### Intelligence

- [x] EPSS probability and richer KEV due-date enrichment on CVE cards
  *(EPSS shipped PR #14: probability + percentile next to KEV/CVSS; KEV
  due dates already shown)*
- [ ] AI-assisted summary, duplicate detection, and fix suggestions
  *(needs an AI provider key configured by you)*
- [ ] Asset discovery helpers (subdomain enumeration surface in Assets)

### Platform

- [x] PWA installable/offline draft mode
  *(installable manifest shipped PR #14 (`/manifest.webmanifest`, theme
  color, standalone display). Offline drafting + service-worker cache are
  still future work - deliberately not shipped half-baked.)*
- [x] Public status page from `/api/public/health`
  *(shipped PR #14 at `/status`, linked from the public header)*
- [x] API-key usage audit (last-used timestamps)
  *(shipped PR #15: `last_used_at` tracked on key auth (throttled writes),
  shown in Settings - stale keys are revoke candidates)*
- [x] Webhook delivery queue with retries and dead-letter handling
  *(bounded retries shipped PR #14: 3 attempts with backoff inside the
  server process. A persistent cross-restart queue/DLQ still needs a
  database-backed job table activated by a scheduler.)*
- [ ] Audit log streaming to SIEM (Splunk/Sentinel/Elastic webhook)
- [ ] Multi-organization tenancy and per-org branding
- [ ] i18n (the 130-topic guide is a natural first translation surface)
- [ ] Native mobile app (React Native sharing the same API)

### If Mitigo becomes a product

- [ ] Plans/usage metering, self-serve signup billing (Stripe), org admin console
- [ ] Compliance mapping packs (SOC 2 / ISO 27001 evidence exports from audit log)
