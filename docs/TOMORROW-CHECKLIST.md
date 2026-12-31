# Tomorrow: infrastructure and codebase day

**Rule for the day: no new features.** Nothing that changes behaviour for users
gets merged until this list is done. Only fixes, configuration, CI gates and
codebase health. One PR at a time, `npm test` + `npm run build` green on every
one.

State at the start of the day: `main` is at the merge of PR #80 (storage
ceilings, Backblaze B2 driver, external PoC links, unambiguous report refs).
Test suite 50 files / 335 tests. QA 51 / 57 / 15. Production on Vercel.

---

## P0 - Get the deploy green and verified (do first, ~45 min)

These block everything else. Do them in order and tick each one.

- [ ] **Vercel production build of `fc44cff` is READY.** Open Vercel -> Mitigo
      -> Deployments. If it is still Building or went to Error, open the build
      log and fix it before anything else. (Last known state at hand-off:
      `BUILDING`.)
- [ ] **Health check on the live URL.** Open
      `https://mitigo-seven.vercel.app/api/health`.
      - `ok: true`
      - `storage.driver` is `supabase` until B2 is switched on
      - no `misconfigured` block
      If `storage.wanted: "b2"` appears with `missing`, one of the five B2
      variables is empty in Vercel.
- [ ] **Backblaze bucket CORS rule is set.** Run this once with the b2 CLI
      (bucket name `mitigo-attachments`; keep the origins exact, no trailing
      slash):

      ```
      b2 bucket update --cors-rules '[{"corsRuleName":"mitigo-browser-upload","allowedOrigins":["https://mitigo-seven.vercel.app","http://localhost:5173"],"allowedOperations":["s3_put","s3_get","s3_head","s3_delete"],"allowedHeaders":["*"],"exposeHeaders":["etag"],"maxAgeSeconds":3600}]' mitigo-attachments allPrivate
      ```

- [ ] **Upload proof, driver off.** With `MITIGO_STORAGE_DRIVER` unset, upload
      one file over 2 MB (the direct-upload path) and one small file (the
      base64 path). Both must download.
- [ ] **Switch the driver on.** Vercel -> Mitigo -> Settings -> Environment
      Variables -> add `MITIGO_STORAGE_DRIVER` = `b2` for Production and
      Preview. Redeploy.
- [ ] **Upload proof, driver on.** Upload one more file over 2 MB. It must
      land in the Backblaze bucket and download. Then download the two files
      from the previous step - they live in Supabase Storage and must still
      work.
- [ ] **Rotate the two Backblaze keys pasted in chat** (app key and master
      key) in the Backblaze dashboard. Create a new **bucket-scoped**
      application key, put it in Vercel, and confirm the old keys are
      deleted. Never a master key for the app.
- [ ] **Supabase project access.** The connected Supabase account was refused
      access to `jskzfuypxjoxidxigdjq` (403) at hand-off. Reconnect the
      Supabase app with an account that can open that project, or confirm
      the next three boxes by hand in the SQL editor.
- [ ] **Migrations 0012 and 0013 applied.** In Supabase -> SQL editor, run
      `drizzle/migrations/0012_rls_lockdown.sql` and
      `drizzle/migrations/0013_file_storage.sql` if they are not already in
      place. 0013 creates the private `attachments` bucket and makes
      `files.b64` optional; without it, attachments over ~3 MB fail on the
      Supabase driver.
- [ ] **Supabase auth URLs.** Authentication -> URL Configuration: Site URL
      `https://mitigo-seven.vercel.app`; redirect URLs include
      `https://mitigo-seven.vercel.app/auth/callback` and
      `https://mitigo-seven.vercel.app/invite/*`. Also keep the localhost
      entries for `npm run dev`.
- [ ] **Vercel env for mail (optional, keeps invites working).** Add either
      `MITIGO_RESEND_API_KEY` + `MITIGO_MAIL_FROM`, or the five
      `MITIGO_SMTP_*` variables. Without them invites and password resets stay
      in-app only.
- [ ] **Leftover Vercel project.** `mitigo-d6v2`
      (`prj_cBdw0HP2EaerDvZuTu7GQPDtLlQE`) fails every PR with
      `STATIC_BUILD_NO_OUT_DIR`. Confirm it is unused, then delete it or
      disconnect its repo so it stops reddening PR checks.

## P1 - Repo gates so the codebase cannot silently rot (~1.5 h)

- [ ] **CI runs lint.** `.github/workflows/ci.yml` currently runs only
      `npm test` and `npm run build`. Add a `Lint` step after install.
      It will fail until the two fixes below are done, so do them in the same
      PR.
- [ ] **Run the formatter once.** `npm run format` fixes 9,032 of the 9,219
      lint errors (all `prettier/prettier`). Commit it alone as
      `style: prettier pass` so review is trivial.
- [ ] **Fix the remaining real lint errors.** 182 `no-explicit-any`, 5
      `no-empty`, 6 `react-refresh/only-export-components`. Either fix or
      downgrade to warnings in `eslint.config.js` with a comment; do not leave
      the lint step red.
- [ ] **CI runs the QA scripts.** Add a `QA` step (`npm run qa`) to `ci.yml`.
      They need a dev server on port 5173, so either start `npm run dev` in a
      background step and wait for the port, or leave QA as a local gate and
      write that in `checks.md`. Decide and record it.
- [ ] **CI runs the route catalog check.** `node scripts/route-catalog.mjs`
      should fail the build when a route is added without regenerating the
      catalog. Check whether it has a `--check` mode; if not, add one.
- [ ] **Typecheck step.** `npx tsc --noEmit` is not in CI. Add it once its
      error count is known and addressed (or scope `tsconfig.json` to
      `src/**/*.ts{,x}` without the generated files if that is what fails).
- [ ] **Branch protection on `main`.** Require the CI check and CodeQL to pass
      and require a PR. This is the item `todo.md` listed as optional; it is
      not optional once there is a live deployment.
- [ ] **Dependabot queue.** 7 open PRs (#72-#78) are stacked and unmerged.
      Triage them today: merge the safe minor/patch bumps, close the major
      ones (`typescript` 5.9 -> 7.1, `react-resizable-panels` 4.12 -> 4.28)
      or pin them with a note. Leaving them open forever is noise.
- [ ] **`checks.md` is stale.** It says 290/290 tests; the suite is 335.
      Make it say "current count from `npm test`" instead of a fixed number,
      and add the B2 and storage-cap boxes to it.

## P2 - Codebase health, the parts that will hurt later (~2-3 h)

Not a rewrite. Pick the two highest-value items and ship them; the rest is
next week.

- [ ] **Split `src/mitigo/api.server.js` (3,282 lines).** It is every route in
      one file. Move the attachment/storage routes (usage, caps, ticket,
      register, download, delete, B2 calls) into
      `src/mitigo/routes/files.server.js` and the storage helper into
      `storage.server.js`. Keep the router import order identical; no
      behaviour change. The existing test suite is the safety net.
- [ ] **Split `src/mitigo/guest.js` (1,606 lines)** the same way afterwards,
      or at least move the guest storage twin next to the server one so the
      two caps implementations cannot drift.
- [ ] **One source of truth for limits.** `maxFilesPerReport`, `maxFileSizeMb`,
      `storageQuotaMb` defaults are written out in `api.server.js`,
      `guest.js` and `StorageCard.jsx`. Move them into `storage-caps.js`
      (already imported by all three) and read them from there.
- [ ] **A single server error helper.** `api.server.js` catches and logs in
      one place (`API error METHOD code message`). Add the request id and the
      route, never the body or a token, so a production failure can be traced
      from Vercel logs.
- [ ] **Keep migrations and `supabase/schema.sql` in lockstep.** After any
      migration change run `node scripts/build-schema-sql.mjs`; add that to
      `checks.md` if it is not there.
- [ ] **One green test per new bug fix.** Every fix tomorrow gets a test in
      `src/test/`, added in the same PR.

## P3 - Operations: know it is up, know how to undo (~1 h)

- [ ] **Database backup taken today.** Supabase free tier has no PITR. Export
      the schema and data, or run one Mitigo backup destination, and keep the
      file somewhere off Vercel.
- [ ] **Rollback instruction written down.** In `docs/VERCEL.md`: "if
      production is bad, Vercel -> Deployments -> previous READY -> Promote".
      Name the current known-good deployment. One line, no essay.
- [ ] **Keep-awake check.** Supabase free projects pause after a week idle.
      The app has a keep-awake ping; confirm it is actually scheduled on the
      deployment, or note in `docs/GOLIVE.md` that it is not and the project
      needs a manual visit.
- [ ] **Health history is flowing.** `GET /api/public/health-history` should
      return samples after a day of traffic; if it is empty, the keep-awake /
      probe path is not running.
- [ ] **`todo.md` is out of date.** It still says "the app is run locally, so
      there is no domain or hosting provider". It is on Vercel now. Update
      sections 1-4 to match `docs/VERCEL.md` and mark done boxes.

## Done when

- [ ] `https://mitigo-seven.vercel.app/api/health` is green with
      `storage.driver: "b2"`.
- [ ] One >2 MB file uploaded to B2 downloads, and one pre-switch file from
      Supabase still downloads.
- [ ] `ci.yml` runs test, build, lint and the route catalog check, all green,
      and `main` is protected.
- [ ] `npm run lint` is clean (or only documented warnings).
- [ ] The two Backblaze keys from chat are rotated and the new key is
      bucket-scoped.
- [ ] No feature PR was opened.
