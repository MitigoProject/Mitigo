# Mitigo internal administration

**Internal. Do not share.** This folder documents how the production instance of
Mitigo is actually operated: accounts, hosts, buckets, keys, deployment and the
places where data lives. It is written for the owner and for collaborators who
have been given access to it explicitly. It does not belong in screenshots,
support tickets, or public issues.

Nothing in this folder contains a secret value. Every credential, project ref
and account identifier is referred to by its **name only**; the values live in
the password manager and the Vercel/Supabase dashboards. If a value ever has to
be written down, it goes into the password manager, never into this repository.

## What to read first

| Document | What it answers |
| --- | --- |
| [INFRASTRUCTURE.md](INFRASTRUCTURE.md) | The whole production picture: every host, service, domain, account, what runs where and what breaks if it is lost. Includes the system and storage diagrams. |
| [RUNBOOK.md](RUNBOOK.md) | Day-two operations: deploy, roll back, rotate a key, restore a backup, respond to an incident, who does what. |
| [CHECKLIST.md](CHECKLIST.md) | Internal checklist for the storage stack and the database backup (bucket names, hosts, verification steps). |
| [ENGINEERING-LOG.md](ENGINEERING-LOG.md) | Chronological engineering log and architecture notes, moved out of the public `docs/` folder. |
| [../GOLIVE.md](../GOLIVE.md) | The go-live verification checklist (operator-facing, still useful day to day). |
| [../FULL-PRODUCTION.md](../FULL-PRODUCTION.md) | Production manual: env vars, auth, mail, ports, monitoring. |
| [../DATABASE-BACKUP.md](../DATABASE-BACKUP.md) | The nightly database backup: setup, secrets, restore. |

## Who has access

Only the repository owner (`alham-rizvi`) and people the owner adds as GitHub
collaborators can read this folder. There are no other technical users of this
instance: the app is single-tenant, run by the owner for one organisation.

## How to contribute to this folder

- Facts only: host names, service names, bucket names, regions, limits.
- Never a key, token, password, connection string, project ref, database id, or
  deployment id. Those belong in the password manager and the dashboards.
- When something changes in production (a new bucket, a moved host, a rotated
  key), update `INFRASTRUCTURE.md` in the same change as the code. The diagrams
  in `INFRASTRUCTURE.md` are the source of truth for the topology.

## The one-paragraph version

The app is a TanStack Start (SSR React) package rendered by Nitro and hosted on
Vercel Hobby (`mitigo-seven.vercel.app`). Data lives in one Supabase project
(Postgres + Auth). Attachment bytes live in Backblaze B2 (primary) with Tigris
as overflow, and the database is dumped nightly by a GitHub Actions workflow
into a private Filebase bucket. There is no queue, no cache, no microservice
and no other database. The long-form detail is in `INFRASTRUCTURE.md`.
