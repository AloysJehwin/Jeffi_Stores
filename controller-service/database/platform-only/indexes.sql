-- controller-service: platform-only indexes (flagship DB only, never a store tenant's). Load order comes from scripts/db-files.mjs.

CREATE INDEX IF NOT EXISTS idx_platform_invoices_tenant ON public.platform_invoices (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_service_approvals_pending ON public.tenant_service_approvals (status, requested_at) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_outreach_contacts_due ON public.outreach_contacts (program, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_outreach_contacts_phone ON public.outreach_contacts (phone);
CREATE INDEX IF NOT EXISTS idx_outreach_contacts_list ON public.outreach_contacts (list_id);
CREATE INDEX IF NOT EXISTS idx_outreach_calls_contact ON public.outreach_calls (contact_id);
CREATE INDEX IF NOT EXISTS idx_outreach_calls_provider ON public.outreach_calls (provider_call_id);
CREATE INDEX IF NOT EXISTS idx_outreach_events_contact ON public.outreach_events (contact_id);
CREATE INDEX IF NOT EXISTS idx_outreach_events_created ON public.outreach_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outreach_messages_contact ON public.outreach_messages (contact_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_skills_slug ON public.outreach_skills (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), slug);
CREATE INDEX IF NOT EXISTS idx_outreach_skill_versions_skill ON public.outreach_skill_versions (skill_id, version DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_agent_runs_open ON public.outreach_agent_runs (contact_id) WHERE status IN ('active', 'handed_off');
CREATE INDEX IF NOT EXISTS idx_outreach_agent_runs_contact ON public.outreach_agent_runs (contact_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_outreach_agent_tasks_due ON public.outreach_agent_tasks (status, due_at);
CREATE INDEX IF NOT EXISTS idx_outreach_agent_tasks_contact ON public.outreach_agent_tasks (contact_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_jobs_dedupe ON public.outreach_jobs (skill_id, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_jobs_due ON public.outreach_jobs (status, due_at);
CREATE INDEX IF NOT EXISTS idx_outreach_jobs_skill ON public.outreach_jobs (skill_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outreach_jobs_contact ON public.outreach_jobs (contact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outreach_jobs_list ON public.outreach_jobs (list_id) WHERE list_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_agent_runs_job ON public.outreach_agent_runs (job_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_controller_users_email ON public.controller_users (email);
CREATE INDEX IF NOT EXISTS idx_controller_users_invite_token ON public.controller_users (invite_token_hash) WHERE invite_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_controller_passkeys_user ON public.controller_passkeys (user_id);
CREATE INDEX IF NOT EXISTS idx_controller_recovery_codes_user ON public.controller_recovery_codes (user_id) WHERE (used_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_controller_sessions_user ON public.controller_sessions (user_id) WHERE (revoked_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_controller_certificates_user ON public.controller_certificates (user_id);
CREATE INDEX IF NOT EXISTS idx_controller_audit_log_created ON public.controller_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_controller_audit_log_actor ON public.controller_audit_log (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_controller_audit_log_entity ON public.controller_audit_log (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_access_grants_user ON public.access_grants (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_grants_expiry ON public.access_grants (expires_at) WHERE (state = 'active' AND expires_at IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_access_grants_open ON public.access_grants (user_id, connector, target) WHERE (state = ANY (ARRAY['requested'::text, 'approved'::text, 'active'::text, 'revoking'::text]));
CREATE INDEX IF NOT EXISTS idx_access_grants_retry ON public.access_grants (next_attempt_at) WHERE (origin = 'role' AND state = 'failed');
CREATE INDEX IF NOT EXISTS idx_team_activity_events_user ON public.team_activity_events (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_team_activity_events_system ON public.team_activity_events (system, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_outreach_messages_workflow_run ON public.outreach_messages (workflow_run_id) WHERE workflow_run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_calls_workflow_run ON public.outreach_calls (workflow_run_id) WHERE workflow_run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_contacts_tenant ON public.outreach_contacts (tenant_id) WHERE tenant_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_team_dev_logins_device ON public.team_dev_logins (device_code_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_team_dev_logins_code ON public.team_dev_logins (user_code) WHERE (status = 'pending');
CREATE UNIQUE INDEX IF NOT EXISTS idx_team_dev_tokens_hash ON public.team_dev_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_team_dev_tokens_user ON public.team_dev_tokens (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ctl_team_channel_members_admin ON public.ctl_team_channel_members (admin_id);
CREATE INDEX IF NOT EXISTS idx_ctl_team_messages_channel_created ON public.ctl_team_messages (channel_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_ctl_team_messages_thread ON public.ctl_team_messages (thread_root_id) WHERE (thread_root_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ctl_team_messages_pinned ON public.ctl_team_messages (channel_id, pinned_at DESC) WHERE (pinned_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ctl_team_channels_last_message ON public.ctl_team_channels (last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_ctl_team_meetings_starts ON public.ctl_team_meetings (starts_at) WHERE ((status)::text = 'scheduled'::text);
CREATE INDEX IF NOT EXISTS idx_ctl_team_meeting_attendees_admin ON public.ctl_team_meeting_attendees (admin_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_contacts_place ON public.outreach_contacts (program, place_id) WHERE place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_contacts_place_fetched ON public.outreach_contacts (place_fetched_at) WHERE place_fetched_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_place_searches_created ON public.outreach_place_searches (created_at DESC);
