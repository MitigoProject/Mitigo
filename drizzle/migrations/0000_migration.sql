create table public.profiles (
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
create table public.projects (
  id text primary key, name text not null, description text not null default '', prefix text not null default 'MTG',
  owner_id text not null, created_at timestamptz not null default now()
);
create table public.members (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, user_id text not null,
  role text not null, custom_role text not null default '', status text not null default 'active',
  invited_at timestamptz not null default now(), unique (project_id, user_id)
);
create table public.custom_roles (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, name text not null, perms jsonb not null default '[]'
);
create table public.invites (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, email text not null, role text not null,
  token text not null unique, expires_at timestamptz not null, status text not null default 'pending', invited_by text not null,
  created_at timestamptz not null default now()
);
create table public.assets (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, parent_id text, name text not null,
  type text not null default 'Other', url text not null default '', env text not null default 'Production', owner_id text not null default '',
  criticality text not null default 'Medium', stack text not null default '', scope text not null default '', creds text not null default '',
  created_at timestamptz not null default now()
);
create table public.reports (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, ref_id text not null, seq int not null,
  title text not null default '', asset_id text not null default '', endpoint text not null default '', type text not null default '',
  cwe text not null default '', owasp text not null default '', cve text not null default '', cvss text not null default '',
  cvss_version text not null default '3.1', cvss_vector text not null default '', severity text not null default 'Medium',
  status text not null default 'Draft', description text not null default '', impact text not null default '', steps text not null default '',
  poc text not null default '', remediation text not null default '', refs text not null default '', tags text not null default '',
  reporter_id text not null, assignee_id text not null default '', discovery_date text, due_date text, fix jsonb, reval jsonb,
  closed_at timestamptz, created_at timestamptz not null default now(), unique (project_id, seq)
);
create table public.report_history (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null references public.reports(id) on delete cascade, status text not null, who text not null,
  at timestamptz not null default now()
);
create table public.comments (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null references public.reports(id) on delete cascade, who text not null, text text not null,
  created_at timestamptz not null default now()
);
create table public.files (
  id text primary key, project_id text not null references public.projects(id) on delete cascade,
  report_id text not null references public.reports(id) on delete cascade, name text not null, mime text not null,
  b64 text not null, size int not null, uploaded_by text not null, created_at timestamptz not null default now()
);
create table public.notifications (
  id text primary key, user_id text not null, text text not null, report_id text, kind text not null default 'info',
  read boolean not null default false, created_at timestamptz not null default now()
);
create table public.audit (
  id text primary key, project_id text, who text not null, action text not null, item text not null default '',
  created_at timestamptz not null default now()
);
create table public.rules (
  project_id text primary key references public.projects(id) on delete cascade, data jsonb not null
);
create table public.api_keys (
  id text primary key, project_id text not null references public.projects(id) on delete cascade, name text not null,
  token_hash text not null, prefix text not null, created_by text not null, created_at timestamptz not null default now()
);
create table public.webhooks (
  id text primary key, project_id text references public.projects(id) on delete cascade, url text not null, events text not null default '',
  created_by text not null, created_at timestamptz not null default now()
);
create table public.sla_log (
  report_id text not null references public.reports(id) on delete cascade, day text not null, primary key (report_id, day)
);

create index on public.members (user_id);
create index on public.custom_roles (project_id);
create index on public.invites (project_id);
create index on public.invites (email);
create index on public.assets (project_id);
create index on public.report_history (project_id);
create index on public.comments (project_id);
create index on public.files (project_id);
create index on public.files (report_id);
create index on public.notifications (user_id, created_at desc);
create index on public.audit (project_id, created_at desc);
create index on public.api_keys (project_id);
create index on public.webhooks (project_id);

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
create function public.my_teammate_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select m2.user_id from public.members m1 join public.members m2 on m2.project_id = m1.project_id
  where m1.user_id = auth.uid()::text and m1.status = 'active' and m2.status = 'active'
$$;
revoke execute on function public.my_teammate_ids() from public, anon;
grant execute on function public.my_teammate_ids() to authenticated, service_role;

grant select on public.profiles to authenticated;
grant update (name, job_role, org, tz, skills, avatar_url, prefs, theme, onboarded) on public.profiles to authenticated;
create policy "profiles read self or teammates" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id::text in (select public.my_teammate_ids()));
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));