alter table public.comments add column if not exists reactions jsonb not null default '[]'::jsonb;
