# Mitigo on Firebase (Spark-friendly SPA)

A client-side Single Page Application version of the Mitigo vulnerability
tracker, built exactly to the Firebase setup spec: everything that can run
in the browser runs in the browser against the Firebase client SDK, and the
database is secured with Firestore Security Rules. No Cloud Functions, so it
stays on the free Spark plan.

The original Supabase/TanStack app in this repo is untouched. This folder is
a separate deployable app with its own `package.json`.

## Architecture

- **Auth:** Firebase Authentication. Email/Password plus Google
  (`signInWithPopup`). A `users/{uid}` profile doc is created on first sign-in.
- **Database:** Cloud Firestore, accessed directly from the browser with
  `onSnapshot()` listeners (realtime dashboard stats, project report lists,
  comment threads).
- **Security:** `firestore.rules` in this folder. Signed-in members only;
  project membership controls reads; only owners/managers manage members;
  members may only bump the report-reference counter outside manager updates;
  report identity fields (project, reporter, ref, createdAt) are immutable;
  comments are immutable once posted.
- **Hosting:** Firebase Hosting serves `dist/`, rewrites all routes to
  `index.html` (SPA), and sets immutable caching for hashed JS/CSS plus
  baseline security headers. Config lives in the repo-root `firebase.json`.

Data model:

- `users/{uid}` — email, displayName, photoURL, createdAt (private to the owner)
- `emailDirectory/{email}` — `{ uid }`; exact-match lookup for adding a member by email, list disabled
- `projects/{pid}` — name, description, prefix (MTG), ownerId, memberIds[],
  managers[], members[{id,email,role}], nextRef counter, timestamps
- `reports/{rid}` — projectId, refId (MTG-0001…), title, severity, status,
  type, description, assetName, assigneeId/Email, cve, reporterId/Email,
  createdAt, updatedAt, closedAt
- `reports/{rid}/comments/{cid}` — authorId, authorEmail, text, createdAt

Report reference numbers are allocated with a Firestore transaction that
increments `projects.nextRef`, so IDs never collide even when two members
file at the same time.

## One-time Firebase console setup

Project: **Mitigo** (`mitigo-1bba9`).

1. **Authentication > Sign-in method**: enable **Email/Password** and
   **Google**. (Google needs no extra keys; Firebase handles the OAuth client.)
2. **Authentication > Settings > Authorized domains**: make sure
   `mitigo-1bba9.web.app` and `localhost` are present (defaults usually are).
3. That's it. **No web config to paste**: when the site is served by Firebase
   Hosting, `src/firebase.js` reads `/__/firebase/init.json` (a URL Hosting
   reserves and fills in for you). `VITE_FIREBASE_*` env vars still override it
   for local dev or another project.

## Develop locally

```bash
cd firebase-app
npm install
npm run dev          # http://localhost:5174
```

Against the Emulator Suite instead (no production data touched):

```bash
# from repo root, one terminal:
firebase emulators:start --only auth,firestore,hosting

# second terminal:
cd firebase-app
VITE_FIREBASE_EMULATORS=true npm run dev
```

Create a user in the Auth emulator UI (http://127.0.0.1:4000), then sign in
with it in the app. Google sign-in pops a real Google window and does not go
through the Auth emulator, so test Google only against the real project.

## Deploy

From the **repo root** (firebase.json and .firebaserc live there):

```bash
cd firebase-app && npm install && npm run build && cd ..
firebase login
firebase deploy --only hosting,firestore:rules,firestore:indexes
```

Or one command: `make firebase-deploy` (= `npm run firebase:deploy`).

Live at https://mitigo-1bba9.web.app afterwards — on the **free Spark plan**
(no Blaze, no card). This build is a static SPA, so it needs no Cloud
Functions, no Cloud Run and no server: Hosting + Firestore + Auth are all
free on Spark.

`firestore.indexes.json` ships the one composite index the dashboard query
needs (`projects` where `memberIds array-contains` + `orderBy createdAt`).

CI alternative: `.github/workflows/firebase-deploy.yml` (manual trigger).
Create a CI token once with `firebase login:ci`, add it as the repo secret
`FIREBASE_TOKEN`, then run the workflow from the Actions tab.

## Email the app sends (Spark limits)

Firebase Auth sends these from its own address, so nothing to configure and
nothing to pay — but the free daily caps are low:
https://firebase.google.com/docs/auth/limits

| Email | Spark (free) | Blaze |
|---|---|---|
| Password reset ("Forgot password?") | 150/day | 10,000/day |
| Email verification | 1,000/day | 100,000/day |
| Email-link sign-in (passwordless) | **5/day** | 25,000/day |
| Phone/SMS codes | not available on Spark | pay as you go |

So password reset is fine for free; passwordless email-link sign-in is
practically unusable on Spark, and SMS codes need Blaze. "One-time codes"
over email are not what Firebase sends by default — it sends a reset **link**.

## First-deploy gotchas (Spark)

- **Firestore database must exist first.** Firebase console → Firestore
  Database → **Create database** → **Native mode** → pick a region. Deploying
  rules/indexes to a project with no database fails. On Spark you get one free
  database (1 GiB, 50K reads / 20K writes per day).
- **`Site not found` / `site mitigo-1bba9 does not exist`.** Create the
  Hosting site once: `firebase hosting:sites:create mitigo-1bba9`, or delete the
  `"site"` line from `firebase.json` to deploy to the default site
  (`<project-id>.web.app`).
- **`Permission denied` on sign-in popup.** Add `mitigo-1bba9.web.app` under
  Authentication → Settings → Authorized domains.

## Notes

- The Firebase web `apiKey` and app IDs are public client identifiers by
  design (they come from `/__/firebase/init.json` or `VITE_FIREBASE_*`, never
  committed). Firestore Security Rules are the security boundary; restrict the
  key in Google Cloud Console (HTTP referrer limits) if you want an extra layer.
- Spark plan limits are respected: no Cloud Functions, no Storage. File
  attachments are intentionally not part of this Firebase build.
- The hosting site onboards automatically on first deploy to
  `mitigo-1bba9.web.app`.
