-- Attachment bodies move out of the database into Supabase Storage.
--
-- public.files keeps the metadata row (name, mime, size, who uploaded it) but
-- b64 becomes optional: new uploads are written straight from the browser to
-- the private "attachments" bucket, which both keeps large files out of the
-- Postgres row and lifts the API's request-body ceiling. Rows uploaded before
-- this migration keep their b64 body, so nothing needs backfilling.
--
-- Safe to run repeatedly.

alter table public.files alter column b64 drop not null;
alter table public.files add column if not exists storage_path text not null default '';

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

-- No storage policies are created: only the service role (the API server) and
-- short-lived signed URLs minted by that server can read or write the bucket.
-- That keeps the bucket unreachable from the browser's publishable key.
