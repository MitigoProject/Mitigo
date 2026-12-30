-- Go-live schema repairs (2026-12-30).
--
-- Found while standing up a fresh production database: the schema was missing
-- three columns the API reads and writes, so those features failed silently:
--   * reports.comments_disabled - GET /api/state selected it, the whole state
--     payload threw and fell back, and the "Disable comments" toggle never saved.
--   * assets.owner_name         - CSV asset import wrote a column that did not
--     exist, so every imported row was skipped.
--   * assets.credentials_enc    - project clone copied this column; it did not
--     exist, so cloned projects came back with no assets.
--
-- Safe to run repeatedly.

alter table public.reports add column if not exists comments_disabled boolean not null default false;
alter table public.reports add column if not exists scope text not null default '';
alter table public.assets add column if not exists owner_name text not null default '';
alter table public.assets add column if not exists credentials_enc text not null default '';
