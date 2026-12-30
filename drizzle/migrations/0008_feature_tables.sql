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
