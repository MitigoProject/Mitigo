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
