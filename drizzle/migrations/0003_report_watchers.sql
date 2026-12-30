create table public.report_watchers (
  report_id text not null references public.reports(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (report_id, user_id)
);

create index on public.report_watchers (user_id);
