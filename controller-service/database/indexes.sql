-- controller-service: indexes. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: idx_admin_agent_actions_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_actions_admin ON public.admin_agent_actions USING btree (admin_id, proposed_at DESC);



--
-- Name: idx_admin_agent_actions_conv; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_actions_conv ON public.admin_agent_actions USING btree (conversation_id, proposed_at DESC);



--
-- Name: idx_admin_agent_actions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_actions_status ON public.admin_agent_actions USING btree (status, proposed_at DESC);


--
-- Name: uq_delhivery_pickup_locations_tenant_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_delhivery_pickup_locations_tenant_name ON public.delhivery_pickup_locations USING btree (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), name);


--
-- Name: idx_delhivery_pickup_locations_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_delhivery_pickup_locations_tenant ON public.delhivery_pickup_locations USING btree (tenant_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workflows_scope_slug ON public.workflows (scope, slug) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_versions_workflow ON public.workflow_versions (workflow_id, version DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_runs_open ON public.workflow_runs (workflow_id, subject_type, subject_id) WHERE status IN ('running', 'waiting');
CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_runs_source_ref ON public.workflow_runs (workflow_id, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_due ON public.workflow_runs (status, wake_at) WHERE status IN ('running', 'waiting');
CREATE INDEX IF NOT EXISTS idx_workflow_runs_waiting ON public.workflow_runs (subject_type, subject_id) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow ON public.workflow_runs (workflow_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_steps_run ON public.workflow_steps (run_id, id);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_execution ON public.workflow_runs (execution_id, status) WHERE execution_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_executions_due ON public.workflow_executions (scheduled_at) WHERE status IN ('scheduled', 'starting');
CREATE INDEX IF NOT EXISTS idx_workflow_executions_workflow ON public.workflow_executions (workflow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_run_logs_run ON public.workflow_run_logs (run_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_run_logs_dedupe ON public.workflow_run_logs (run_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_admitted ON public.workflow_runs (workflow_id, admitted_at) WHERE admitted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_finished ON public.workflow_runs (finished_at) WHERE finished_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_parent ON public.workflow_runs (parent_run_id) WHERE parent_run_id IS NOT NULL;

-- WP1.3: event inbox
CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_events_dedupe ON public.workflow_events (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_events_subject ON public.workflow_events (subject_type, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_workflow_events_due ON public.workflow_events (status, next_attempt_at);

-- WP2.3: triggers and webhooks
CREATE INDEX IF NOT EXISTS idx_workflow_schedules_due ON public.workflow_schedules (next_at) WHERE active;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_resume_token ON public.workflow_runs ((wait->'match'->>'token')) WHERE status = 'waiting';

-- WP2.1: parallel branches and Merge
CREATE INDEX IF NOT EXISTS idx_workflow_run_branches_run ON public.workflow_run_branches (run_id, status);
CREATE INDEX IF NOT EXISTS idx_workflow_run_branches_wait ON public.workflow_run_branches (status) WHERE status = 'waiting';

-- WP4.2: workflow insights
CREATE INDEX IF NOT EXISTS idx_workflow_stats_daily_day ON public.workflow_stats_daily (day);

-- WP4.3: tags on the workflow list
CREATE INDEX IF NOT EXISTS idx_workflows_tags ON public.workflows USING gin (tags);

-- WP3.4: runs and executions
CREATE INDEX IF NOT EXISTS idx_workflow_runs_meta ON public.workflow_runs USING gin (meta jsonb_path_ops) WHERE meta IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_runs_annotation_tags ON public.workflow_runs USING gin ((annotation->'tags') jsonb_path_ops) WHERE annotation IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workflow_events_run ON public.workflow_events (run_id, id) WHERE run_id IS NOT NULL;
