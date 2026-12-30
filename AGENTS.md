# Mitigo - agent and contributor notes

Plain npm project (no build-preset packages, no hosted-service lock-in).
Node 20+ required, 22 recommended (`.nvmrc`).

## Commands

- `npm install` - install (lockfile of record: `package-lock.json`)
- `npm run dev` - dev server
- `npm test` - Vitest suite in `src/test/`
- `npm run build` - production build (Cloudflare Worker); readable client JS (no obfuscation)
- `npm run build:docker` - Node-server build used by the Dockerfile
- `cd firebase-app && npm install && npm run build` - Firebase SPA build

## Rules

- Never commit secrets. Real `.env` files are gitignored; only `.env.example`
  templates (placeholders) are tracked. No hardcoded API keys anywhere -
  configuration comes from environment variables (see root `.env.example`
  and `firebase-app/.env.example`).
- All authorization is enforced server-side in `src/mitigo/api.server.js`
  (and by `firebase-app/firestore.rules` for the Firebase build). Never
  trust the browser for permission decisions.
- Keep `@pandatix/js-cvss` in `ssr.noExternal` in both vite configs, and
  never statically import it into always-loaded modules.
- The API page route is `/api-center`, not `/api` - `/api/*` belongs to the
  API catch-all (`src/routes/api/$.ts`). Do not rename it back.
- Edit files sequentially and verify with grep after each change; batched
  parallel edits have silently dropped changes before.
- After touching `src/mitigo/api.server.js`, run `node --check` on it.

## Pointers

- `CODEBASE.md` - file map of the whole repo
- `deployment.md` - deploy guides; `todo.md` - operator checklist + roadmap
- `SECURITY.md` - disclosure policy and out-of-scope list
