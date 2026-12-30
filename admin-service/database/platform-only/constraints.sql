-- admin-service: platform-only constraints (flagship DB only, never a store tenant's). Load order comes from infra/scripts/db-files.mjs.

ALTER TABLE ONLY public.ai_prompt_presets
    ADD CONSTRAINT ai_prompt_presets_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.ai_prompt_presets
    ADD CONSTRAINT ai_prompt_presets_kind_check CHECK (kind IN ('image','video')) NOT VALID;

ALTER TABLE ONLY public.admin_auth_policy
    ADD CONSTRAINT admin_auth_policy_pkey PRIMARY KEY (surface);

ALTER TABLE public.admin_auth_policy
    ADD CONSTRAINT admin_auth_policy_surface_check CHECK (((surface)::text = ANY ((ARRAY['admin'::character varying, 'controller'::character varying])::text[])));

ALTER TABLE public.admin_auth_policy
    ADD CONSTRAINT admin_auth_policy_min_factors_check CHECK (((min_factors >= 1) AND (min_factors <= 2)));

ALTER TABLE public.admin_auth_policy
    ADD CONSTRAINT admin_auth_policy_step_up_minutes_check CHECK (((step_up_minutes >= 1) AND (step_up_minutes <= 120)));

ALTER TABLE ONLY public.amazon_notification_subscriptions
    ADD CONSTRAINT amazon_notification_subscriptions_pkey PRIMARY KEY (tenant_id);
