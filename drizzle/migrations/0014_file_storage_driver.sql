-- Remember which object-store bucket holds each attachment, so two buckets can
-- share the work (Backblaze B2 as the primary, Tigris as the overflow) and a
-- driver switch never strands a file.
--
-- The column holds the driver name ("b2" or "tigris") for a row whose bytes sit
-- in that object store. Rows uploaded before this migration keep the default ''
-- and are read the old way: the driver that is active now, then the legacy
-- Supabase Storage bucket. Nothing needs backfilling.
--
-- Safe to run repeatedly.

alter table public.files add column if not exists storage_driver text not null default '';

-- Usage is summed over `size`, and the spill-over decision compares that sum
-- with the primary bucket's allowance; the column keeps the per-bucket view
-- cheap when the deployment holds many files.
create index if not exists files_storage_driver_idx on public.files (storage_driver);
