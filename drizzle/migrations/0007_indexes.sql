-- Performance indexes for the hot query paths (state load, lists, audit).
-- Safe to run repeatedly.
create index if not exists reports_project_status_idx on public.reports (project_id, status);
create index if not exists reports_project_created_idx on public.reports (project_id, created_at desc);
create index if not exists reports_assignee_idx on public.reports (assignee_id);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
create index if not exists report_history_report_idx on public.report_history (report_id, at);
create index if not exists comments_report_idx on public.comments (report_id, created_at);
create index if not exists files_report_idx on public.files (report_id);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, read);
create index if not exists audit_project_created_idx on public.audit (project_id, created_at desc);
create index if not exists members_user_status_idx on public.members (user_id, status);
create index if not exists members_project_idx on public.members (project_id);
create index if not exists assets_project_idx on public.assets (project_id);
create index if not exists webhooks_project_idx on public.webhooks (project_id);
create index if not exists api_keys_project_idx on public.api_keys (project_id);
create index if not exists invites_project_status_idx on public.invites (project_id, status);
