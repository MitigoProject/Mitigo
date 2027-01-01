# Internal operator checklist (B2 + Tigris, Filebase backup)

**Internal. Do not share.** These are the two checklist sections moved out of
the public-facing `docs/TOMORROW-CHECKLIST.md` when the repo switched to a
proprietary licence. Live-state items (bucket names, Vercel hosts, Pro plan
limits) belong here.

## B2 + Tigris stack (two buckets, one ceiling)

- [ ] Apply migration `0014_file_storage_driver.sql` (adds `files.storage_driver` and its index); the file row now records which bucket holds it
- [ ] `MITIGO_STORAGE_DRIVER=b2` plus the four `TIGRIS_*` values are set in Vercel (production + preview); the four keys are `sensitive`, never let them leak into a `VITE_` name
- [ ] `https://mitigo-seven.vercel.app/api/health` shows `storage: { driver: "b2", stack: ["b2", "tigris"] }` and no `overflowIncomplete`
- [ ] Upload a file over 2 MB: it lands in the B2 bucket (web console -> `mitigo-attachments`) and downloads again
- [ ] The Tigris bucket `mitigo-attachments-tigris` has the CORS rule (origin `https://mitigo-seven.vercel.app`, PUT/GET/HEAD/DELETE, expose `etag`) - the spill-over UI cannot upload to it until then
- [ ] The Settings -> Storage card shows the whole stack and the summed ceiling

## Database backup (pg_dump -> private Filebase bucket)

- [ ] Create a private Filebase bucket (console.filebase.com -> Buckets -> New bucket, name `mitigo-backup`, no dots; free plan allows one bucket) and copy the account's key pair (Access keys -> console.filebase.com/keys; Filebase issues one key pair per account, there is no Create button)
- [ ] GitHub -> Settings -> Secrets and variables -> Actions: add `SUPABASE_DB_URL` (Supabase Connect -> **Session pooler**, port 5432, user `postgres.<ref>`), `FILEBASE_KEY_ID`, `FILEBASE_SECRET_KEY`, `FILEBASE_BUCKET`
- [ ] Recommended: add `BACKUP_PASSPHRASE` (encrypts the dump with openssl AES-256-CBC + PBKDF2 before upload; keep it in a password manager, separately)
- [ ] Optional: variable `DB_BACKUP_KEEP` (default 8), secrets `FILEBASE_PREFIX` (default `mitigo-db`) and `FILEBASE_ENDPOINT` (default `https://s3.filebase.io`)
- [ ] Actions -> Database backup -> Run workflow: the job greens, `pg_restore --list` passed, and the object `mitigo-db/mitigo-db-<timestamp>.dump(.enc)` is in the bucket
- [ ] Restore drill: restore that file with `pg_restore` into a throwaway Supabase project (steps in `docs/DATABASE-BACKUP.md`), open a project and a finding, then delete the throwaway project
- [ ] Confirm the daily 03:17 UTC run is green the next morning and that the previous night's file is still there
