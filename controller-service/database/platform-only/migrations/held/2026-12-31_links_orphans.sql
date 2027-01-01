-- Rows whose parent was deleted while live had no links. HELD, nothing loads this folder: move it one folder up in the
-- release after the 2026-12-31_links_* files, with links_validate.sql. By then the hourly clean-up has removed the calls that
-- have a recording (outreach/lost-calls.ts); one still here keeps its row, the only place that names the file.
-- A link with far more rows than were counted on 31 Dec is left alone and named. A wallet hold of a purged store stays, it
-- is a record of money. Safe to run twice.
SET lock_timeout = '3s';
DO $$
DECLARE l record; gone text; n bigint;
BEGIN
  FOR l IN SELECT * FROM (VALUES
    ('workflow_run_logs', 'run_id', 'workflow_runs', 1481, 'delete'),
    ('workflow_steps', 'run_id', 'workflow_runs', 263, 'delete'),
    ('outreach_events', 'contact_id', 'outreach_contacts', 543, 'delete'),
    ('outreach_messages', 'contact_id', 'outreach_contacts', 21, 'delete'),
    ('outreach_calls', 'contact_id', 'outreach_contacts', 37, 'delete'),
    ('outreach_calls', 'workflow_run_id', 'workflow_runs', 35, 'empty'),
    ('outreach_jobs', 'contact_id', 'outreach_contacts', 44, 'delete'),
    ('outreach_agent_runs', 'contact_id', 'outreach_contacts', 107, 'delete'),
    ('team_wa_conversations', 'contact_id', 'outreach_contacts', 2, 'empty'),
    ('showcase_preview_tokens', 'site_id', 'showcase_sites', 35, 'delete'),
    ('showcase_leads', 'site_id', 'showcase_sites', 1, 'delete'),
    ('showcase_sessions', 'site_id', 'showcase_sites', 1, 'delete'),
    ('admin_session_auth', 'admin_id', 'admins', 8, 'delete'),
    ('admin_agent_conversations', 'admin_id', 'admins', 5, 'delete'),
    ('admin_notifications', 'recipient_admin_id', 'admins', 2, 'delete'),
    ('team_channel_members', 'admin_id', 'admins', 1, 'delete'),
    ('team_meeting_attendees', 'admin_id', 'admins', 1, 'delete'),
    ('auth_session_keys', 'session_id', 'auth_sessions', 1, 'delete'),
    ('social_recurring_runs', 'recurring_id', 'social_recurring_posts', 6, 'delete'),
    ('tenant_compute', 'tenant_id', 'tenants', 7, 'delete'),
    ('admin_mobiles', 'tenant_id', 'tenants', 2, 'delete'),
    ('site_studio_sessions', 'tenant_id', 'tenants', 1, 'empty')
  ) AS v(child, col, parent, counted, what) LOOP
    gone := format('x.%1$I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.%2$I y WHERE y.id = x.%1$I)', l.col, l.parent);
    IF l.child = 'outreach_calls' AND l.what = 'delete' THEN gone := gone || ' AND x.recording_key IS NULL'; END IF;
    EXECUTE format('SELECT count(*) FROM public.%I x WHERE %s', l.child, gone) INTO n;
    IF n > l.counted * 2 + 20 THEN
      RAISE WARNING '%.%: % rows without a parent, % were counted; left alone', l.child, l.col, n, l.counted;
    ELSIF l.what = 'delete' THEN
      EXECUTE format('DELETE FROM public.%I x WHERE %s', l.child, gone);
    ELSE
      EXECUTE format('UPDATE public.%I x SET %I = NULL WHERE %s', l.child, l.col, gone);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
