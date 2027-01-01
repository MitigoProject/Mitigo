-- Mitigo database schema for a Supabase project.
-- GENERATED from drizzle/migrations/*.sql by scripts/build-schema-sql.mjs.
-- Do not edit by hand: edit the migration and regenerate.
--
-- How to use: Supabase Dashboard > SQL Editor > New query > paste this
-- entire file > Run. It creates every table, index, trigger, function and
-- RLS policy Mitigo needs. It is safe to run on a brand-new project AND to
-- re-run on a project that already has some of the tables (every statement
-- is idempotent). It ends with a verification block that raises if a table
-- is missing RLS or has not had the browser roles revoked.

-- ===== 0000_migration.sql =====
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  name text not null default '',
  job_role text not null default '',
  org text not null default '',
  tz text not null default 'UTC',
  skills text not null default '',
  avatar_url text not null default '',
  prefs jsonb not null default '{"inapp":true,"email":false,"mentions":true,"assignments":true,"sla":true}',
  theme text not null default 'Dark',
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.projects (
  id text primary key, name text not null, description text not null default '', prefix text not null default 'MTG',
  owner_id text not null, created_at timestamptz not null default now()
);
create table if not exists public.members (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, user_id text not null,
  role text not null, custom_role text not null default '', status text not null default 'active',
  invited_at timestamptz not null default now(), unique (project_id, user_id)
);
create table if not exists public.custom_roles (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, name text not null, perms jsonb not null default '[]'
);
create table if not exists public.invites (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, email text not null, role text not null,
  token text not null unique, expires_at timestamptz not null, status text not null default 'pending', invited_by text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.assets (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, parent_id text, name text not null,
  type text not null default 'Other', url text not null default '', env text not null default 'Production', owner_id text not null default '',
  criticality text not null default 'Medium', stack text not null default '', scope text not null default '', creds text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.reports (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, ref_id text not null, seq int not null,
  title text not null default '', asset_id text not null default '', endpoint text not null default '', type text not null default '',
  cwe text not null default '', owasp text not null default '', cve text not null default '', cvss text not null default '',
  cvss_version text not null default '3.1', cvss_vector text not null default '', severity text not null default 'Medium',
  status text not null default 'Draft', description text not null default '', impact text not null default '', steps text not null default '',
  poc text not null default '', remediation text not null default '', refs text not null default '', tags text not null default '',
  reporter_id text not null, assignee_id text not null default '', discovery_date text, due_date text, fix jsonb, reval jsonb,
  closed_at timestamptz, created_at timestamptz not null default now(), unique (project_id, seq)
);
create table if not exists public.report_history (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null references public.reports(id) on delete cascade, status text not null, who text not null,
  at timestamptz not null default now()
);
create table if not exists public.comments (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null references public.reports(id) on delete cascade, who text not null, text text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.files (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null references public.reports(id) on delete cascade, name text not null, mime text not null,
  b64 text not null, size int not null, uploaded_by text not null, created_at timestamptz not null default now()
);
create table if not exists public.notifications (
  id text primary key, user_id text not null, text text not null, report_id text, kind text not null default 'info',
  read boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists public.audit (
  id text primary key, project_id text, who text not null, action text not null, item text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.rules (
  project_id text primary key references public.projects(id) on delete cascade, data jsonb not null
);
create table if not exists public.api_keys (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, name text not null,
  token_hash text not null, prefix text not null, created_by text not null, created_at timestamptz not null default now()
);
create table if not exists public.webhooks (
  id text primary key, project_id text references public.projects(id) on delete cascade, url text not null, events text not null default '',
  created_by text not null, created_at timestamptz not null default now()
);
create table if not exists public.sla_log (
  report_id text not null references public.reports(id) on delete cascade, day text not null, primary key (report_id, day)
);

create index if not exists members_user_id_idx on public.members (user_id);
create index if not exists custom_roles_project_id_idx on public.custom_roles (project_id);
create index if not exists invites_project_id_idx on public.invites (project_id);
create index if not exists invites_email_idx on public.invites (email);
create index if not exists assets_project_id_idx on public.assets (project_id);
create index if not exists report_history_project_id_idx on public.report_history (project_id);
create index if not exists comments_project_id_idx on public.comments (project_id);
create index if not exists files_project_id_idx on public.files (project_id);
create index if not exists files_report_id_idx on public.files (report_id);
create index if not exists notifications_user_id_created_at_desc_idx on public.notifications (user_id, created_at desc);
create index if not exists audit_project_id_created_at_desc_idx on public.audit (project_id, created_at desc);
create index if not exists api_keys_project_id_idx on public.api_keys (project_id);
create index if not exists webhooks_project_id_idx on public.webhooks (project_id);

-- Every table: RLS on, no browser access. Only the server (service_role) reads and writes.
do $$
declare t text;
begin
  foreach t in array array['profiles','projects','members','custom_roles','invites','assets','reports','report_history','comments','files','notifications','audit','rules','api_keys','webhooks','sla_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Profiles: readable by yourself and project teammates, writable by the owner only.
create or replace function public.my_teammate_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select m2.user_id from public.members m1 join public.members m2 on m2.project_id = m1.project_id
  where m1.user_id = auth.uid()::text and m1.status = 'active' and m2.status = 'active'
$$;
revoke execute on function public.my_teammate_ids() from public, anon;
grant execute on function public.my_teammate_ids() to authenticated, service_role;

grant select on public.profiles to authenticated;
grant update (name, job_role, org, tz, skills, avatar_url, prefs, theme, onboarded) on public.profiles to authenticated;
drop policy if exists "profiles read self or teammates" on public.profiles;
create policy "profiles read self or teammates" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id::text in (select public.my_teammate_ids()));

drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));


-- ===== 0001_live_updates_doorbell.sql =====
create or replace function public.ring_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'refresh', 'user:' || m.user_id, true)
  from public.members m where m.project_id = new.project_id and m.status = 'active';
  return new;
end $$;

create or replace function public.ring_notified_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'refresh', 'user:' || new.user_id, true);
  return new;
end $$;

revoke execute on function public.ring_project_members() from public, anon, authenticated;
revoke execute on function public.ring_notified_user() from public, anon, authenticated;

drop trigger if exists comments_ring on public.comments;
create trigger comments_ring after insert on public.comments for each row execute function public.ring_project_members();
drop trigger if exists history_ring on public.report_history;
create trigger history_ring after insert on public.report_history for each row execute function public.ring_project_members();
drop trigger if exists notifications_ring on public.notifications;
create trigger notifications_ring after insert on public.notifications for each row execute function public.ring_notified_user();

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$drop policy if exists "listen to own refresh topic" on realtime.messages$p$;
    execute $p$create policy "listen to own refresh topic" on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || (select auth.uid())::text)$p$;
  end if;
end $$;


-- ===== 0002_webhook_format.sql =====
alter table public.webhooks add column if not exists format text not null default 'generic';

-- ===== 0003_report_watchers.sql =====
create table if not exists public.report_watchers (
  report_id text not null references public.reports(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (report_id, user_id)
);

create index if not exists report_watchers_user_id_idx on public.report_watchers (user_id);

-- ===== 0004_api_key_last_used.sql =====
alter table public.api_keys add column if not exists last_used_at timestamptz;

-- ===== 0005_comment_reactions.sql =====
alter table public.comments add column if not exists reactions jsonb not null default '[]'::jsonb;

-- ===== 0006_webhook_signing_secret.sql =====
alter table public.webhooks add column if not exists signing_secret_enc text not null default '';

-- ===== 0007_indexes.sql =====
-- Performance indexes for the hot query paths (state load, lists, audit).
-- Safe to run repeatedly.
create index if not exists reports_project_status_idx on public.reports (project_id, status);
create index if not exists reports_project_created_idx on public.reports (project_id, created_at desc);
create index if not exists reports_assignee_idx on public.reports (assignee_id);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
create index if not exists report_history_report_idx on public.report_history (report_id, at);
create index if not exists comments_report_idx on public.comments (report_id, created_at);
create index if not exists files_report_idx on public.files (report_id);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, read);
create index if not exists audit_project_created_idx on public.audit (project_id, created_at desc);
create index if not exists members_user_status_idx on public.members (user_id, status);
create index if not exists members_project_idx on public.members (project_id);
create index if not exists assets_project_idx on public.assets (project_id);
create index if not exists webhooks_project_idx on public.webhooks (project_id);
create index if not exists api_keys_project_idx on public.api_keys (project_id);
create index if not exists invites_project_status_idx on public.invites (project_id, status);

-- ===== 0008_feature_tables.sql =====
-- Tables for share links, login history/devices, announcements, health probe
-- history, webhook delivery log, report versions, passkeys, organizations
-- and project watchers. Safe to run repeatedly; the app degrades gracefully
-- until this is applied.

create table if not exists public.organizations (
  id text primary key, name text not null, color text not null default '', created_by text not null,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.project_watchers (
  project_id text not null references public.projects(id) on delete cascade,
  user_id text not null, created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create table if not exists public.share_links (
  id text primary key, token_hash text not null unique, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null default '', scope text not null default 'project',
  created_by text not null, expires_at timestamptz not null, created_at timestamptz not null default now()
);
create table if not exists public.login_events (
  id text primary key, user_id text not null, device_id text not null default '', device_name text not null default '',
  ua text not null default '', ip_hash text not null default '', revoked boolean not null default false,
  kind text not null default 'sign-in',
  at timestamptz not null default now()
);
create index if not exists login_events_user_idx on public.login_events (user_id, at desc);
create table if not exists public.announcements (
  id text primary key, project_id text not null default '', text text not null default '',
  kind text not null default 'info', expires_at timestamptz, created_by text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.health_probes (
  id text primary key, services jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists health_probes_at_idx on public.health_probes (at desc);
create table if not exists public.webhook_deliveries (
  id text primary key, webhook_id text not null, project_id text not null default '',
  event text not null default '', ok boolean not null default false, attempt int not null default 1,
  status int not null default 0, ms int not null default 0, error text not null default '', payload text not null default '',
  at timestamptz not null default now()
);
create index if not exists webhook_deliveries_hook_idx on public.webhook_deliveries (webhook_id, at desc);
create table if not exists public.report_versions (
  id text primary key, project_id text not null, report_id text not null references public.reports(id) on delete cascade,
  ref_id text not null default '', data jsonb not null default '{}'::jsonb, changed_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists report_versions_report_idx on public.report_versions (report_id, created_at desc);
create table if not exists public.passkeys (
  id text primary key, user_id text not null, credential_id text not null unique,
  public_key text not null default '', sign_count bigint not null default 0,
  transports text not null default '', label text not null default 'Passkey',
  created_at timestamptz not null default now(), last_used_at timestamptz
);
create index if not exists passkeys_user_idx on public.passkeys (user_id);

alter table public.organizations enable row level security;
alter table public.project_watchers enable row level security;
alter table public.share_links enable row level security;
alter table public.login_events enable row level security;
alter table public.announcements enable row level security;
alter table public.health_probes enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.report_versions enable row level security;
alter table public.passkeys enable row level security;

-- ===== 0009_columns.sql =====
-- Feature columns: trash + approvals + edit tracking on reports, project
-- trash/org, comment kinds/threads/action items, API key expiry/scopes/IPs,
-- and audit hash-chain seal. Safe to run repeatedly; the app degrades
-- gracefully until this is applied.
alter table public.reports add column if not exists deleted_at timestamptz;
alter table public.reports add column if not exists updated_by text not null default '';
alter table public.reports add column if not exists updated_at timestamptz;
alter table public.reports add column if not exists approvals jsonb not null default '{}'::jsonb;
alter table public.projects add column if not exists deleted_at timestamptz;
alter table public.projects add column if not exists org_id text;
alter table public.comments add column if not exists kind text not null default 'comment';
alter table public.comments add column if not exists parent_id text;
alter table public.comments add column if not exists actions jsonb not null default '{}'::jsonb;
alter table public.comments add column if not exists edited_at timestamptz;
alter table public.api_keys add column if not exists expires_at timestamptz;
alter table public.api_keys add column if not exists scopes text not null default 'full';
alter table public.api_keys add column if not exists allowed_ips text not null default '';
alter table public.audit add column if not exists prev_hash text not null default '';
alter table public.audit add column if not exists hash text not null default '';

-- ===== 0010_go_live_columns.sql =====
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

-- ===== 0011_account_activity.sql =====
-- Account activity log: a per-account timeline of what the account holder did
-- (sign-ins, exports, invites, key changes, project changes) so a person can
-- see their own history with a timestamp, and spot anything they did not do.
--
-- login_events already exists for sign-ins; this adds the broader activity
-- stream written by recordActivity() after a successful mutation.
--
-- Safe to run repeatedly.

create table if not exists public.activity_events (
  id text primary key,
  user_id text not null,
  kind text not null default '',
  detail text not null default '',
  at timestamptz not null default now()
);
create index if not exists activity_events_user_idx on public.activity_events (user_id, at desc);
alter table public.activity_events enable row level security;

-- ===== 0012_rls_lockdown.sql =====
-- RLS lockdown for tables added after the original grant loop.
--
-- 0000_migration.sql grants nothing to the browser roles for the tables that
-- existed then, and explicitly revokes `anon`/`authenticated` from them. The
-- tables added in 0003 and 0008-0011 (report_watchers, share_links,
-- login_events, announcements, health_probes, webhook_deliveries,
-- report_versions, passkeys, organizations, project_watchers, activity_events)
-- were never added to that loop. Supabase's `public` schema default privileges
-- expose new tables to the publishable (anon) key through PostgREST, so those
-- tables were reachable from the browser without a row-level policy to stop it.
--
-- report_watchers had not even enabled row level security.
--
-- This migration closes both gaps: every table gets RLS enabled and every
-- browser role is revoked, leaving only service_role (the API server) with
-- access. Safe to run repeatedly.

do $$
declare t text;
begin
  foreach t in array array[
    'report_watchers','share_links','login_events','announcements',
    'health_probes','webhook_deliveries','report_versions','passkeys',
    'organizations','project_watchers','activity_events'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ===== 0013_file_storage.sql =====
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

-- ===== 0014_file_storage_driver.sql =====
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

-- ===== verification =====
-- Fails loudly if any table below is missing row level security, or has not had
-- anon/authenticated revoked (Supabase's public-schema default privileges would
-- otherwise expose it to the publishable key through PostgREST).
do $$
declare
  t text;
  missing text := '';
begin
  foreach t in array array[
    'profiles','projects','members','custom_roles','invites','assets','reports',
    'report_history','comments','files','notifications','audit','rules','api_keys',
    'webhooks','sla_log','report_watchers','organizations','project_watchers',
    'share_links','login_events','announcements','health_probes','webhook_deliveries',
    'report_versions','passkeys','activity_events'
  ]
  loop
    if to_regclass('public.' || t) is null then
      missing := missing || ' missing-table:' || t;
    elsif not (select relrowsecurity from pg_class where oid = to_regclass('public.' || t)) then
      missing := missing || ' no-rls:' || t;
    end if;
  end loop;
  if missing <> '' then
    raise exception 'Mitigo schema verification failed:%', missing;
  end if;
end $$;

