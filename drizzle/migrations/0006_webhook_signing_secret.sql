alter table public.webhooks add column if not exists signing_secret_enc text not null default '';
