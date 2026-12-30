-- controller-service: constraints (control-plane set). Load order comes from infra/scripts/db-files.mjs.

-- ── Constraints ──
ALTER TABLE ONLY public.plans          ADD CONSTRAINT plans_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.plan_features  ADD CONSTRAINT plan_features_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_infra   ADD CONSTRAINT tenant_infra_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.plans          ADD CONSTRAINT plans_slug_key UNIQUE (slug);
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_slug_key UNIQUE (slug);
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_custom_domain_key UNIQUE (custom_domain);
ALTER TABLE ONLY public.plan_features  ADD CONSTRAINT plan_features_plan_scope_key UNIQUE (plan_id, scope_key);
ALTER TABLE ONLY public.tenant_infra   ADD CONSTRAINT tenant_infra_tenant_id_key UNIQUE (tenant_id);

ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_status_check
    CHECK (status IN ('provisioning','active','suspended','terminated','pending_approval','awaiting_payment','rejected'));
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_subscription_status_check
    CHECK (subscription_status IN ('created','authenticated','active','halted','cancelled','completed','expired'));
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_billing_interval_check
    CHECK (billing_interval IN ('monthly','yearly'));
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_store_request_check
    CHECK (store_request IN ('pending_approval','awaiting_payment','provisioning'));
ALTER TABLE ONLY public.plans          ADD CONSTRAINT plans_tier_check CHECK (tier BETWEEN 0 AND 5); -- 0 = services-only plan

ALTER TABLE ONLY public.tenant_transactions  ADD CONSTRAINT tenant_transactions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_transactions  ADD CONSTRAINT tenant_transactions_tenant_order_key UNIQUE (tenant_id, order_ref);
ALTER TABLE ONLY public.settlement_ledger    ADD CONSTRAINT settlement_ledger_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_metrics_daily ADD CONSTRAINT tenant_metrics_daily_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_metrics_daily ADD CONSTRAINT tenant_metrics_daily_date_key UNIQUE (metric_date);

ALTER TABLE ONLY public.tenant_wallets ADD CONSTRAINT tenant_wallets_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_wallets ADD CONSTRAINT tenant_wallets_tenant_id_key UNIQUE (tenant_id);
ALTER TABLE ONLY public.wallet_ledger  ADD CONSTRAINT wallet_ledger_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wallet_ledger  ADD CONSTRAINT wallet_ledger_entry_type_check
    CHECK (entry_type IN ('recharge','debit','adjustment'));
ALTER TABLE ONLY public.tenant_wallets ADD CONSTRAINT tenant_wallets_shown_currency_check
    CHECK ((shown_currency IS NULL AND per_inr IS NULL) OR (shown_currency ~ '^[A-Z]{3}$' AND per_inr > 0));
ALTER TABLE ONLY public.wallet_ledger  ADD CONSTRAINT wallet_ledger_currency_check
    CHECK ((currency IS NULL) = (amount_minor IS NULL) AND (currency IS NULL OR currency ~ '^[A-Z]{3}$'));

ALTER TABLE ONLY public.provisioning_jobs     ADD CONSTRAINT provisioning_jobs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_migration_runs ADD CONSTRAINT tenant_migration_runs_pkey PRIMARY KEY (id);

-- No tenants FK on the tables the flagship writes under the platform id (00000000-…; its tenants row came
-- later, 2026-12-01_flagship_tenant_row.sql): import_jobs, sheet_product_links, tenant_social_accounts, tenant_integration_credentials,
-- razorpay_subscription_index, ai_provider_identities, and none on scheduled_social_posts and social_recurring_posts, which
-- the ecom owner id (lib/social/owner.ts) writes too. purgeTenant deletes a store's rows from them.
ALTER TABLE ONLY public.import_jobs ADD CONSTRAINT import_jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.sheet_product_links ADD CONSTRAINT sheet_product_links_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sheet_product_links ADD CONSTRAINT sheet_product_links_uniq
    UNIQUE (tenant_id, spreadsheet_id, product_id);

ALTER TABLE ONLY public.owners        ADD CONSTRAINT owners_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.owner_tenants ADD CONSTRAINT owner_tenants_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.owners        ADD CONSTRAINT owners_email_key UNIQUE (email);
ALTER TABLE ONLY public.owner_tenants ADD CONSTRAINT owner_tenants_owner_tenant_key UNIQUE (owner_id, tenant_id);
ALTER TABLE ONLY public.customer_merges ADD CONSTRAINT customer_merges_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tenant_bank_accounts ADD CONSTRAINT tenant_bank_accounts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_custom_domains ADD CONSTRAINT tenant_custom_domains_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_custom_domains ADD CONSTRAINT tenant_custom_domains_domain_key UNIQUE (domain);
ALTER TABLE ONLY public.tenant_custom_domains ADD CONSTRAINT tenant_custom_domains_status_check
    CHECK (status IN ('pending','verifying','dns-verified','cert-pending','verified','failed','expired'));
ALTER TABLE ONLY public.onboarding_drafts ADD CONSTRAINT onboarding_drafts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.onboarding_drafts ADD CONSTRAINT onboarding_drafts_owner_id_key UNIQUE (owner_id);
ALTER TABLE ONLY public.onboarding_drafts ADD CONSTRAINT onboarding_drafts_status_check
    CHECK (status IN ('draft','submitted'));
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_tenant_id_key UNIQUE (tenant_id);
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_status_check
    CHECK (status IN ('pending','approved','rejected'));
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_business_type_check
    CHECK (business_type IN ('proprietor','partnership','pvt_ltd','llp','other'));
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_entity_type_check
    CHECK (entity_type IN ('proprietor','partnership','llp','pvt_ltd','opc','public_ltd','huf','trust','society','other'));
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_gst_exempt_reason_check
    CHECK (gst_exempt_reason IN ('below_threshold','exempt_supplies','applied','other'));
ALTER TABLE ONLY public.tenant_social_accounts ADD CONSTRAINT tenant_social_accounts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_social_accounts ADD CONSTRAINT tenant_social_accounts_tenant_provider_key UNIQUE (tenant_id, provider);
ALTER TABLE ONLY public.tenant_social_accounts ADD CONSTRAINT tenant_social_accounts_provider_check
    CHECK (provider IN ('facebook','instagram','gbp','youtube','pinterest','linkedin','x'));
ALTER TABLE ONLY public.tenant_social_accounts ADD CONSTRAINT tenant_social_accounts_status_check
    CHECK (status IN ('connected','pending','expired','revoked'));
ALTER TABLE ONLY public.scheduled_social_posts ADD CONSTRAINT scheduled_social_posts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.scheduled_social_posts ADD CONSTRAINT scheduled_social_posts_platform_check
    CHECK (platform IN ('fb','ig','ig_reel','gbp','youtube','pinterest','linkedin','x'));
ALTER TABLE ONLY public.scheduled_social_posts ADD CONSTRAINT scheduled_social_posts_status_check
    CHECK (status IN ('draft','pending','publishing','posted','failed','cancelled'));
ALTER TABLE ONLY public.scheduled_social_posts ADD CONSTRAINT scheduled_social_posts_approval_check
    CHECK (approval_status IN ('none','pending','approved','rejected'));
ALTER TABLE ONLY public.social_post_promotions ADD CONSTRAINT social_post_promotions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.social_post_promotions ADD CONSTRAINT social_post_promotions_campaign_key UNIQUE (campaign_id);
ALTER TABLE ONLY public.social_post_promotions ADD CONSTRAINT social_post_promotions_platform_check
    CHECK (platform IN ('fb','ig','ig_reel'));
ALTER TABLE ONLY public.social_post_insights ADD CONSTRAINT social_post_insights_pkey PRIMARY KEY (post_id);
ALTER TABLE ONLY public.social_inbox ADD CONSTRAINT social_inbox_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.social_templates ADD CONSTRAINT social_templates_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.social_autopost_rules ADD CONSTRAINT social_autopost_rules_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.social_autopost_rules ADD CONSTRAINT social_autopost_rules_trigger_check
    CHECK (trigger IN ('new_product','back_in_stock','price_drop'));
ALTER TABLE ONLY public.social_autopost_seen ADD CONSTRAINT social_autopost_seen_pkey PRIMARY KEY (tenant_id, product_id);
ALTER TABLE ONLY public.social_recurring_posts ADD CONSTRAINT social_recurring_posts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.social_recurring_posts ADD CONSTRAINT social_recurring_posts_cadence_check
    CHECK (cadence IN ('daily','weekly','monthly'));
ALTER TABLE ONLY public.social_recurring_posts ADD CONSTRAINT social_recurring_posts_mode_check
    CHECK (content_mode IN ('same','rotate','ai'));
ALTER TABLE ONLY public.social_recurring_posts ADD CONSTRAINT social_recurring_posts_status_check
    CHECK (status IN ('active','paused','ended'));
ALTER TABLE ONLY public.social_recurring_runs ADD CONSTRAINT social_recurring_runs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.social_recurring_runs ADD CONSTRAINT social_recurring_runs_status_check
    CHECK (status IN ('queued','skipped','failed'));
ALTER TABLE ONLY public.tenant_integration_credentials ADD CONSTRAINT tenant_integration_credentials_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_integration_credentials ADD CONSTRAINT tenant_integration_credentials_tenant_provider_key UNIQUE (tenant_id, provider);
ALTER TABLE ONLY public.tenant_integration_credentials ADD CONSTRAINT tenant_integration_credentials_status_check
    CHECK (status IN ('connected','error','revoked'));
ALTER TABLE ONLY public.platform_infra ADD CONSTRAINT platform_infra_pkey PRIMARY KEY (key);
ALTER TABLE ONLY public.tenant_ca ADD CONSTRAINT tenant_ca_pkey PRIMARY KEY (tenant_id);
ALTER TABLE ONLY public.tenant_admin_certs ADD CONSTRAINT tenant_admin_certs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_admin_certs ADD CONSTRAINT tenant_admin_certs_serial_key UNIQUE (serial);
ALTER TABLE ONLY public.provisioning_step_events
    ADD CONSTRAINT provisioning_step_events_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.portal_certs ADD CONSTRAINT portal_certs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.portal_certs ADD CONSTRAINT portal_certs_serial_key UNIQUE (serial);
ALTER TABLE ONLY public.portal_certs ADD CONSTRAINT portal_certs_download_token_key UNIQUE (download_token);

ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_key_hash_key UNIQUE (key_hash);
ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_status_check CHECK (status IN ('active','revoked'));
ALTER TABLE ONLY public.api_key_usage_daily ADD CONSTRAINT api_key_usage_daily_pkey PRIMARY KEY (api_key_id, day);
ALTER TABLE ONLY public.ai_price_list ADD CONSTRAINT ai_price_list_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ai_price_list ADD CONSTRAINT ai_price_list_key UNIQUE (capability, provider, model, unit_type);
ALTER TABLE ONLY public.ai_price_list ADD CONSTRAINT ai_price_list_capability_check
    CHECK (capability IN ('text','embed','vision','image','video','audio'));
ALTER TABLE ONLY public.ai_price_list ADD CONSTRAINT ai_price_list_unit_type_check
    CHECK (unit_type IN ('token_1k_in','token_1k_out','image','video_second','call','audio_minute','tts_1k_chars'));
ALTER TABLE ONLY public.platform_provider_settings ADD CONSTRAINT platform_provider_settings_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.platform_provider_settings ADD CONSTRAINT platform_provider_settings_key_check
    CHECK (key IN ('sms_provider','whatsapp_provider','ai_text_providers','ai_image_providers','ai_video_providers','ai_image_default_quality',
                   'ai_stt_providers','ai_tts_providers','ai_models','ai_embed_provider','voice_provider','voice_config','sms_dlt_entity_id','sms_dlt_sender_ids'));
ALTER TABLE ONLY public.ai_provider_identities ADD CONSTRAINT ai_provider_identities_pkey PRIMARY KEY (tenant_id, provider);
ALTER TABLE ONLY public.ai_provider_identities ADD CONSTRAINT ai_provider_identities_provider_check
    CHECK (provider IN ('anthropic'));
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_upi_mode_check
    CHECK (upi_mode IN ('auto','off'));
ALTER TABLE ONLY public.linked_account_settlements ADD CONSTRAINT linked_account_settlements_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.razorpay_downtimes ADD CONSTRAINT razorpay_downtimes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.compute_prices ADD CONSTRAINT compute_prices_pkey PRIMARY KEY (code);
ALTER TABLE ONLY public.compute_prices ADD CONSTRAINT compute_prices_kind_check
    CHECK (kind IN ('ec2','rds','rds_storage','ebs'));
ALTER TABLE ONLY public.tenant_compute ADD CONSTRAINT tenant_compute_pkey PRIMARY KEY (tenant_id);
ALTER TABLE ONLY public.tenant_compute ADD CONSTRAINT tenant_compute_status_check
    CHECK (status IN ('pending','applying','applied','failed','paused','scheduled'));
ALTER TABLE ONLY public.tenant_compute ADD CONSTRAINT tenant_compute_apply_mode_check
    CHECK (apply_mode IN ('window','now'));

-- 'scheduled': the owner picked a smaller spec that becomes active at the next subscription cycle.
ALTER TABLE public.tenant_compute DROP CONSTRAINT IF EXISTS tenant_compute_status_check;
ALTER TABLE public.tenant_compute ADD CONSTRAINT tenant_compute_status_check
    CHECK (status IN ('pending','applying','applied','failed','paused','scheduled'));
ALTER TABLE ONLY public.tenant_compute_periods ADD CONSTRAINT tenant_compute_periods_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.plans ADD CONSTRAINT plans_min_placement_check CHECK (min_placement IN ('pool','dedicated'));
ALTER TABLE ONLY public.shared_db_hosts ADD CONSTRAINT shared_db_hosts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.shared_db_hosts ADD CONSTRAINT shared_db_hosts_status_check
    CHECK (status IN ('creating','available','retired'));
ALTER TABLE ONLY public.admin_api_tokens ADD CONSTRAINT admin_api_tokens_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.admin_api_tokens ADD CONSTRAINT admin_api_tokens_token_hash_key UNIQUE (token_hash);
ALTER TABLE ONLY public.admin_api_tokens ADD CONSTRAINT admin_api_tokens_kind_check
    CHECK (kind IN ('cli','service_account','extension'));
ALTER TABLE ONLY public.admin_api_tokens ADD CONSTRAINT admin_api_tokens_status_check
    CHECK (status IN ('pending','denied','active','revoked'));
ALTER TABLE ONLY public.admin_api_tokens ADD CONSTRAINT admin_api_tokens_holder_check
    CHECK (status IN ('pending','denied') OR (kind = 'service_account' AND service_account_id IS NOT NULL) OR (kind <> 'service_account' AND admin_id IS NOT NULL));
ALTER TABLE ONLY public.platform_setup_progress ADD CONSTRAINT platform_setup_progress_pkey PRIMARY KEY (item_id);
ALTER TABLE ONLY public.platform_setup_progress ADD CONSTRAINT platform_setup_progress_state_check
    CHECK (state IN ('applied','approved','skipped'));
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_messaging_addon_check
    CHECK (messaging_addon IN ('none','sms','whatsapp','both'));
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_requested_addons_check
    CHECK (requested_addons <@ ARRAY['messaging','ad_free']::text[]);
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_kind_check CHECK (kind IN ('store','flagship'));
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_cloud_check CHECK (cloud IN ('aws','azure'));
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_flagship_id_check
    CHECK ((kind = 'flagship') = (id = '00000000-0000-0000-0000-000000000000'::uuid));
-- The store's region: the formats lib/region and public.store_country() / store_currency() / store_tz() accept.
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_country_check CHECK (country ~ '^[A-Z]{2}$');
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_currency_check CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_time_zone_check CHECK (time_zone ~ '^[A-Za-z][A-Za-z0-9_+/-]*$');
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_tax_regime_check CHECK (tax_regime IN ('in_gst','simple','none'));
ALTER TABLE ONLY public.tenants ADD CONSTRAINT tenants_fy_start_month_check CHECK (fy_start_month BETWEEN 1 AND 12);
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_tenant_channel_audience_key UNIQUE (tenant_id, channel, audience);
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_channel_check
    CHECK (channel IN ('sms','whatsapp'));
-- inbox: the store's own WhatsApp linked in Conversations > WhatsApp (Meta), used only by its chats.
-- api: the platform's WhatsApp API / SMS service number; team: Team WhatsApp (platform only, never shared).
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_audience_check
    CHECK (audience IN ('customer','admin','ecom','inbox','api','team'));
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_inbox_check
    CHECK (audience <> 'inbox' OR (channel = 'whatsapp' AND provider = 'meta'));
-- Staff and Team WhatsApp are WhatsApp only: no SMS sender for them.
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_audience_channel_check
    CHECK (audience NOT IN ('admin','team') OR channel = 'whatsapp');
-- meta: a WhatsApp number the store connected itself (Settings > WhatsApp, Meta Cloud API direct).
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_provider_check
    CHECK (provider IN ('twilio','aws','meta'));
-- pending: a bought WhatsApp number not used for sending until it is Online (lib/messaging/tenant-numbers).
ALTER TABLE ONLY public.tenant_messaging_senders ADD CONSTRAINT tenant_messaging_senders_status_check
    CHECK (status IN ('active','pending','disabled'));
ALTER TABLE ONLY public.tenant_archives ADD CONSTRAINT tenant_archives_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_archives ADD CONSTRAINT tenant_archives_status_check
    CHECK (status IN ('available','restored','expired'));
ALTER TABLE ONLY public.tenant_domain_orders ADD CONSTRAINT tenant_domain_orders_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_domain_orders ADD CONSTRAINT tenant_domain_orders_status_check
    CHECK (status IN ('requested','registering','configuring','active','failed','cancelled','expired'));
ALTER TABLE ONLY public.tenant_domain_orders ADD CONSTRAINT tenant_domain_orders_source_check
    CHECK (source IN ('dashboard','onboarding'));
ALTER TABLE ONLY public.tenant_domain_renewals ADD CONSTRAINT tenant_domain_renewals_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_domain_renewals ADD CONSTRAINT tenant_domain_renewals_order_term_key UNIQUE (order_id, term_expires_at);
ALTER TABLE ONLY public.tenant_domain_renewals ADD CONSTRAINT tenant_domain_renewals_status_check
    CHECK (status IN ('due','renewing','done','lapsed','off'));
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_product_check
    CHECK (product IN ('store','showcase'));
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_status_check
    CHECK (status IN ('brief','plan','direction','building','ready','failed'));
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_tweaks_today_check
    CHECK (tweaks_today >= 0);
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_design_kind_check
    CHECK (design_kind IN ('ai','theme'));
ALTER TABLE ONLY public.site_studio_corrections ADD CONSTRAINT site_studio_corrections_pkey PRIMARY KEY (owner_id, day);
ALTER TABLE ONLY public.site_studio_corrections ADD CONSTRAINT site_studio_corrections_used_check
    CHECK (used >= 0);
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_tenant_doc_key UNIQUE (tenant_id, doc_type);
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_status_check
    CHECK (status IN ('pending','approved','rejected','expired'));
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_expiry_notice_check
    CHECK (expiry_notice IN (0, 7, 30));
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_analysis_status_check
    CHECK (analysis_status IN ('pending','done','failed'));
ALTER TABLE ONLY public.ai_wallet_holds ADD CONSTRAINT ai_wallet_holds_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ai_wallet_holds ADD CONSTRAINT ai_wallet_holds_tenant_ref_key UNIQUE (tenant_id, external_ref);
ALTER TABLE ONLY public.ai_wallet_holds ADD CONSTRAINT ai_wallet_holds_amounts_check
    CHECK (cap_inr > 0 AND margin > 0 AND cost_inr >= 0 AND (charged_inr IS NULL OR charged_inr BETWEEN 0 AND cap_inr));
ALTER TABLE ONLY public.ai_wallet_holds ADD CONSTRAINT ai_wallet_holds_usage_db_check CHECK (usage_db IN ('store','platform'));
-- Settled all at once: when, by whom and for how much.
ALTER TABLE ONLY public.ai_wallet_holds ADD CONSTRAINT ai_wallet_holds_settled_check
    CHECK ((settled_at IS NULL) = (settled_by IS NULL) AND (settled_at IS NULL) = (charged_inr IS NULL) AND (settled_by IS NULL OR settled_by IN ('run','sweep')));
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_razorpay_key UNIQUE (razorpay_subscription_id);
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_status_check
    CHECK (status IN ('created','authenticated','active','pending','halted','paused','cancelled','completed','expired','superseded','abandoned'));
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_interval_check CHECK (billing_interval IN ('monthly','yearly'));
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_mode_check CHECK (mode IN ('test','live'));
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_amounts_check CHECK (amount_paise >= 0 AND upfront_paise >= 0);
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_kind_check
    CHECK (kind IN ('store_plan','showcase_site','messaging_addon','ad_free','showcase_multilingual'));
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_status_check
    CHECK (status IN ('trial','awaiting_payment','active','ending','legacy_wallet','ended'));
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_amount_check CHECK (amount_paise >= 0 AND (next_amount_paise IS NULL OR next_amount_paise >= 0));
ALTER TABLE ONLY public.billing_charges ADD CONSTRAINT billing_charges_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.billing_charges ADD CONSTRAINT billing_charges_payment_key UNIQUE (razorpay_payment_id);
ALTER TABLE ONLY public.billing_charges ADD CONSTRAINT billing_charges_amount_check CHECK (amount_paise >= 0 AND refunded_paise BETWEEN 0 AND amount_paise);
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_currency_check CHECK (currency ~ '^[A-Z]{3}$' AND inr_rate > 0);
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_currency_check CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE ONLY public.billing_charges ADD CONSTRAINT billing_charges_currency_check CHECK (currency ~ '^[A-Z]{3}$' AND inr_rate > 0);

-- Ecom attribution and the offline conversions owed to Google Ads for it.
ALTER TABLE ONLY public.owner_attribution ADD CONSTRAINT owner_attribution_pkey PRIMARY KEY (owner_id);
ALTER TABLE ONLY public.owner_conversion_uploads ADD CONSTRAINT owner_conversion_uploads_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.owner_conversion_uploads ADD CONSTRAINT owner_conversion_uploads_owner_action_key UNIQUE (owner_id, action);
ALTER TABLE ONLY public.owner_conversion_uploads ADD CONSTRAINT owner_conversion_uploads_action_check
    CHECK (action IN ('ecom_signup','showcase_published','subscription_paid'));
ALTER TABLE ONLY public.owner_conversion_uploads ADD CONSTRAINT owner_conversion_uploads_status_check
    CHECK (status IN ('pending','uploaded','failed'));

-- Merchant referrals (tables/owner-referrals.sql).
ALTER TABLE ONLY public.owner_sign_in_links ADD CONSTRAINT owner_sign_in_links_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.owner_sign_in_links ADD CONSTRAINT owner_sign_in_links_code_hash_key UNIQUE (code_hash);
ALTER TABLE ONLY public.owner_sign_in_links ADD CONSTRAINT owner_sign_in_links_sends_check CHECK (sends >= 0);
ALTER TABLE ONLY public.owner_referral_codes ADD CONSTRAINT owner_referral_codes_pkey PRIMARY KEY (owner_id);
ALTER TABLE ONLY public.owner_referral_codes ADD CONSTRAINT owner_referral_codes_code_key UNIQUE (code);
ALTER TABLE ONLY public.owner_referrals ADD CONSTRAINT owner_referrals_pkey PRIMARY KEY (referred_owner_id);
ALTER TABLE ONLY public.owner_referrals ADD CONSTRAINT owner_referrals_source_check CHECK (source IN ('code','store','showcase','flagship'));
ALTER TABLE ONLY public.owner_referrals ADD CONSTRAINT owner_referrals_status_check CHECK (status IN ('pending','rewarded','void'));

-- Ecom's Google Ads change log (tables/ecom-ads.sql).
ALTER TABLE ONLY public.ecom_ads_change_log ADD CONSTRAINT ecom_ads_change_log_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_ads_change_log ADD CONSTRAINT ecom_ads_change_log_status_check
    CHECK (status IN ('applied','failed','rejected','validated'));
ALTER TABLE ONLY public.ecom_meta_ads_change_log ADD CONSTRAINT ecom_meta_ads_change_log_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_meta_ads_change_log ADD CONSTRAINT ecom_meta_ads_change_log_status_check
    CHECK (status IN ('applied','failed','rejected','validated'));

-- Owner inbox (tables/owner-support.sql).
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_reply_token_key UNIQUE (reply_token);
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_channel_check CHECK (channel IN ('whatsapp','email','chat'));
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_status_check CHECK (status IN ('open','pending','resolved'));
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_unread_check CHECK (unread_count >= 0);
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_sender_check CHECK (sender IN ('owner','admin','system'));
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_kind_check CHECK (kind IN ('message','note'));
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_channel_check CHECK (channel IN ('whatsapp','email','chat'));
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_status_check CHECK (status IN ('received','sending','sent','failed','internal'));
ALTER TABLE ONLY public.owner_support_canned_replies ADD CONSTRAINT owner_support_canned_replies_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_number_key UNIQUE (number);
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_status_check CHECK (status IN ('new','investigating','fixing','fixed','closed'));
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_severity_check CHECK (severity IN ('critical','major','minor'));
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_area_check CHECK (area IN ('storefront','checkout','payments','orders','admin','messages','domains','billing','other'));
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_conversation_key UNIQUE (incident_id, source, conversation_id);
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_source_check CHECK (source IN ('owner','team'));
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_channel_check CHECK (channel IN ('whatsapp','email','chat'));
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_notify_state_check CHECK (notify_state IS NULL OR notify_state IN ('sending','sent','failed','refused'));
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_media_check CHECK (jsonb_typeof(media) = 'array');
ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_kind_check CHECK (kind IN ('opened','status','severity','owner','edit','note','report','unreport','file','notify','owner_note'));
ALTER TABLE ONLY public.platform_costs ADD CONSTRAINT platform_costs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.platform_costs ADD CONSTRAINT platform_costs_source_check CHECK (source IN ('aws','azure','gcp','anthropic','twilio','razorpay','manual'));
ALTER TABLE ONLY public.platform_costs ADD CONSTRAINT platform_costs_category_check CHECK (category IN ('ai','cloud','messaging','domains','fees','other','credits'));
ALTER TABLE ONLY public.platform_costs ADD CONSTRAINT platform_costs_currency_check CHECK (currency ~ '^[A-Z]{3}$' AND fx_rate > 0);
ALTER TABLE ONLY public.platform_costs ADD CONSTRAINT platform_costs_period_check CHECK (period_end IS NULL OR period_end >= day);
ALTER TABLE ONLY public.platform_cost_syncs ADD CONSTRAINT platform_cost_syncs_pkey PRIMARY KEY (source);
ALTER TABLE ONLY public.platform_cost_api_calls ADD CONSTRAINT platform_cost_api_calls_pkey PRIMARY KEY (source, day);

ALTER TABLE ONLY public.showcase_translations ADD CONSTRAINT showcase_translations_pkey PRIMARY KEY (site_id, locale);
ALTER TABLE ONLY public.showcase_translation_usage ADD CONSTRAINT showcase_translation_usage_pkey PRIMARY KEY (site_id, month);
ALTER TABLE ONLY public.showcase_translation_usage ADD CONSTRAINT showcase_translation_usage_check CHECK (spent_inr >= 0 AND calls >= 0);
ALTER TABLE ONLY public.ecom_campaign_datasets ADD CONSTRAINT ecom_campaign_datasets_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_campaign_datasets ADD CONSTRAINT ecom_campaign_datasets_source_check CHECK (source IN ('upload','google_sheet','manual','platform'));
ALTER TABLE ONLY public.ecom_campaign_datasets ADD CONSTRAINT ecom_campaign_datasets_consent_check CHECK (default_consent IN ('opted_in','unknown'));
ALTER TABLE ONLY public.ecom_campaign_contacts ADD CONSTRAINT ecom_campaign_contacts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_campaign_contacts ADD CONSTRAINT ecom_campaign_contacts_dataset_row_key UNIQUE (dataset_id, row_key);
ALTER TABLE ONLY public.ecom_campaign_contacts ADD CONSTRAINT ecom_campaign_contacts_consent_check CHECK (consent IN ('opted_in','unknown','opted_out'));
ALTER TABLE ONLY public.ecom_marketing_suppressions ADD CONSTRAINT ecom_marketing_suppressions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_marketing_suppressions ADD CONSTRAINT ecom_marketing_suppressions_value_key UNIQUE (channel, value);
ALTER TABLE ONLY public.ecom_marketing_suppressions ADD CONSTRAINT ecom_marketing_suppressions_channel_check CHECK (channel IN ('email','phone'));
ALTER TABLE ONLY public.ecom_marketing_suppressions ADD CONSTRAINT ecom_marketing_suppressions_reason_check CHECK (reason IN ('unsubscribed','bounced','complaint','manual'));
ALTER TABLE ONLY public.ecom_campaign_segments ADD CONSTRAINT ecom_campaign_segments_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_kind_check CHECK (kind IN ('broadcast','drip','follow_up','reengagement'));
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_status_check CHECK (status IN ('draft','scheduled','running','paused','completed','cancelled'));
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_quiet_check CHECK (quiet_start BETWEEN 0 AND 23 AND quiet_end BETWEEN 0 AND 23);
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_rate_check CHECK (rate_per_minute BETWEEN 1 AND 600);
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_daily_limit_check CHECK (daily_limit >= 1);
ALTER TABLE ONLY public.ecom_campaign_recipients ADD CONSTRAINT ecom_campaign_recipients_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_campaign_recipients ADD CONSTRAINT ecom_campaign_recipients_token_key UNIQUE (token);
ALTER TABLE ONLY public.ecom_campaign_recipients ADD CONSTRAINT ecom_campaign_recipients_channel_check CHECK (channel IN ('email','whatsapp','sms'));
ALTER TABLE ONLY public.ecom_campaign_recipients ADD CONSTRAINT ecom_campaign_recipients_status_check CHECK (status IN ('sending','sent','failed','skipped','suppressed'));

ALTER TABLE ONLY public.ecom_sessions ADD CONSTRAINT ecom_sessions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_sessions ADD CONSTRAINT ecom_sessions_session_key UNIQUE (session_id);
ALTER TABLE ONLY public.ecom_sessions ADD CONSTRAINT ecom_sessions_max_scroll_check CHECK (((max_scroll >= 0) AND (max_scroll <= 100)));
ALTER TABLE ONLY public.ecom_events ADD CONSTRAINT ecom_events_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ecom_events ADD CONSTRAINT ecom_events_type_check CHECK (type IN ('pageview','click','signup','apply','checkout','purchase'));
ALTER TABLE ONLY public.ecom_events ADD CONSTRAINT ecom_events_target_check CHECK (target IS NULL OR target IN ('call','whatsapp','email','map','social','link'));
ALTER TABLE ONLY public.onboarding_reminders ADD CONSTRAINT onboarding_reminders_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.onboarding_reminders ADD CONSTRAINT onboarding_reminders_owner_number_key UNIQUE (owner_id, reminder_number);
ALTER TABLE ONLY public.onboarding_reminders ADD CONSTRAINT onboarding_reminders_token_key UNIQUE (token);
ALTER TABLE ONLY public.onboarding_reminders ADD CONSTRAINT onboarding_reminders_number_check CHECK (reminder_number IN (1,2));
ALTER TABLE ONLY public.platform_automations ADD CONSTRAINT platform_automations_pkey PRIMARY KEY (key);
ALTER TABLE ONLY public.partner_applications ADD CONSTRAINT partner_applications_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.partner_applications ADD CONSTRAINT partner_applications_type_check CHECK (partner_type IN ('ca','dealer','agency','creator','other'));
ALTER TABLE ONLY public.partner_applications ADD CONSTRAINT partner_applications_status_check CHECK (status IN ('pending','approved','rejected'));
ALTER TABLE ONLY public.partner_applications ADD CONSTRAINT partner_applications_email_check CHECK (email = lower(email));
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_email_key UNIQUE (email);
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_email_check CHECK (email = lower(email));
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_type_check CHECK (partner_type IN ('ca','dealer','agency','creator','other'));
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_status_check CHECK (status IN ('active','paused'));
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_commission_check CHECK (commission_pct > 0 AND commission_pct <= 100 AND commission_months BETWEEN 1 AND 120);
ALTER TABLE ONLY public.partner_payouts ADD CONSTRAINT partner_payouts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.partner_payouts ADD CONSTRAINT partner_payouts_amount_check CHECK (amount_paise > 0);
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_charge_key UNIQUE (charge_id);
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_status_check CHECK (status IN ('accrued','paid','void'));
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_amount_check CHECK (charge_paise >= 0 AND commission_paise > 0);
ALTER TABLE ONLY public.controller_agent_conversations ADD CONSTRAINT controller_agent_conversations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.controller_agent_messages      ADD CONSTRAINT controller_agent_messages_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.controller_agent_messages      ADD CONSTRAINT controller_agent_messages_role_check CHECK (role IN ('user', 'assistant'));
ALTER TABLE ONLY public.provider_registry ADD CONSTRAINT provider_registry_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.provider_registry ADD CONSTRAINT provider_registry_kind_slug_key UNIQUE (kind, slug);
ALTER TABLE ONLY public.provider_registry ADD CONSTRAINT provider_registry_kind_check CHECK (kind IN ('ai','courier','sms','whatsapp','places'));
ALTER TABLE ONLY public.provider_registry ADD CONSTRAINT provider_registry_slug_check CHECK (slug ~ '^[a-z][a-z0-9_-]{1,31}$');
ALTER TABLE ONLY public.provider_registry ADD CONSTRAINT provider_registry_adapter_check
    CHECK (adapter IN ('builtin','openai_compatible','anthropic','gemini','generic_http') AND (builtin = (adapter = 'builtin')));
ALTER TABLE ONLY public.provider_registry ADD CONSTRAINT provider_registry_health_check CHECK (health_status IS NULL OR health_status IN ('ok','failed'));
ALTER TABLE ONLY public.provider_registry_models ADD CONSTRAINT provider_registry_models_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.provider_registry_models ADD CONSTRAINT provider_registry_models_provider_model_key UNIQUE (provider_id, model_id);
ALTER TABLE ONLY public.tenant_ai_enrichment ADD CONSTRAINT tenant_ai_enrichment_pkey PRIMARY KEY (tenant_id);
ALTER TABLE ONLY public.provider_registry_models ADD CONSTRAINT provider_registry_models_capabilities_check
    CHECK (capabilities <@ ARRAY['text','vision','image','video','stt','tts','embed']::text[] AND default_for <@ capabilities);

ALTER TABLE ONLY public.store_previews ADD CONSTRAINT store_previews_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.store_previews ADD CONSTRAINT store_previews_token_key UNIQUE (token);
ALTER TABLE ONLY public.platform_coupons ADD CONSTRAINT platform_coupons_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.platform_coupons ADD CONSTRAINT platform_coupons_code_key UNIQUE (code);
ALTER TABLE ONLY public.platform_coupons ADD CONSTRAINT platform_coupons_status_check CHECK (status IN ('active','paused','ended'));
ALTER TABLE ONLY public.platform_coupons ADD CONSTRAINT platform_coupons_audience_check CHECK (audience IN ('everyone','new'));
ALTER TABLE ONLY public.platform_coupons ADD CONSTRAINT platform_coupons_region_check CHECK (region IN ('any','india','abroad'));
ALTER TABLE ONLY public.platform_coupons ADD CONSTRAINT platform_coupons_limits_check
    CHECK ((max_claims IS NULL OR max_claims > 0) AND (use_within_days IS NULL OR use_within_days > 0) AND jsonb_typeof(benefits) = 'array');
ALTER TABLE ONLY public.platform_coupon_claims ADD CONSTRAINT platform_coupon_claims_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.platform_coupon_claims ADD CONSTRAINT platform_coupon_claims_coupon_owner_key UNIQUE (coupon_id, owner_id);
ALTER TABLE ONLY public.platform_coupon_uses ADD CONSTRAINT platform_coupon_uses_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.platform_coupon_uses ADD CONSTRAINT platform_coupon_uses_kind_check CHECK (kind IN ('design','plan','addon','wallet_credit'));
ALTER TABLE ONLY public.platform_coupon_uses ADD CONSTRAINT platform_coupon_uses_state_check CHECK (state IN ('held','used','released'));
ALTER TABLE ONLY public.country_price_sets ADD CONSTRAINT country_price_sets_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.country_price_sets ADD CONSTRAINT country_price_sets_rounding_check CHECK (rounding IN ('whole','nine','cents'));
ALTER TABLE ONLY public.country_price_sets ADD CONSTRAINT country_price_sets_values_check CHECK (fx_per_inr > 0 AND factor > 0);
ALTER TABLE ONLY public.tenant_price_sets ADD CONSTRAINT tenant_price_sets_pkey PRIMARY KEY (tenant_id);
