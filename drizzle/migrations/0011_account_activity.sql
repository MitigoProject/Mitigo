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
