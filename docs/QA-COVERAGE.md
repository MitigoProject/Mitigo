# QA coverage

This page maps each area of the QA brief to the automated check that covers it,
so "everything was tested" is something you can verify by running one command
rather than taking on trust. Signal is shown as the file or script that fails
when the behaviour regresses.

## Run everything

```bash
npm test            # vitest: 44 files, 290 tests
npm run qa:guest    # 51 checks - single guest account flows
npm run qa:collab   # 57 checks - two accounts, invitations, roles
npm run qa:security # 15 checks - two-account isolation, invites, sessions
npm run qa:ai       # 13 checks - Migi vs prompt injection, jailbreak, exfiltration
npm run qa          # all four QA scripts, against a running dev server
```

## The assistant (Migi) cannot be jailbroken

Signal: `src/test/ai-guard.test.ts`, `src/test/ai-whole.test.ts`,
`src/test/ai-routes.test.ts`, `scripts/qa-ai-injection.mjs`.

| Area                                                                  | Where it is proven                                                               |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Instruction overrides, role play, delimiter escapes are detected      | `src/test/ai-guard.test.ts`, `scripts/qa-ai-injection.mjs`                       |
| A refused payload costs zero provider calls and is never echoed back  | `scripts/qa-ai-injection.mjs`                                                    |
| No secret, finding title or provider error body reaches the client    | `scripts/qa-ai-injection.mjs`, `src/test/ai-routes.test.ts`                      |
| A pasted key is redacted before it is sent to the provider            | `src/test/ai-whole.test.ts`, `scripts/qa-ai-injection.mjs`                       |
| A reply that reads like an instruction fills nothing                  | `scripts/qa-ai-injection.mjs`                                                    |
| Only empty fields are filled; a change to a written field is a diff   | `src/test/ai-whole.test.ts`, `scripts/qa-ai-injection.mjs`                       |
| A finding with a title is never renamed, and no AI route writes a row | `src/test/ai-whole.test.ts`, `src/test/ai-routes.test.ts`, `qa-ai-injection.mjs` |

## Two-account isolation (the confidentiality brief)

Every security assertion runs with **two distinct accounts** (Alice, who owns
data, and Bob, who must not see it). The two live in the same store/browser, so
a missing scope check surfaces as Bob reading Alice's rows.

| Area                                                                 | Where it is proven                                              |
| -------------------------------------------------------------------- | --------------------------------------------------------------- |
| Every `/api/*` route refuses a stranger and leaks no marker          | `src/test/api-endpoint-sweep.test.ts`                           |
| Guest `GET /api/state` scopes the audit log to the caller's projects | `src/test/ui-section-sweep.test.tsx`, `scripts/qa-security.mjs` |
| No section renders another account's project name                    | `src/test/ui-section-sweep.test.tsx`                            |
| Organisation, invite, share and API-key isolation                    | `scripts/qa-security.mjs`                                       |
| Switching account carries no state across                            | `scripts/qa-security.mjs`                                       |
| The account's own activity log never carries the other's events      | `scripts/qa-security.mjs`                                       |

## Every API endpoint (111 routes, derived from the router source)

`scripts/route-catalog.mjs` regex-reads every `on('METHOD', '/api/...')` in
`src/mitigo/api.server.js` and writes `src/test/route-catalog.test-helper.ts`.
The sweep test then calls **each route** three ways: anonymous, as a stranger,
and with a planted secret marker, asserting no 200 for a stranger, no marker in
any response and no unhandled 500.

| Endpoint concern                                                     | Test                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Auth boundaries + confidentiality across all 111 routes              | `src/test/api-endpoint-sweep.test.ts`                         |
| Role/permission enforcement per built-in role                        | `src/test/role-matrix.test.ts`                                |
| Session handling (token expiry, revocation, key scoping, IP binding) | `src/test/session-handling.test.ts`                           |
| Invite/share/public-link enforcement                                 | `src/test/invite-join.test.ts`, `scripts/qa-collab.mjs`       |
| Rate limiting per bucket                                             | `src/test/rate-limit.test.ts`                                 |
| CVE connectors and rate limits                                       | `src/test/connectors.test.ts`, `src/test/recent-cves.test.ts` |
| Importers (nuclei/burp/dependabot) validation                        | `src/test/importers.test.ts`                                  |

## Every button, every section

`src/test/ui-section-sweep.test.tsx` mounts all **23 app sections** inside the
real store as a booted guest account:

1. **Renders**: every section renders a non-empty tree (no blank page).
2. **Buttons**: every `<button>` on every section is pressed and the test fails
   on any thrown error, unhandled promise rejection, or if pressing a button
   unmounts the whole page.
3. **Second account**: a second account with no membership opens every section
   and the other account's project name never appears.

## Session handling

`src/test/session-handling.test.ts` drives the real auth path with a stub that
models Supabase Auth expiry and revocation:

- no token / garbage token / expired token -> 401, no data leaked
- "sign out everywhere" revokes the other device's token immediately
- one account's token never acts as the other or reads the other's project
- a bare token still authenticates (possession, not header spelling, grants access); a junk value is refused
- an API key is refused on account endpoints (`/api/state`, `/api/me/*`, `/api/auth/*` -> 403)
- an API key is bound to its project and creator, honours an allowed-IP list, and an expired key is 401
- client-side `safeNext`/`homeDestination` block external and `/login`/`/auth` redirects (`src/test/safe-next.test.ts`)

## Role / permission matrix

`src/test/role-matrix.test.ts` seeds a project with every child object, adds a
second account at **each built-in role** in turn, and calls **every
permission-gated action** (14 actions × 8 roles = 112 checks). The expected
answer is derived from `ROLE_PERMS` (the same table the server enforces), so the
test asserts that enforcement matches the declared matrix:

- an action is allowed **exactly when** the role grants its permission
- a Viewer / Developer / Manager cannot take the actions they should not
- only the Owner (project creator) deletes a report or transfers ownership
- a suspended member loses their old permissions

## Every configuration surface

| Surface                                                                                                                                    | Test                                |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Every env var the code reads is documented in `.env.example`; no secret is `VITE_`-prefixed; server reads no secret from `import.meta.env` | `src/test/config-coverage.test.ts`  |
| Response security headers (server)                                                                                                         | `src/test/security-headers.test.ts` |
| CSP in the runtime server and in the build config                                                                                          | `src/test/security-headers.test.ts` |
| Encryption at rest for asset credentials / backup secrets                                                                                  | `src/test/crypto.test.ts`           |
| Every GitHub Action declares a least-privilege `permissions` block, no `write-all`, no `pull_request_target`                               | `src/test/config-coverage.test.ts`  |
| The removed public-hosting targets stay removed                                                                                            | `src/test/go-live-config.test.ts`   |
| Root tooling configs (`vite`, `drizzle`, `vitest`) read only documented env vars                                                           | `src/test/config-coverage.test.ts`  |
| Every Postgres table has RLS enabled and a revoke from anon/authenticated                                                                  | `src/test/config-coverage.test.ts`  |
| Every migration is listed in the go-live checklist                                                                                         | `src/test/config-coverage.test.ts`  |

## The build is clean and low-cost

| Concern                                                     | Test                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| No blank page / no dead imports                             | `src/test/missing-imports.test.ts`, `src/test/app-routing.test.tsx` |
| CPU: state build stays under budget, no event-loop blocking | `src/test/state-performance.test.ts`                                |
| No obfuscation that hides code from review                  | `src/test/no-obfuscation.test.ts`                                   |
| Bundle has no service-role key or hardcoded secret          | `bundle` grep in CI history; `src/test/config-coverage.test.ts`     |

## Fixes this QA pass found and fixed

| Finding                                                                                                                                                               | Fix                                                                                    | Test that now guards it                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Guest `/api/state` returned all `blob.audit` rows across accounts, so a second account's dashboard showed the first account's project name                            | Scope to the caller's projects (`inScope`)                                             | `ui-section-sweep` leak assertion                                   |
| Evidence manifest (`GET /api/projects/:pid/evidence-zip`) required only `view`, so a read-only Viewer could pull the findings + evidence file list                    | Require `export` (server + guest mirror)                                               | `role-matrix.test.ts`                                               |
| Docker-served Firebase SPA (`firebase-app/nginx.conf`) sent no CSP/HSTS/X-Frame-Options, and nginx dropped server-level headers in locations that set `Cache-Control` | Send the full header set at server level and in every location                         | retired: the Firebase and Docker targets were removed from the repo |
| Optional mail/passkey env vars absent from the go-live checklist                                                                                                      | Documented in `docs/GOLIVE.md`                                                         | `config-coverage.test.ts`                                           |
| `/api/state` returned every announcement row, leaking a project notice to another tenant (server + guest)                                                             | Scope to the caller's projects                                                         | `api-endpoint-sweep.test.ts`, `qa-security.mjs`                     |
| Announcement `limit(20)` ran before the project filter, so other tenants' posts could crowd out your own                                                              | Fetch a wider pool then filter + slice                                                 | `api-endpoint-sweep.test.ts`                                        |
| Firestore `users/{uid}` allowed any signed-in user to list every account's email                                                                                      | Owner-only read; add an `emailDirectory/{email}` exact-match lookup with `list: false` | retired: the Firebase build was removed from the repo               |
| `firebase-deploy.yml` had no `permissions:` block (inherits read-write repo default)                                                                                  | `permissions: contents: read`                                                          | retired: the workflow was removed with the deploy targets           |
| `drizzle.config.ts` read `DATABASE_URL` that `.env.example` never mentioned                                                                                           | Documented under optional config                                                       | `config-coverage.test.ts`                                           |
| `qa-security.mjs` was not wired into `package.json`                                                                                                                   | Added `qa:security` and into the `qa` chain                                            | `package.json`                                                      |

## What a test can and cannot cover

- Unit/integration tests use an in-memory Supabase stub, so they prove the
  server's authorization and data-scoping logic, not a live database's RLS.
- The UI sweep drives the real component tree in jsdom; it does not run a
  headless browser, so pixel layout and actual network round-trips are the
  remaining manual boxes in `docs/GOLIVE.md`.
- The connector routes to `api.osv.dev`/`nvd` need outbound network and return
  502 in a sandbox.
