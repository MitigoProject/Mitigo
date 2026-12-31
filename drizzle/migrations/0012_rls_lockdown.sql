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
