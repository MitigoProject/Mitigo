# Vercel hosting (removed)

Mitigo no longer ships a public-hosting target. `vercel.json`, the Vercel
build instructions and the workflows that kept the deployment fresh were
removed from this repository. The app is run locally against your own Supabase
project.

See:

- [`deployment.md`](../deployment.md): the local setup guide
- [`docs/SITE-INFRASTRUCTURE.md`](SITE-INFRASTRUCTURE.md): full reference for
  env vars, auth, API surface, data model, limits and quotas
- [`docs/GUIDE.md`](GUIDE.md): history of what the Vercel deployment did

If you ever need a hosted copy, run `npm run build` and deploy the resulting
`.output/` yourself with `NITRO_PRESET` set to the preset your host requires.
Nothing in the repo does that for you.
