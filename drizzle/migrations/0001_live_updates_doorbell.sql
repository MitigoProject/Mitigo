create function public.ring_project_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'refresh', 'user:' || m.user_id, true)
  from public.members m where m.project_id = new.project_id and m.status = 'active';
  return new;
end $$;

create function public.ring_notified_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'refresh', 'user:' || new.user_id, true);
  return new;
end $$;

revoke execute on function public.ring_project_members() from public, anon, authenticated;
revoke execute on function public.ring_notified_user() from public, anon, authenticated;

create trigger comments_ring after insert on public.comments for each row execute function public.ring_project_members();
create trigger history_ring after insert on public.report_history for each row execute function public.ring_project_members();
create trigger notifications_ring after insert on public.notifications for each row execute function public.ring_notified_user();

create policy "listen to own refresh topic" on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || (select auth.uid())::text);