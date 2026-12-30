-- controller-service: indexes (control-plane set). Load order comes from infra/scripts/db-files.mjs.

-- ── Indexes (beyond PK/UNIQUE-backed) ──
CREATE INDEX IF NOT EXISTS idx_tenants_plan_id ON public.tenants USING btree (plan_id);
CREATE INDEX IF NOT EXISTS idx_tenants_status ON public.tenants USING btree (status);
CREATE INDEX IF NOT EXISTS idx_tenants_rzp_sub ON public.tenants USING btree (razorpay_subscription_id) WHERE razorpay_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_plan_features_plan_id ON public.plan_features USING btree (plan_id);

CREATE INDEX IF NOT EXISTS idx_tenant_transactions_tenant ON public.tenant_transactions USING btree (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_settlement_ledger_tenant ON public.settlement_ledger USING btree (tenant_id, occurred_at DESC);

-- One row per payment: verify + webhook + reconcile racing can never record (or transfer) twice.
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_transactions_tenant_payment
    ON public.tenant_transactions USING btree (tenant_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tenant_transactions_payment ON public.tenant_transactions USING btree (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tenant_transactions_transfer ON public.tenant_transactions USING btree (transfer_id) WHERE transfer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tenant_transactions_open
    ON public.tenant_transactions USING btree (occurred_at) WHERE status IN ('captured', 'split');
CREATE UNIQUE INDEX IF NOT EXISTS uq_settlement_ledger_external_ref
    ON public.settlement_ledger USING btree (tenant_id, entry_type, external_ref) WHERE external_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_tenant_time ON public.wallet_ledger USING btree (tenant_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_tenant ON public.wallet_ledger USING btree (tenant_id, occurred_at DESC);
-- Platform-wide time scans of every store's ledger (controller Audit timeline, Overview revenue/top-ups/usage).
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_occurred ON public.wallet_ledger USING btree (occurred_at);
-- one debit per (tenant, awb): the DB-level idempotency guard for the debit-on-AWB hook.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_ledger_tenant_awb_debit
    ON public.wallet_ledger USING btree (tenant_id, awb)
    WHERE awb IS NOT NULL AND entry_type = 'debit';

-- one credit per (tenant, external_ref): the DB-level guard that makes a wallet top-up
-- idempotent across concurrent verifies and webhook retries.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_ledger_tenant_external_ref
    ON public.wallet_ledger USING btree (tenant_id, external_ref)
    WHERE external_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_tenant ON public.provisioning_jobs USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_active ON public.provisioning_jobs USING btree (status) WHERE status IN ('pending','running');
CREATE INDEX IF NOT EXISTS idx_tenant_migration_runs_tenant ON public.tenant_migration_runs USING btree (tenant_id, ran_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_jobs_active ON public.import_jobs USING btree (status) WHERE status IN ('pending','running');
CREATE INDEX IF NOT EXISTS idx_import_jobs_tenant ON public.import_jobs USING btree (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sheet_product_links_sheet ON public.sheet_product_links USING btree (tenant_id, spreadsheet_id);

CREATE INDEX IF NOT EXISTS idx_owner_tenants_owner ON public.owner_tenants USING btree (owner_id);
CREATE INDEX IF NOT EXISTS idx_owner_tenants_tenant ON public.owner_tenants USING btree (tenant_id);
-- A phone number belongs to one owner (E.164).
CREATE UNIQUE INDEX IF NOT EXISTS owners_phone_key ON public.owners USING btree (phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_owners_merged_into ON public.owners USING btree (merged_into) WHERE merged_into IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customer_merges_merged ON public.customer_merges USING btree (merged_owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_merges_main ON public.customer_merges USING btree (main_owner_id, created_at DESC);
-- One bank record per owner: saveBankVerification upserts ON CONFLICT (owner_id).
CREATE UNIQUE INDEX IF NOT EXISTS tenant_bank_accounts_owner_id_key ON public.tenant_bank_accounts USING btree (owner_id);
CREATE INDEX IF NOT EXISTS idx_tcd_tenant ON public.tenant_custom_domains USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tcd_domain ON public.tenant_custom_domains USING btree (domain) WHERE status='verified';
CREATE INDEX IF NOT EXISTS idx_tenant_kyc_status ON public.tenant_kyc USING btree (status);
CREATE INDEX IF NOT EXISTS idx_tenant_kyc_owner ON public.tenant_kyc USING btree (owner_id);
CREATE INDEX IF NOT EXISTS idx_tenant_social_tenant ON public.tenant_social_accounts USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_social_fb_user ON public.tenant_social_accounts USING btree (fb_user_id) WHERE fb_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scheduled_social_due ON public.scheduled_social_posts USING btree (scheduled_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_scheduled_social_tenant ON public.scheduled_social_posts USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_social_group ON public.scheduled_social_posts USING btree (group_id);
CREATE INDEX IF NOT EXISTS idx_social_post_promotions_post ON public.social_post_promotions USING btree (tenant_id, post_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_inbox_external ON public.social_inbox USING btree (network, external_id);
CREATE INDEX IF NOT EXISTS idx_social_inbox_tenant ON public.social_inbox USING btree (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_templates_tenant ON public.social_templates USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_social_recurring_due ON public.social_recurring_posts USING btree (next_run_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_social_recurring_tenant ON public.social_recurring_posts USING btree (tenant_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_recurring_runs_once ON public.social_recurring_runs USING btree (recurring_id, run_at);
CREATE INDEX IF NOT EXISTS idx_tenant_integration_tenant ON public.tenant_integration_credentials USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_admin_certs_tenant ON public.tenant_admin_certs USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_admin_certs_active ON public.tenant_admin_certs USING btree (serial) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_provisioning_step_events_job
    ON public.provisioning_step_events USING btree (job_id, created_at);
CREATE INDEX IF NOT EXISTS idx_provisioning_step_events_created ON public.provisioning_step_events USING btree (created_at DESC);
-- Portal lists a signed-in admin's certs by their verified email; lower() for case-insensitive match.
CREATE INDEX IF NOT EXISTS idx_portal_certs_issued_to ON public.portal_certs USING btree (lower(issued_to));
CREATE INDEX IF NOT EXISTS idx_portal_certs_downloadable
    ON public.portal_certs USING btree (download_token) WHERE revoked_at IS NULL AND downloaded_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS admin_mobiles_admin_key
    ON public.admin_mobiles USING btree (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), admin_id);
CREATE UNIQUE INDEX IF NOT EXISTS admin_mobiles_phone_store_key
    ON public.admin_mobiles USING btree (phone, COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_admin_mobiles_phone ON public.admin_mobiles USING btree (phone);

CREATE INDEX IF NOT EXISTS idx_rzp_sub_index_tenant ON public.razorpay_subscription_index USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_tenant ON public.api_keys USING btree (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_ai_price_list_lookup ON public.ai_price_list USING btree (capability, unit_type, active);
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_provider_settings_scope_key ON public.platform_provider_settings
    USING btree ((COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid)), key);
CREATE INDEX IF NOT EXISTS idx_linked_account_settlements_tenant ON public.linked_account_settlements USING btree (tenant_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_razorpay_downtimes_open ON public.razorpay_downtimes USING btree (updated_at DESC) WHERE (status <> 'resolved'::text);
CREATE INDEX IF NOT EXISTS idx_tenant_compute_pending ON public.tenant_compute USING btree (next_at) WHERE (status IN ('pending','applying'));
CREATE INDEX IF NOT EXISTS idx_tenant_compute_periods_tenant ON public.tenant_compute_periods USING btree (tenant_id, started_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_compute_periods_open ON public.tenant_compute_periods USING btree (tenant_id) WHERE (ended_at IS NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_api_tokens_device_code ON public.admin_api_tokens USING btree (device_code_hash) WHERE (device_code_hash IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_api_tokens_user_code ON public.admin_api_tokens USING btree (user_code) WHERE (status = 'pending');
CREATE INDEX IF NOT EXISTS idx_admin_api_tokens_admin ON public.admin_api_tokens USING btree (tenant_id, admin_id) WHERE (revoked_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_admin_api_tokens_service_account ON public.admin_api_tokens USING btree (tenant_id, service_account_id) WHERE (service_account_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_platform_setup_progress_state ON public.platform_setup_progress USING btree (state);
CREATE INDEX IF NOT EXISTS idx_tenant_messaging_senders_tenant ON public.tenant_messaging_senders USING btree (tenant_id);
-- Inbound routing: which store and audience owns the number a message was sent to (digits only).
CREATE INDEX IF NOT EXISTS idx_tenant_messaging_senders_number ON public.tenant_messaging_senders USING btree ((regexp_replace(sender, '\D', '', 'g')), channel);
-- The Meta webhook routes by the Cloud API phone number id (messages, statuses) and the WABA id (template status).
CREATE INDEX IF NOT EXISTS idx_tenant_messaging_senders_meta_phone ON public.tenant_messaging_senders USING btree ((meta->>'phone_number_id')) WHERE (provider = 'meta');
CREATE INDEX IF NOT EXISTS idx_tenant_messaging_senders_meta_waba ON public.tenant_messaging_senders USING btree ((meta->>'waba_id')) WHERE (provider = 'meta');
CREATE INDEX IF NOT EXISTS idx_tenant_archives_owner ON public.tenant_archives USING btree (owner_id, created_at DESC) WHERE (status = 'available');
CREATE INDEX IF NOT EXISTS idx_tenant_archives_expiry ON public.tenant_archives USING btree (expires_at) WHERE (status <> 'expired');
-- One live order per domain; failed, cancelled and expired ones free the name.
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_domain_orders_live ON public.tenant_domain_orders USING btree (domain) WHERE (status NOT IN ('failed','cancelled','expired'));
CREATE INDEX IF NOT EXISTS idx_tenant_domain_orders_tenant ON public.tenant_domain_orders USING btree (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tenant_domain_orders_inflight ON public.tenant_domain_orders USING btree (next_at) WHERE (status IN ('requested','registering','configuring'));
CREATE INDEX IF NOT EXISTS idx_tenant_domain_renewals_open ON public.tenant_domain_renewals USING btree (next_at) WHERE (status IN ('due','renewing'));
CREATE INDEX IF NOT EXISTS idx_tcd_order ON public.tenant_custom_domains USING btree (order_id) WHERE (order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_site_studio_sessions_tenant ON public.site_studio_sessions USING btree (tenant_id) WHERE (tenant_id IS NOT NULL);
-- One studio per owner and product, and per site for a Showcase (the store's has no site).
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_studio_sessions_owner_site ON public.site_studio_sessions USING btree (owner_id, product, COALESCE(site_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_tenant_compliance_documents_owner ON public.tenant_compliance_documents USING btree (owner_id);
-- The daily compliance_expiry job's scan.
CREATE INDEX IF NOT EXISTS idx_tenant_compliance_documents_expiry ON public.tenant_compliance_documents USING btree (expires_on) WHERE (expires_on IS NOT NULL);
-- The ai_hold_sweep cron's scan: open holds by age.
CREATE INDEX IF NOT EXISTS idx_ai_wallet_holds_open ON public.ai_wallet_holds USING btree (started_at) WHERE (settled_at IS NULL);
-- One subscription a workspace is billed on; one open line per thing billed.
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_subscriptions_current ON public.billing_subscriptions USING btree (tenant_id) WHERE is_current;
CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_tenant ON public.billing_subscriptions USING btree (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_grace ON public.billing_subscriptions USING btree (grace_until) WHERE (grace_until IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_lines_open ON public.billing_lines USING btree (tenant_id, kind, ref) WHERE (status <> 'ended');
-- The billing_sweep cron's scans.
CREATE INDEX IF NOT EXISTS idx_billing_lines_grace ON public.billing_lines USING btree (grace_until) WHERE (grace_until IS NOT NULL AND status <> 'ended');
CREATE INDEX IF NOT EXISTS idx_billing_lines_trial ON public.billing_lines USING btree (trial_ends_at) WHERE (status = 'trial');
CREATE INDEX IF NOT EXISTS idx_billing_lines_ends ON public.billing_lines USING btree (ends_at) WHERE (status = 'ending');
CREATE INDEX IF NOT EXISTS idx_billing_charges_tenant ON public.billing_charges USING btree (tenant_id, charged_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_charges_charged ON public.billing_charges USING btree (charged_at);
-- Showcase custom domains: a site's domains and orders, and the hosts showcase-service routes.
CREATE INDEX IF NOT EXISTS idx_tcd_showcase_site ON public.tenant_custom_domains USING btree (showcase_site_id) WHERE (showcase_site_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_tenant_domain_orders_showcase_site ON public.tenant_domain_orders USING btree (showcase_site_id) WHERE (showcase_site_id IS NOT NULL);
-- Offline conversion uploads: the cron's queue of pending rows.
CREATE INDEX IF NOT EXISTS idx_owner_conversion_uploads_pending ON public.owner_conversion_uploads USING btree (next_attempt_at) WHERE (status = 'pending');
-- Referrals: a referrer's list and monthly cap, and the pending rows a sign-in or charge retries.
CREATE INDEX IF NOT EXISTS idx_owner_sign_in_links_expires ON public.owner_sign_in_links USING btree (expires_at);
CREATE INDEX IF NOT EXISTS idx_owner_referrals_referrer ON public.owner_referrals USING btree (referrer_owner_id, created_at DESC) WHERE (referrer_owner_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_referrals_pending ON public.owner_referrals USING btree (referrer_owner_id) WHERE (status = 'pending');
CREATE INDEX IF NOT EXISTS idx_ecom_ads_change_log_created ON public.ecom_ads_change_log USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_meta_ads_change_log_created ON public.ecom_meta_ads_change_log USING btree (created_at DESC);
-- Owner inbox: the list by status and recency, an owner's or store's conversations, matching a contact, and webhook retries.
CREATE INDEX IF NOT EXISTS idx_owner_support_conv_status ON public.owner_support_conversations USING btree (status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_owner_support_conv_owner ON public.owner_support_conversations USING btree (owner_id, last_message_at DESC) WHERE (owner_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_support_conv_tenant ON public.owner_support_conversations USING btree (tenant_id, last_message_at DESC) WHERE (tenant_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_support_conv_assignee ON public.owner_support_conversations USING btree (assignee_controller_user_id) WHERE (assignee_controller_user_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_support_conv_phone ON public.owner_support_conversations USING btree (contact_phone) WHERE (contact_phone IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_support_conv_email ON public.owner_support_conversations USING btree (lower((contact_email)::text)) WHERE (contact_email IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_support_msg_conv ON public.owner_support_messages USING btree (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_owner_support_msg_conv_keyset ON public.owner_support_messages USING btree (conversation_id, created_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_support_msg_provider ON public.owner_support_messages USING btree (provider, provider_message_id) WHERE (sender = 'owner' AND provider_message_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_support_incidents_status ON public.support_incidents USING btree (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_incident_reports_incident ON public.support_incident_reports USING btree (incident_id, reported_at);
CREATE INDEX IF NOT EXISTS idx_support_incident_reports_conversation ON public.support_incident_reports USING btree (conversation_id);
CREATE INDEX IF NOT EXISTS idx_support_incident_reports_owner ON public.support_incident_reports USING btree (owner_id, reported_at DESC) WHERE (owner_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_support_incident_events_incident ON public.support_incident_events USING btree (incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_platform_costs_day ON public.platform_costs USING btree (day);
CREATE INDEX IF NOT EXISTS idx_platform_costs_source_day ON public.platform_costs USING btree (source, day);
CREATE INDEX IF NOT EXISTS idx_platform_costs_tenant_day ON public.platform_costs USING btree (tenant_id, day) WHERE (tenant_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_showcase_translation_usage_month ON public.showcase_translation_usage USING btree (month);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_contacts_email ON public.ecom_campaign_contacts USING btree (lower((email)::text)) WHERE (email IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_contacts_phone ON public.ecom_campaign_contacts USING btree (phone) WHERE (phone IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_contacts_tags ON public.ecom_campaign_contacts USING gin (tags);
CREATE INDEX IF NOT EXISTS idx_ecom_campaigns_due ON public.ecom_campaigns USING btree (status, start_at) WHERE (status IN ('scheduled','running'));
CREATE UNIQUE INDEX IF NOT EXISTS uq_ecom_campaigns_scenario ON public.ecom_campaigns USING btree (scenario) WHERE (scenario IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ecom_campaign_recipients_send ON public.ecom_campaign_recipients USING btree (campaign_id, contact_id, step, channel) WHERE (contact_id IS NOT NULL AND test = false);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_recipients_campaign ON public.ecom_campaign_recipients USING btree (campaign_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_recipients_destination ON public.ecom_campaign_recipients USING btree (destination, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_recipients_contact ON public.ecom_campaign_recipients USING btree (contact_id) WHERE (contact_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ecom_campaign_recipients_sent ON public.ecom_campaign_recipients USING btree (sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_ecom_sessions_started ON public.ecom_sessions USING btree (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_sessions_seen ON public.ecom_sessions USING btree (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_sessions_visitor ON public.ecom_sessions USING btree (visitor_key, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_events_created ON public.ecom_events USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_events_session ON public.ecom_events USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_onboarding_reminders_sent ON public.onboarding_reminders USING btree (sent_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_applications_open_email ON public.partner_applications USING btree (email) WHERE (status = 'pending');
CREATE INDEX IF NOT EXISTS idx_partner_applications_created ON public.partner_applications USING btree (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_partners_owner ON public.partners USING btree (owner_id) WHERE (owner_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_partner_payouts_partner ON public.partner_payouts USING btree (partner_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_partner_commissions_partner ON public.partner_commissions USING btree (partner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_partner_commissions_merchant ON public.partner_commissions USING btree (merchant_owner_id);
CREATE INDEX IF NOT EXISTS idx_controller_agent_conversations_user ON public.controller_agent_conversations USING btree (user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_controller_agent_messages_conv ON public.controller_agent_messages USING btree (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_controller_agent_messages_conv_keyset ON public.controller_agent_messages USING btree (conversation_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_provider_registry_kind ON public.provider_registry USING btree (kind, enabled, priority);
CREATE INDEX IF NOT EXISTS idx_provider_registry_models_provider ON public.provider_registry_models USING btree (provider_id, sort);
CREATE UNIQUE INDEX IF NOT EXISTS idx_store_previews_source ON public.store_previews USING btree (source, source_ref) WHERE (source_ref IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_store_previews_created ON public.store_previews USING btree (created_at DESC) WHERE (removed_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_platform_coupon_claims_owner ON public.platform_coupon_claims USING btree (owner_id, claimed_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_coupon_uses_open ON public.platform_coupon_uses USING btree (claim_id, benefit) WHERE (state <> 'released');
CREATE INDEX IF NOT EXISTS idx_platform_coupon_uses_ref ON public.platform_coupon_uses USING btree (ref) WHERE (ref IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_country_price_sets_country ON public.country_price_sets USING btree (country, confirmed_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_country_price_sets_draft ON public.country_price_sets USING btree (country) WHERE (confirmed_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_tenant_price_sets_set ON public.tenant_price_sets USING btree (set_id);
