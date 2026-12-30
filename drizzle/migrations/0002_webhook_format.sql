alter table public.webhooks add column if not exists format text not null default 'generic';
