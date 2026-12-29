-- controller-service: constraints. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: admin_agent_actions admin_agent_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_agent_actions
    ADD CONSTRAINT admin_agent_actions_pkey PRIMARY KEY (id);



--
-- Name: delhivery_pickup_locations delhivery_pickup_locations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delhivery_pickup_locations
    ADD CONSTRAINT delhivery_pickup_locations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_scope_check CHECK ((scope = ANY (ARRAY['outreach'::text, 'store'::text, 'platform'::text])));
ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'paused'::text])));
ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_audience_check CHECK (((audience IS NULL) OR (audience = ANY (ARRAY['lead'::text, 'shopper'::text, 'owner'::text]))));
ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_outreach_audience_check CHECK (((scope <> 'outreach'::text) OR (audience IS NOT NULL)));
ALTER TABLE ONLY public.workflow_versions ADD CONSTRAINT workflow_versions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_versions ADD CONSTRAINT workflow_versions_workflow_version_key UNIQUE (workflow_id, version);
-- WP1.5: versions
ALTER TABLE ONLY public.workflows ADD CONSTRAINT workflows_draft_rev_check CHECK ((draft_rev >= 0));
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_subject_type_check CHECK ((subject_type = ANY (ARRAY['contact'::text, 'customer'::text, 'order'::text, 'product'::text, 'store'::text, 'none'::text])));
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_subject_id_check CHECK (((subject_type = 'none'::text) = (subject_id IS NULL)));
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'waiting'::text, 'completed'::text, 'failed'::text, 'cancelled'::text])));
ALTER TABLE ONLY public.workflow_runs ADD CONSTRAINT workflow_runs_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'list'::text, 'event'::text, 'webhook'::text, 'test'::text, 'schedule'::text, 'message'::text])));
ALTER TABLE ONLY public.workflow_steps ADD CONSTRAINT workflow_steps_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_steps ADD CONSTRAINT workflow_steps_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'error'::text, 'waiting'::text, 'blocked'::text, 'skipped'::text])));
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_mode_check CHECK ((mode = ANY (ARRAY['test'::text, 'production'::text])));
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'starting'::text, 'running'::text, 'completed'::text, 'cancelled'::text, 'failed'::text])));
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_repeat_check CHECK (((repeat IS NULL) OR (repeat = ANY (ARRAY['daily'::text, 'weekly'::text]))));
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_counts_check CHECK (((total >= 0) AND (started >= 0) AND (started <= total)));
ALTER TABLE ONLY public.workflow_executions ADD CONSTRAINT workflow_executions_test_size_check CHECK (((mode <> 'test'::text) OR (total <= 5)));
ALTER TABLE ONLY public.workflow_run_logs ADD CONSTRAINT workflow_run_logs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_run_data ADD CONSTRAINT workflow_run_data_pkey PRIMARY KEY (run_id, key, run_index);
ALTER TABLE ONLY public.workflow_static_data ADD CONSTRAINT workflow_static_data_pkey PRIMARY KEY (workflow_id, scope);
ALTER TABLE ONLY public.workflow_run_logs ADD CONSTRAINT workflow_run_logs_level_check CHECK ((level = ANY (ARRAY['debug'::text, 'info'::text, 'warn'::text, 'error'::text])));
ALTER TABLE ONLY public.workflow_settings ADD CONSTRAINT workflow_settings_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_settings ADD CONSTRAINT workflow_settings_singleton_check CHECK ((id = 'global'::text));
ALTER TABLE ONLY public.workflow_settings ADD CONSTRAINT workflow_settings_retention_check CHECK (((retention_days >= 1) AND (retention_days <= 3650)));

-- WP1.3: event inbox
ALTER TABLE ONLY public.workflow_events ADD CONSTRAINT workflow_events_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_events ADD CONSTRAINT workflow_events_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'delivered'::text, 'unmatched'::text, 'expired'::text])));

-- WP2.3: triggers and webhooks
ALTER TABLE ONLY public.workflow_schedules ADD CONSTRAINT workflow_schedules_pkey PRIMARY KEY (workflow_id, node_id);

-- WP2.1: parallel branches and Merge
ALTER TABLE ONLY public.workflow_run_branches ADD CONSTRAINT workflow_run_branches_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_run_branches ADD CONSTRAINT workflow_run_branches_status_check CHECK ((status = ANY (ARRAY['running'::text, 'waiting'::text, 'arrived'::text, 'joining'::text, 'ended'::text, 'done'::text, 'cancelled'::text])));

-- WP4.2: workflow insights
ALTER TABLE ONLY public.workflow_stats_daily ADD CONSTRAINT workflow_stats_daily_pkey PRIMARY KEY (workflow_id, day);

-- WP4.1: connections and HTTP auth
ALTER TABLE ONLY public.workflow_connections ADD CONSTRAINT workflow_connections_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.workflow_connections ADD CONSTRAINT workflow_connections_name_key UNIQUE (name);
ALTER TABLE ONLY public.workflow_connections ADD CONSTRAINT workflow_connections_kind_check CHECK ((kind = ANY (ARRAY['header'::text, 'bearer'::text, 'basic'::text, 'query'::text, 'hmac'::text, 'oauth2_client_credentials'::text, 'google_service_account'::text, 'google_oauth_refresh'::text])));

-- WP4.4: workflow memory
ALTER TABLE ONLY public.workflow_memory ADD CONSTRAINT workflow_memory_pkey PRIMARY KEY (subject_type, subject_id, key);
