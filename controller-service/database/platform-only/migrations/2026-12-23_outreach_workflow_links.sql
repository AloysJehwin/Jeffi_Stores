-- KPI views group calls and messages by workflow and version, and retention deletes runs after 30 days (the link is
-- then set to NULL). Copies each row's workflow and version from its run while the run is still there. Safe to run twice.
UPDATE public.outreach_calls c SET workflow_id = r.workflow_id, workflow_version_id = r.version_id
  FROM public.workflow_runs r WHERE r.id = c.workflow_run_id AND c.workflow_id IS NULL;
UPDATE public.outreach_messages m SET workflow_id = r.workflow_id, workflow_version_id = r.version_id
  FROM public.workflow_runs r WHERE r.id = m.workflow_run_id AND m.workflow_id IS NULL;
