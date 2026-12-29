-- controller-service: foreign-keys (control-plane set). Load order comes from infra/scripts/db-files.mjs.

-- FKs are safe here: all four tables live in the SAME control-plane DB.
ALTER TABLE ONLY public.plan_features  ADD CONSTRAINT plan_features_plan_id_fkey
    FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenants        ADD CONSTRAINT tenants_plan_id_fkey
    FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.tenant_infra   ADD CONSTRAINT tenant_infra_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_transactions ADD CONSTRAINT tenant_transactions_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.settlement_ledger ADD CONSTRAINT settlement_ledger_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_wallets ADD CONSTRAINT tenant_wallets_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.wallet_ledger  ADD CONSTRAINT wallet_ledger_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.provisioning_jobs     ADD CONSTRAINT provisioning_jobs_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_migration_runs ADD CONSTRAINT tenant_migration_runs_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_tenants ADD CONSTRAINT owner_tenants_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_tenants ADD CONSTRAINT owner_tenants_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_bank_accounts ADD CONSTRAINT tenant_bank_accounts_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_custom_domains ADD CONSTRAINT tenant_custom_domains_tenant_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.onboarding_drafts ADD CONSTRAINT onboarding_drafts_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_kyc ADD CONSTRAINT tenant_kyc_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.social_post_insights ADD CONSTRAINT social_post_insights_post_fkey
    FOREIGN KEY (post_id) REFERENCES public.scheduled_social_posts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.social_post_promotions ADD CONSTRAINT social_post_promotions_post_fkey
    FOREIGN KEY (post_id) REFERENCES public.scheduled_social_posts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.social_recurring_runs ADD CONSTRAINT social_recurring_runs_recurring_fkey
    FOREIGN KEY (recurring_id) REFERENCES public.social_recurring_posts(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_ca ADD CONSTRAINT tenant_ca_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_admin_certs ADD CONSTRAINT tenant_admin_certs_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.provisioning_step_events
    ADD CONSTRAINT provisioning_step_events_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.portal_certs ADD CONSTRAINT portal_certs_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.admin_mobiles ADD CONSTRAINT admin_mobiles_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_owner_id_fkey  FOREIGN KEY (owner_id)  REFERENCES public.owners(id)  ON DELETE CASCADE;
ALTER TABLE ONLY public.api_keys ADD CONSTRAINT api_keys_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.api_key_usage_daily ADD CONSTRAINT api_key_usage_daily_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.platform_provider_settings ADD CONSTRAINT platform_provider_settings_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.linked_account_settlements ADD CONSTRAINT linked_account_settlements_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_compute ADD CONSTRAINT tenant_compute_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_compute_periods ADD CONSTRAINT tenant_compute_periods_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_archives ADD CONSTRAINT tenant_archives_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_archives ADD CONSTRAINT tenant_archives_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.tenant_domain_orders ADD CONSTRAINT tenant_domain_orders_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_domain_renewals ADD CONSTRAINT tenant_domain_renewals_order_id_fkey
    FOREIGN KEY (order_id) REFERENCES public.tenant_domain_orders(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_domain_renewals ADD CONSTRAINT tenant_domain_renewals_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_custom_domains ADD CONSTRAINT tenant_custom_domains_order_id_fkey
    FOREIGN KEY (order_id) REFERENCES public.tenant_domain_orders(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.site_studio_sessions ADD CONSTRAINT site_studio_sessions_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.site_studio_corrections ADD CONSTRAINT site_studio_corrections_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_compliance_documents ADD CONSTRAINT tenant_compliance_documents_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.ai_wallet_holds ADD CONSTRAINT ai_wallet_holds_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.billing_subscriptions ADD CONSTRAINT billing_subscriptions_replaces_id_fkey
    FOREIGN KEY (replaces_id) REFERENCES public.billing_subscriptions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.billing_lines ADD CONSTRAINT billing_lines_subscription_id_fkey
    FOREIGN KEY (subscription_id) REFERENCES public.billing_subscriptions(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.billing_charges ADD CONSTRAINT billing_charges_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.billing_charges ADD CONSTRAINT billing_charges_subscription_id_fkey
    FOREIGN KEY (subscription_id) REFERENCES public.billing_subscriptions(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_attribution ADD CONSTRAINT owner_attribution_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_conversion_uploads ADD CONSTRAINT owner_conversion_uploads_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_referral_codes ADD CONSTRAINT owner_referral_codes_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_referrals ADD CONSTRAINT owner_referrals_referred_owner_id_fkey
    FOREIGN KEY (referred_owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_referrals ADD CONSTRAINT owner_referrals_referrer_owner_id_fkey
    FOREIGN KEY (referrer_owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_conversation_id_fkey
    FOREIGN KEY (conversation_id) REFERENCES public.owner_support_conversations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.owner_support_conversations ADD CONSTRAINT owner_support_conversations_assignee_controller_user_id_fkey
    FOREIGN KEY (assignee_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.owner_support_messages ADD CONSTRAINT owner_support_messages_author_controller_user_id_fkey
    FOREIGN KEY (author_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.owner_support_canned_replies ADD CONSTRAINT owner_support_canned_replies_created_by_controller_user_id_fkey
    FOREIGN KEY (created_by_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_owner_controller_user_id_fkey
    FOREIGN KEY (owner_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_created_by_controller_user_id_fkey
    FOREIGN KEY (created_by_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_incident_id_fkey
    FOREIGN KEY (incident_id) REFERENCES public.support_incidents(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_added_by_controller_user_id_fkey
    FOREIGN KEY (added_by_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_incident_id_fkey
    FOREIGN KEY (incident_id) REFERENCES public.support_incidents(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_actor_controller_user_id_fkey
    FOREIGN KEY (actor_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.platform_costs ADD CONSTRAINT platform_costs_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.ecom_campaign_contacts ADD CONSTRAINT ecom_campaign_contacts_dataset_id_fkey
    FOREIGN KEY (dataset_id) REFERENCES public.ecom_campaign_datasets(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.ecom_campaigns ADD CONSTRAINT ecom_campaigns_segment_id_fkey
    FOREIGN KEY (segment_id) REFERENCES public.ecom_campaign_segments(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.ecom_campaign_recipients ADD CONSTRAINT ecom_campaign_recipients_campaign_id_fkey
    FOREIGN KEY (campaign_id) REFERENCES public.ecom_campaigns(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.ecom_campaign_recipients ADD CONSTRAINT ecom_campaign_recipients_contact_id_fkey
    FOREIGN KEY (contact_id) REFERENCES public.ecom_campaign_contacts(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.ecom_events ADD CONSTRAINT ecom_events_session_fkey FOREIGN KEY (session_id) REFERENCES public.ecom_sessions(session_id) ON DELETE CASCADE;
ALTER TABLE ONLY public.onboarding_reminders ADD CONSTRAINT onboarding_reminders_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.partners ADD CONSTRAINT partners_application_id_fkey
    FOREIGN KEY (application_id) REFERENCES public.partner_applications(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.partner_payouts ADD CONSTRAINT partner_payouts_partner_id_fkey
    FOREIGN KEY (partner_id) REFERENCES public.partners(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_partner_id_fkey
    FOREIGN KEY (partner_id) REFERENCES public.partners(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_charge_id_fkey
    FOREIGN KEY (charge_id) REFERENCES public.billing_charges(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_merchant_owner_id_fkey
    FOREIGN KEY (merchant_owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.partner_commissions ADD CONSTRAINT partner_commissions_payout_id_fkey
    FOREIGN KEY (payout_id) REFERENCES public.partner_payouts(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.controller_agent_conversations ADD CONSTRAINT controller_agent_conversations_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.controller_users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.controller_agent_messages ADD CONSTRAINT controller_agent_messages_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.controller_users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.controller_agent_messages ADD CONSTRAINT controller_agent_messages_conversation_id_fkey
    FOREIGN KEY (conversation_id) REFERENCES public.controller_agent_conversations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.provider_registry_models ADD CONSTRAINT provider_registry_models_provider_id_fkey
    FOREIGN KEY (provider_id) REFERENCES public.provider_registry(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_ai_enrichment ADD CONSTRAINT tenant_ai_enrichment_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.store_previews ADD CONSTRAINT store_previews_taken_by_fkey
    FOREIGN KEY (taken_by) REFERENCES public.owners(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.platform_coupon_claims ADD CONSTRAINT platform_coupon_claims_coupon_id_fkey
    FOREIGN KEY (coupon_id) REFERENCES public.platform_coupons(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.platform_coupon_claims ADD CONSTRAINT platform_coupon_claims_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.platform_coupon_uses ADD CONSTRAINT platform_coupon_uses_claim_id_fkey
    FOREIGN KEY (claim_id) REFERENCES public.platform_coupon_claims(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_price_sets ADD CONSTRAINT tenant_price_sets_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tenant_price_sets ADD CONSTRAINT tenant_price_sets_set_id_fkey
    FOREIGN KEY (set_id) REFERENCES public.country_price_sets(id) ON DELETE RESTRICT;
