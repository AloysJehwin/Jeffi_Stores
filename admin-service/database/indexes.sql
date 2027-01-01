-- admin-service: indexes. Load order comes from infra/scripts/db-files.mjs.

--
-- Name: idx_aapt_name_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_aapt_name_active ON public.admin_agent_proposed_tools USING btree (name) WHERE (status = 'approved'::text);



--
-- Name: idx_aapt_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_aapt_status ON public.admin_agent_proposed_tools USING btree (status, created_at DESC);



--
-- Name: idx_amazon_orders_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amazon_orders_order_id ON public.amazon_orders USING btree (order_id) WHERE (order_id IS NOT NULL);



--
-- Name: idx_admin_agent_attachments_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_attachments_admin ON public.admin_agent_attachments USING btree (admin_id, created_at DESC);



--
-- Name: idx_admin_agent_attachments_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_attachments_expiry ON public.admin_agent_attachments USING btree (expires_at);



--
-- Name: idx_admin_agent_conversations_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_conversations_admin ON public.admin_agent_conversations USING btree (admin_id, last_message_at DESC);



--
-- Name: idx_admin_agent_conversations_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_conversations_channel ON public.admin_agent_conversations USING btree (admin_id, channel, last_message_at DESC);



--
-- Name: idx_admin_agent_messages_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_messages_admin ON public.admin_agent_messages USING btree (admin_id, created_at DESC);



--
-- Name: idx_admin_agent_messages_conv; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_messages_conv ON public.admin_agent_messages USING btree (conversation_id, created_at);



--
-- Name: idx_admin_agent_messages_conv_keyset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_agent_messages_conv_keyset ON public.admin_agent_messages USING btree (conversation_id, created_at, id);



--
-- Name: idx_admin_agent_messages_provider_sid; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_admin_agent_messages_provider_sid ON public.admin_agent_messages USING btree (provider_sid) WHERE (provider_sid IS NOT NULL);



--
-- Name: admins_mobile_verified_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX admins_mobile_verified_key ON public.admins USING btree (mobile) WHERE (mobile_verified_at IS NOT NULL);



--
-- Name: idx_admin_audit_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_audit_action ON public.admin_audit_log USING btree (action, created_at DESC);



--
-- Name: idx_admin_audit_admin_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_audit_admin_created ON public.admin_audit_log USING btree (admin_id, created_at DESC);



--
-- Name: idx_admin_audit_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON public.admin_audit_log USING btree (created_at DESC);



--
-- Name: idx_admin_audit_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_audit_entity ON public.admin_audit_log USING btree (entity_type, entity_id, created_at DESC);



--
-- Name: idx_admin_audit_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX IF NOT EXISTS idx_admin_audit_parent ON public.admin_audit_log USING btree (((metadata ->> 'parent_id'::text)), created_at DESC) WHERE (metadata ? 'parent_id'::text);



--
-- Name: idx_admin_audit_security; Type: INDEX; Schema: public; Owner: -
-- Sign-in security events (a small slice of the log), for the controller's Audit source filter.
--

CREATE INDEX IF NOT EXISTS idx_admin_audit_security ON public.admin_audit_log USING btree (created_at DESC) WHERE ((metadata ->> 'kind'::text) = 'sign_in_security'::text);



--
-- Name: idx_admin_certs_admin_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_certs_admin_id ON public.admin_certificates USING btree (admin_id);



--
-- Name: idx_admin_certs_download_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_certs_download_token ON public.admin_certificates USING btree (download_token);



--
-- Name: idx_admin_certs_serial; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_certs_serial ON public.admin_certificates USING btree (serial_number);



--
-- Name: idx_admin_mfa_recovery_codes_admin_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_mfa_recovery_codes_admin_id ON public.admin_mfa_recovery_codes USING btree (admin_id) WHERE (used_at IS NULL);



--
-- Name: idx_admin_passkeys_admin_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_passkeys_admin_id ON public.admin_passkeys USING btree (admin_id);



--
-- Name: idx_admin_session_auth_admin_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_session_auth_admin_id ON public.admin_session_auth USING btree (admin_id);



--
-- Name: idx_admin_saved_views_admin_page_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_admin_saved_views_admin_page_name ON public.admin_saved_views USING btree (admin_id, page_key, lower((name)::text));



--
-- Name: idx_admin_saved_views_shared; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_admin_saved_views_shared ON public.admin_saved_views USING btree (page_key) WHERE is_shared;



--
-- Name: idx_admin_export_presets_admin_key_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_admin_export_presets_admin_key_name ON public.admin_export_presets USING btree (admin_id, export_key, lower((name)::text));



--
-- Name: idx_ai_briefing_log_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_briefing_log_date ON public.ai_briefing_log USING btree (briefing_date DESC);


--
-- Name: idx_ai_usage_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_created ON public.ai_usage USING btree (created_at DESC);


--
-- Name: idx_ai_usage_feature_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_feature_created ON public.ai_usage USING btree (feature, created_at DESC);



--
-- Name: idx_business_discounts_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_business_discounts_user_id ON public.business_discounts USING btree (user_id);



--
-- Name: idx_business_profiles_approval_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_business_profiles_approval_status ON public.business_profiles USING btree (approval_status);



--
-- Name: idx_business_profiles_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_business_profiles_user_id ON public.business_profiles USING btree (user_id);



--
-- Name: idx_campaign_send_counts_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_send_counts_user ON public.campaign_send_counts USING btree (user_id);



--
-- Name: idx_campaigns_scenario_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaigns_scenario_kind ON public.campaigns USING btree (scenario_kind);



--
-- Name: idx_categories_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_categories_parent ON public.categories USING btree (parent_category_id);



--
-- Name: idx_categories_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_categories_slug ON public.categories USING btree (slug);



--
-- Name: idx_ceu_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ceu_user_id ON public.coupon_eligible_users USING btree (user_id);



--
-- Name: idx_content_translations_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_content_translations_queue ON public.content_translations USING btree (queued_at) WHERE ((status)::text = 'pending'::text);



--
-- Name: idx_content_translations_memory; Type: INDEX; Schema: public; Owner: -
-- Translation memory: a ready translation of the same source text in the same language (lib/i18n/content/memory.ts).
--

CREATE INDEX idx_content_translations_memory ON public.content_translations USING btree (locale, source_hash) WHERE ((status)::text = 'ready'::text);



--
-- Name: idx_content_translations_read; Type: INDEX; Schema: public; Owner: -
-- The overlay reads one language for a page of ids.
--

CREATE INDEX idx_content_translations_read ON public.content_translations USING btree (entity, locale, entity_id);



--
-- Name: idx_content_translations_search; Type: INDEX; Schema: public; Owner: -
-- Storefront search in any language ('simple': no stemming, any script).
--

CREATE INDEX idx_content_translations_search ON public.content_translations USING gin (to_tsvector('simple'::regconfig, COALESCE(text, ''::text)));



--
-- Name: idx_catalog_terms_updated; Type: INDEX; Schema: public; Owner: -
-- The translation job's change sweep.
--

CREATE INDEX idx_catalog_terms_updated ON public.catalog_terms USING btree (updated_at);



--
-- Name: idx_content_slugs_current; Type: INDEX; Schema: public; Owner: -
-- One current slug per entity and language; the overlay reads them for a page of ids.
--

CREATE UNIQUE INDEX idx_content_slugs_current ON public.content_slugs USING btree (entity, locale, entity_id) WHERE is_current;



--
-- Name: idx_content_slugs_slug; Type: INDEX; Schema: public; Owner: -
-- Resolving a slug of any language to its entity.
--

CREATE INDEX idx_content_slugs_slug ON public.content_slugs USING btree (entity, slug);



--
-- Name: idx_coupons_generated_for; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_coupons_generated_for ON public.coupons USING btree (generated_for_user_id, generated_for_campaign) WHERE (auto_generated = true);



--
-- Name: idx_custom_scenarios_enabled; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_custom_scenarios_enabled ON public.custom_scenarios USING btree (enabled) WHERE (enabled = true);


--
-- Name: idx_scenario_drafts_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_drafts_admin ON public.scenario_drafts USING btree (admin_id, updated_at DESC);



--
-- Name: idx_customer_health_history_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_health_history_user_time ON public.customer_health_history USING btree (user_id, snapshot_at DESC);



--
-- Name: idx_customer_health_last_computed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_health_last_computed ON public.customer_health USING btree (last_computed_at);



--
-- Name: idx_customer_health_risk_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_health_risk_score ON public.customer_health USING btree (churn_risk, score);



--
-- Name: idx_customer_health_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_health_score ON public.customer_health USING btree (score);



--
-- Name: idx_customer_health_trend_30d; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_health_trend_30d ON public.customer_health USING btree (trend_delta_30d) WHERE (trend_delta_30d < '-10'::integer);



--
-- Name: idx_customer_profiles_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_profiles_user_id ON public.customer_profiles USING btree (user_id);



--
-- Name: idx_customer_tag_defs_tag; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_tag_defs_tag ON public.customer_tag_definitions USING btree (tag);



--
-- Name: idx_customer_tags_tag; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_tags_tag ON public.customer_tags USING btree (tag);



--
-- Name: idx_customer_tags_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_customer_tags_user ON public.customer_tags USING btree (user_id);



--
-- Name: idx_debug_log_ts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_debug_log_ts ON public._debug_log USING btree (ts DESC);



--
-- Name: idx_delhivery_pickup_requests_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_delhivery_pickup_requests_created_at ON public.delhivery_pickup_requests USING btree (created_at DESC);



--
-- Name: idx_email_campaign_logs_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_campaign_logs_campaign ON public.email_campaign_logs USING btree (campaign_id);

-- The FK to users checks this column for every deleted user.
CREATE INDEX idx_email_campaign_logs_user ON public.email_campaign_logs USING btree (user_id);

CREATE UNIQUE INDEX idx_email_campaign_logs_push_device ON public.email_campaign_logs USING btree (campaign_id, push_device_id) WHERE (push_device_id IS NOT NULL);

CREATE INDEX idx_email_campaign_logs_push_due ON public.email_campaign_logs USING btree (send_after) WHERE ((channel)::text = 'push'::text AND (status)::text = ANY (ARRAY['queued'::text, 'deferred'::text]));



--
-- Name: idx_email_campaigns_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_campaigns_status ON public.email_campaigns USING btree (status);



--
-- Name: idx_email_logs_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_logs_entity ON public.email_logs USING btree (entity_type, entity_id);



--
-- Name: idx_email_logs_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_logs_kind ON public.email_logs USING btree (kind);



--
-- Name: idx_email_logs_sent_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_logs_sent_at ON public.email_logs USING btree (sent_at DESC);


--
-- Name: idx_message_logs_channel_sent_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_logs_channel_sent_at ON public.message_logs USING btree (channel, sent_at DESC);


--
-- Name: idx_message_logs_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_logs_kind ON public.message_logs USING btree (kind);



--
-- Name: idx_message_logs_provider_sid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_logs_provider_sid ON public.message_logs USING btree (provider_sid);



--
-- Name: idx_email_logs_status_sent_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_logs_status_sent_at ON public.email_logs USING btree (status, sent_at DESC);

-- The campaign per-person cap counts one person's emails of one campaign (canSendMarketing).
CREATE INDEX IF NOT EXISTS idx_email_logs_user_template_sent ON public.email_logs USING btree (user_id, template_name, sent_at DESC);



--
-- Name: idx_email_sent_campaign_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_sent_campaign_user ON public.email_campaigns_sent USING btree (campaign_kind, user_id, sent_at DESC);



--
-- Name: idx_email_sent_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_sent_channel ON public.email_campaigns_sent USING btree (campaign_kind, user_id, channel, sent_at DESC);



--
-- Name: idx_email_sent_clicked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_sent_clicked ON public.email_campaigns_sent USING btree (user_id, clicked_at DESC) WHERE ((clicked_at IS NOT NULL) AND (converted_at IS NULL));



--
-- Name: idx_email_sent_dedup_open; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_email_sent_dedup_open ON public.email_campaigns_sent USING btree (campaign_kind, user_id, COALESCE(reference_id, ''::character varying)) WHERE ((unsubscribed_at IS NULL) AND (bounced_at IS NULL) AND (complained_at IS NULL));



--
-- Name: idx_email_sent_user_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_sent_user_recent ON public.email_campaigns_sent USING btree (user_id, sent_at DESC);



--
-- Name: idx_expense_payments_expense_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expense_payments_expense_id ON public.expense_payments USING btree (expense_id);



--
-- Name: idx_expense_payments_payout_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expense_payments_payout_id ON public.expense_payments USING btree (payout_id);



--
-- Name: idx_expenses_due_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_due_date ON public.expenses USING btree (due_date);



--
-- Name: idx_expenses_grn_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_grn_id ON public.expenses USING btree (grn_id);



--
-- Name: idx_expenses_po_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_po_id ON public.expenses USING btree (po_id);



--
-- Name: idx_expenses_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_status ON public.expenses USING btree (status);



--
-- Name: idx_account_deletions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_account_deletions_user ON public.account_deletions USING btree (user_id);



--
-- Name: idx_failed_login_email_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_failed_login_email_time ON public.failed_login_attempts USING btree (email, created_at DESC);



--
-- Name: idx_failed_login_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_failed_login_user_time ON public.failed_login_attempts USING btree (user_id, created_at DESC) WHERE (user_id IS NOT NULL);



--
-- Name: idx_gallery_images_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gallery_images_created ON public.gallery_images USING btree (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_gallery_images_tenant_created ON public.gallery_images USING btree (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_gallery_images_tenant_source ON public.gallery_images USING btree (tenant_id, source);



--
-- Name: idx_merchant_sync_log_started_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_merchant_sync_log_started_at ON public.merchant_sync_log USING btree (started_at DESC);


--
-- Name: idx_merchant_gmc_status_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_merchant_gmc_status_status ON public.merchant_gmc_status USING btree (status);


--
-- Name: idx_merchant_gmc_status_title; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_merchant_gmc_status_title ON public.merchant_gmc_status USING gin (to_tsvector('simple'::regconfig, COALESCE(title, ''::text)));


--
-- Name: idx_amazon_sync_log_started_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amazon_sync_log_started_at ON public.amazon_sync_log USING btree (started_at DESC);


--
-- Name: idx_amazon_listing_status_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amazon_listing_status_status ON public.amazon_listing_status USING btree (status);


--
-- Name: idx_amazon_listing_status_title; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amazon_listing_status_title ON public.amazon_listing_status USING gin (to_tsvector('simple'::regconfig, COALESCE(title, ''::text)));


--
-- Name: idx_ads_daily_metrics_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_daily_metrics_date ON public.ads_daily_metrics USING btree (date);


--
-- Name: idx_ads_product_metrics_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_product_metrics_item ON public.ads_product_metrics USING btree (item_id, date);


--
-- Name: idx_ads_product_metrics_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_product_metrics_date ON public.ads_product_metrics USING btree (date);


--
-- Name: idx_ads_search_terms_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_search_terms_date ON public.ads_search_terms USING btree (date);


--
-- Name: idx_ads_geo_metrics_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_geo_metrics_date ON public.ads_geo_metrics USING btree (date);


--
-- Name: idx_ads_ads_approval; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_ads_approval ON public.ads_ads USING btree (approval_status);


--
-- Name: idx_ads_ad_groups_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_ad_groups_campaign ON public.ads_ad_groups USING btree (campaign_id);


--
-- Name: idx_ads_experiments_base_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_experiments_base_campaign ON public.ads_experiments USING btree (base_campaign_id);


--
-- Name: idx_ads_campaign_drafts_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_campaign_drafts_admin ON public.ads_campaign_drafts USING btree (admin_id, updated_at DESC);


--
-- Name: idx_ads_change_events_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_change_events_time ON public.ads_change_events USING btree (change_date_time DESC);


--
-- Name: idx_ads_change_log_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_change_log_created_at ON public.ads_change_log USING btree (created_at DESC);


--
-- Name: idx_ads_sync_log_started_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_sync_log_started_at ON public.ads_sync_log USING btree (started_at DESC);


--
-- Name: idx_ads_conversion_uploads_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_conversion_uploads_due ON public.ads_conversion_uploads USING btree (next_attempt_at) WHERE ((status)::text = 'pending'::text);


--
-- Name: idx_ads_conversion_uploads_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_conversion_uploads_created_at ON public.ads_conversion_uploads USING btree (created_at DESC);


--
-- Name: idx_ads_conversion_uploads_request_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_conversion_uploads_request_id ON public.ads_conversion_uploads USING btree (request_id) WHERE (request_id IS NOT NULL);


--
-- Name: idx_ads_conversion_requests_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_conversion_requests_due ON public.ads_conversion_requests USING btree (next_check_at) WHERE (finished_at IS NULL);


--
-- Name: idx_ads_conversion_requests_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_conversion_requests_created_at ON public.ads_conversion_requests USING btree (created_at DESC);

--
-- Name: idx_ads_alerts_active_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ads_alerts_active_key ON public.ads_alerts USING btree (dedupe_key) WHERE ((status)::text = ANY ((ARRAY['open'::character varying, 'dismissed'::character varying])::text[]));

--
-- Name: idx_ads_alerts_key_notified; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_alerts_key_notified ON public.ads_alerts USING btree (dedupe_key, notified_at DESC);

--
-- Name: idx_ads_alerts_status_seen; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ads_alerts_status_seen ON public.ads_alerts USING btree (status, last_seen_at DESC);


--
-- Name: idx_product_variants_asin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_variants_asin ON public.product_variants USING btree (asin) WHERE (asin IS NOT NULL);



--
-- Name: idx_notifications_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_created_at ON public.notifications USING btree (created_at DESC);



--
-- Name: idx_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);

CREATE INDEX idx_notifications_user_created ON public.notifications USING btree (user_id, created_at DESC);

CREATE INDEX idx_notifications_user_unread ON public.notifications USING btree (user_id) WHERE (is_read = false);

CREATE INDEX idx_push_devices_user_active ON public.push_devices USING btree (user_id) WHERE (disabled_at IS NULL);

CREATE INDEX idx_push_sends_user ON public.push_sends USING btree (user_id, sent_at DESC) WHERE (user_id IS NOT NULL);

CREATE INDEX idx_push_sends_device ON public.push_sends USING btree (push_device_id, sent_at DESC) WHERE (user_id IS NULL);

CREATE INDEX idx_push_queue_due ON public.push_queue USING btree (send_after);

CREATE INDEX idx_notifications_source_ref ON public.notifications USING btree (source, source_ref) WHERE (source_ref IS NOT NULL);

CREATE INDEX idx_admin_notifications_unread ON public.admin_notifications USING btree (is_read, created_at DESC);

CREATE INDEX idx_admin_notifications_entity ON public.admin_notifications USING btree (entity_type, entity_id);

CREATE INDEX idx_admin_notifications_recipient ON public.admin_notifications USING btree (recipient_admin_id, created_at DESC) WHERE recipient_admin_id IS NOT NULL;



--
-- Name: idx_orders_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_created_at ON public.orders USING btree (created_at DESC);



--
-- Name: idx_orders_source_external_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_orders_source_external_order_id ON public.orders USING btree (source, external_order_id) WHERE (external_order_id IS NOT NULL);


--
-- Name: idx_orders_gclid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_gclid ON public.orders USING btree (gclid) WHERE (gclid IS NOT NULL);


--
-- Name: idx_orders_customer_email_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_customer_email_trgm ON public.orders USING gin (customer_email public.gin_trgm_ops);



--
-- Name: idx_orders_customer_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_customer_name_trgm ON public.orders USING gin (customer_name public.gin_trgm_ops);



--
-- Name: idx_orders_invoice_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_invoice_date ON public.orders USING btree (invoice_date) WHERE (invoice_number IS NOT NULL);



--
-- Name: idx_orders_invoice_number_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_invoice_number_trgm ON public.orders USING gin (invoice_number public.gin_trgm_ops);



--
-- Name: idx_orders_irn; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_irn ON public.orders USING btree (irn) WHERE (irn IS NOT NULL);



--
-- Name: idx_orders_order_number; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_order_number ON public.orders USING btree (order_number);



--
-- Name: idx_orders_order_number_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_order_number_trgm ON public.orders USING gin (order_number public.gin_trgm_ops);



--
-- Name: idx_orders_original_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_original_order_id ON public.orders USING btree (original_order_id);



--
-- Name: idx_orders_awb_number_prefix; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_awb_number_prefix ON public.orders USING btree (awb_number text_pattern_ops) WHERE (awb_number IS NOT NULL);



--
-- Name: idx_orders_delivered_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_delivered_at ON public.orders USING btree (delivered_at) WHERE (delivered_at IS NOT NULL);



--
-- Name: idx_orders_payment_mode; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_payment_mode ON public.orders USING btree (payment_mode);



--
-- Name: idx_orders_payment_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_payment_status ON public.orders USING btree (payment_status);



--
-- Name: idx_orders_shipment_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_shipment_status ON public.orders USING btree (shipment_status) WHERE (shipment_status IS NOT NULL);



--
-- Name: idx_orders_shipped_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_shipped_at ON public.orders USING btree (shipped_at) WHERE (shipped_at IS NOT NULL);



--
-- Name: idx_orders_total_amount; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_total_amount ON public.orders USING btree (total_amount);



--
-- Name: idx_orders_payment_link_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_payment_link_id ON public.orders USING btree (payment_link_id) WHERE (payment_link_id IS NOT NULL);



--
-- Name: idx_orders_search_vector; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_search_vector ON public.orders USING gin (search_vector);



--
-- Name: idx_orders_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_source ON public.orders USING btree (source);



--
-- Name: idx_orders_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_status ON public.orders USING btree (status);



--
-- Name: idx_orders_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_user_id ON public.orders USING btree (user_id);



--
-- Name: idx_otp_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_otp_email ON public.otp_verifications USING btree (email);



--
-- Name: idx_otp_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_otp_expires ON public.otp_verifications USING btree (expires_at);



--
-- Name: idx_pae_log_product_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pae_log_product_id ON public.product_ai_enrichment_log USING btree (product_id);



--
-- Name: idx_pae_log_proposed_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pae_log_proposed_at ON public.product_ai_enrichment_log USING btree (proposed_at DESC);



--
-- Name: idx_pae_log_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pae_log_status ON public.product_ai_enrichment_log USING btree (status);



--
-- Name: idx_payments_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_order_id ON public.payments USING btree (order_id);



--
-- Name: idx_payments_transaction_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_transaction_id ON public.payments USING btree (transaction_id);



--
-- Name: idx_price_inflation_log_applied_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_price_inflation_log_applied_at ON public.price_inflation_log USING btree (applied_at DESC);



--
-- Name: idx_price_inflation_log_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_price_inflation_log_category ON public.price_inflation_log USING btree (category_id);



--
-- Name: idx_product_images_product_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_images_product_id ON public.product_images USING btree (product_id);



--
-- Name: idx_product_sub_variants_inventory_quantity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_sub_variants_inventory_quantity ON public.product_sub_variants USING btree (inventory_quantity);



--
-- Name: idx_product_unit_rules_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_unit_rules_unit ON public.product_unit_rules USING btree (product_unit_id) WHERE (is_active = true);



--
-- Name: idx_product_units_base; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_units_base ON public.product_units USING btree (variant_id) WHERE (is_base = true);



--
-- Name: idx_product_units_dimension; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_units_dimension ON public.product_units USING btree (dimension);



--
-- Name: idx_product_units_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_units_product ON public.product_units USING btree (product_id);



--
-- Name: idx_product_units_sub_variant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_units_sub_variant_id ON public.product_units USING btree (sub_variant_id) WHERE (sub_variant_id IS NOT NULL);



--
-- Name: idx_product_units_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_units_variant ON public.product_units USING btree (variant_id);



--
-- Name: idx_product_variants_product_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_variants_product_id ON public.product_variants USING btree (product_id);



--
-- Name: idx_products_ai_keywords; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_ai_keywords ON public.products USING gin (ai_keywords);



--
-- Name: idx_products_ai_search_tags; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_ai_search_tags ON public.products USING gin (ai_search_tags);



--
-- Name: idx_products_ai_use_cases; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_ai_use_cases ON public.products USING gin (ai_use_cases);



--
-- Name: idx_products_brand_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_brand_id ON public.products USING btree (brand_id);



--
-- Name: idx_products_category_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_category_id ON public.products USING btree (category_id);



--
-- Name: idx_products_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_is_active ON public.products USING btree (is_active);



--
-- Name: idx_products_is_featured; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_is_featured ON public.products USING btree (is_featured);



--
-- Name: idx_products_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_name_trgm ON public.products USING gin (name public.gin_trgm_ops);



--
-- Name: idx_products_search_vector; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_search_vector ON public.products USING gin (search_vector);



--
-- Name: idx_products_sku; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_sku ON public.products USING btree (sku);



--
-- Name: idx_products_sku_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_sku_trgm ON public.products USING gin (sku public.gin_trgm_ops);



--
-- Name: idx_products_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_slug ON public.products USING btree (slug);



--
-- Name: idx_order_adjustments_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_order_adjustments_order_id ON public.order_adjustments USING btree (order_id);

--
-- Name: idx_order_adjustments_rzp_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_order_adjustments_rzp_order ON public.order_adjustments USING btree (razorpay_order_id) WHERE (razorpay_order_id IS NOT NULL);

--
-- Name: idx_order_adjustments_one_open; Type: INDEX; Schema: public; Owner: -
-- At most one open (pending / awaiting payment) adjustment per order.
--

CREATE UNIQUE INDEX idx_order_adjustments_one_open ON public.order_adjustments USING btree (order_id) WHERE ((status)::text = ANY (ARRAY['pending_customer'::text, 'awaiting_payment'::text]));

--
-- Name: idx_variant_change_requests_order_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_variant_change_requests_order_id ON public.variant_change_requests USING btree (order_id);

--
-- Name: idx_variant_change_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_variant_change_requests_status ON public.variant_change_requests USING btree (status);

--
-- Name: idx_variant_change_requests_rzp_order; Type: INDEX; Schema: public; Owner: -
-- Partial-unique on the Razorpay order id — the idempotency anchor for the
-- collect (top-up) path so a payment can only settle one change request.
--

CREATE UNIQUE INDEX idx_variant_change_requests_rzp_order ON public.variant_change_requests USING btree (razorpay_order_id) WHERE (razorpay_order_id IS NOT NULL);

-- Manual shipment tracking: an order's timeline, and an aggregator's event id written once.
CREATE INDEX idx_order_tracking_updates_order ON public.order_tracking_updates USING btree (order_id, happened_at DESC);
CREATE UNIQUE INDEX idx_order_tracking_updates_external ON public.order_tracking_updates USING btree (order_id, external_id) WHERE (external_id IS NOT NULL);


--
-- Name: idx_rfq_reply_drafts_rfq_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_rfq_reply_drafts_rfq_admin ON public.rfq_reply_drafts USING btree (rfq_id, admin_id);



--
-- Name: idx_scenario_audit_admin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_audit_admin ON public.scenario_audit_log USING btree (admin_id, created_at DESC);



--
-- Name: idx_scenario_audit_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_audit_kind ON public.scenario_audit_log USING btree (scenario_kind, created_at DESC);



--
-- Name: idx_search_queries_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_search_queries_created_at ON public.search_queries USING btree (created_at);



--
-- Name: idx_service_accounts_admin_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_service_accounts_admin_id ON public.service_accounts USING btree (admin_id);



--
-- Name: idx_service_accounts_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_service_accounts_created_by ON public.service_accounts USING btree (created_by);



--
-- Name: idx_service_accounts_revoked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_service_accounts_revoked ON public.service_accounts USING btree (is_revoked);



--
-- Name: idx_service_accounts_serial; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_service_accounts_serial ON public.service_accounts USING btree (serial_number);



--
-- Name: idx_sub_variants_product_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sub_variants_product_id ON public.product_sub_variants USING btree (product_id);



--
-- Name: idx_sub_variants_variant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sub_variants_variant_id ON public.product_sub_variants USING btree (variant_id);



--
-- Name: idx_suppliers_contact_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suppliers_contact_name_trgm ON public.suppliers USING gin (contact_name public.gin_trgm_ops);



--
-- Name: idx_suppliers_gstin_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suppliers_gstin_trgm ON public.suppliers USING gin (gstin public.gin_trgm_ops);



--
-- Name: idx_suppliers_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suppliers_name_trgm ON public.suppliers USING gin (name public.gin_trgm_ops);



--
-- Name: idx_support_messages_session_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_messages_session_id ON public.support_messages USING btree (session_id);



--
-- Name: idx_support_sessions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_sessions_status ON public.support_sessions USING btree (status);



--
-- Name: idx_support_sessions_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_sessions_user_id ON public.support_sessions USING btree (user_id);


--
-- Name: idx_support_sessions_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_sessions_tenant_id ON public.support_sessions USING btree (tenant_id);

CREATE INDEX idx_support_sessions_open_activity ON public.support_sessions USING btree (last_message_at DESC) WHERE ((status)::text = 'open'::text);

CREATE INDEX idx_support_sessions_contact_phone ON public.support_sessions USING btree (contact_phone) WHERE (contact_phone IS NOT NULL);

CREATE INDEX idx_support_sessions_contact_email ON public.support_sessions USING btree (lower((contact_email)::text)) WHERE (contact_email IS NOT NULL);

CREATE INDEX idx_support_messages_session_created ON public.support_messages USING btree (session_id, created_at);

-- History pages: (created_at, id) keyset, newest first.
CREATE INDEX idx_support_messages_session_keyset ON public.support_messages USING btree (session_id, created_at, id);

CREATE UNIQUE INDEX idx_support_messages_client_id ON public.support_messages USING btree (session_id, client_id) WHERE (client_id IS NOT NULL);

CREATE INDEX idx_support_messages_provider_sid ON public.support_messages USING btree (provider_sid) WHERE (provider_sid IS NOT NULL);

CREATE INDEX idx_support_message_attachments_message ON public.support_message_attachments USING btree (message_id);

CREATE INDEX idx_support_ai_actions_session ON public.support_ai_actions USING btree (session_id, created_at DESC);

CREATE INDEX idx_support_note_closes_session ON public.support_note_closes USING btree (session_id);

CREATE INDEX idx_support_ai_actions_awaiting_admin ON public.support_ai_actions USING btree (created_at DESC) WHERE (((awaiting)::text = 'admin'::text) AND ((status)::text = 'pending'::text));

CREATE INDEX idx_support_ai_actions_entity ON public.support_ai_actions USING btree (entity_type, entity_id) WHERE (entity_id IS NOT NULL);

CREATE INDEX idx_support_messages_entity ON public.support_messages USING btree (entity_type, entity_id, created_at) WHERE (entity_id IS NOT NULL);

CREATE INDEX idx_support_messages_email_message_id ON public.support_messages USING btree (email_message_id) WHERE (email_message_id IS NOT NULL);

CREATE INDEX idx_reply_contexts_open_user ON public.reply_contexts USING btree (user_id, last_sent_at DESC) WHERE ((status)::text = 'open'::text);

CREATE INDEX idx_reply_contexts_entity ON public.reply_contexts USING btree (entity_type, entity_id, scenario);

CREATE INDEX idx_reply_contexts_open_phone ON public.reply_contexts USING btree (contact_phone) WHERE (((status)::text = 'open'::text) AND (contact_phone IS NOT NULL));

CREATE INDEX idx_reply_contexts_open_email ON public.reply_contexts USING btree (lower((contact_email)::text)) WHERE (((status)::text = 'open'::text) AND (contact_email IS NOT NULL));

CREATE INDEX idx_reply_context_sends_context ON public.reply_context_sends USING btree (context_id);

CREATE INDEX idx_reply_context_sends_provider_sid ON public.reply_context_sends USING btree (provider_sid) WHERE (provider_sid IS NOT NULL);

CREATE INDEX idx_reply_context_sends_email_message_id ON public.reply_context_sends USING btree (email_message_id) WHERE (email_message_id IS NOT NULL);



--
-- Name: idx_unique_primary_image_per_product; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_unique_primary_image_per_product ON public.product_images USING btree (product_id) WHERE (is_primary = true);



--
-- Name: idx_unique_primary_image_per_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_unique_primary_image_per_variant ON public.variant_images USING btree (variant_id) WHERE (is_primary = true);



--
-- Name: idx_variant_images_variant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_variant_images_variant_id ON public.variant_images USING btree (variant_id);



--
-- Name: idx_variants_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_variants_name_trgm ON public.product_variants USING gin (variant_name public.gin_trgm_ops);



--
-- Name: idx_variants_sku_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_variants_sku_trgm ON public.product_variants USING gin (sku public.gin_trgm_ops);



--
-- Name: idx_ws_connections_session_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ws_connections_session_id ON public.websocket_connections USING btree (session_id);



--
-- Name: orders_view_token_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX orders_view_token_idx ON public.orders USING btree (view_token);



--
-- Name: shelf_stock_location_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX shelf_stock_location_idx ON public.shelf_stock USING btree (location_id);



--
-- Name: shelf_stock_product_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX shelf_stock_product_idx ON public.shelf_stock USING btree (product_id);



--
-- Name: shelf_stock_uniq_var_no_subvar; Type: INDEX; Schema: public; Owner: -
-- PG14 treats NULLs as DISTINCT, so shelf_stock_unique does NOT prevent
-- duplicates when sub_variant_id IS NULL. These partial unique indexes cover
-- the NULL patterns (variant present / product-level) so a location can never
-- hold two stock rows for the same product/variant.
--

CREATE UNIQUE INDEX IF NOT EXISTS shelf_stock_uniq_var_no_subvar ON public.shelf_stock USING btree (location_id, product_id, variant_id) WHERE sub_variant_id IS NULL AND variant_id IS NOT NULL;



--
-- Name: shelf_stock_uniq_product_only; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX IF NOT EXISTS shelf_stock_uniq_product_only ON public.shelf_stock USING btree (location_id, product_id) WHERE variant_id IS NULL AND sub_variant_id IS NULL;



--
-- Name: uniq_product_units_one_base_product; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_one_base_product ON public.product_units USING btree (product_id) WHERE ((is_base = true) AND (variant_id IS NULL) AND (sub_variant_id IS NULL));



--
-- Name: uniq_product_units_one_base_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_one_base_variant ON public.product_units USING btree (variant_id) WHERE ((is_base = true) AND (variant_id IS NOT NULL) AND (sub_variant_id IS NULL));



--
-- Name: uniq_product_units_one_purchase_product; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_one_purchase_product ON public.product_units USING btree (product_id) WHERE ((is_purchase_default = true) AND (variant_id IS NULL) AND (sub_variant_id IS NULL));



--
-- Name: uniq_product_units_one_purchase_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_one_purchase_variant ON public.product_units USING btree (variant_id) WHERE ((is_purchase_default = true) AND (variant_id IS NOT NULL) AND (sub_variant_id IS NULL));



--
-- Name: uniq_product_units_product_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_product_unit ON public.product_units USING btree (product_id, unit) WHERE (variant_id IS NULL);



--
-- Name: uniq_product_units_one_base_sub_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_one_base_sub_variant ON public.product_units USING btree (sub_variant_id) WHERE ((is_base = true) AND (sub_variant_id IS NOT NULL));


--
-- Name: uniq_product_units_one_purchase_sub_variant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_one_purchase_sub_variant ON public.product_units USING btree (sub_variant_id) WHERE ((is_purchase_default = true) AND (sub_variant_id IS NOT NULL));


--
-- Name: uniq_product_units_sub_variant_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_product_units_sub_variant_unit ON public.product_units USING btree (sub_variant_id, unit) WHERE (sub_variant_id IS NOT NULL);



--
-- Name: uniq_product_units_variant_own_unit; Type: INDEX; Schema: public; Owner: -
-- Sub-variant rows are left out: a sub-variant's own set may reuse its variant's unit names.
--

CREATE UNIQUE INDEX uniq_product_units_variant_own_unit ON public.product_units USING btree (variant_id, unit) WHERE ((variant_id IS NOT NULL) AND (sub_variant_id IS NULL));


--
-- Name: product_suppliers indexes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_suppliers_product ON public.product_suppliers USING btree (product_id);

CREATE INDEX idx_product_suppliers_supplier ON public.product_suppliers USING btree (supplier_id);

CREATE INDEX idx_product_suppliers_variant ON public.product_suppliers USING btree (variant_id) WHERE (variant_id IS NOT NULL);

CREATE INDEX idx_product_suppliers_sub_variant ON public.product_suppliers USING btree (sub_variant_id) WHERE (sub_variant_id IS NOT NULL);

CREATE INDEX idx_product_suppliers_leaf_eff ON public.product_suppliers USING btree (product_id, variant_id, sub_variant_id, supplier_id, effective_date DESC);

CREATE INDEX idx_product_suppliers_supplier_sku ON public.product_suppliers USING btree (supplier_id, supplier_sku) WHERE (supplier_sku IS NOT NULL);

-- At most one preferred supplier per LEAF (product/variant/sub-variant). NULLs coalesced so
-- the nil-uuid stands in for "no variant/sub-variant" and participates in the unique key.
CREATE UNIQUE INDEX uq_product_suppliers_one_preferred
    ON public.product_suppliers (product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE (is_preferred = true);


--
-- Name: auth_sessions indexes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_sessions_principal ON public.auth_sessions USING btree (principal_type, principal_id) WHERE (revoked_at IS NULL);

CREATE INDEX idx_auth_sessions_expiry ON public.auth_sessions USING btree (expires_at);

-- Cookie-resolution key: the cookie carries a random opaque token; the DB stores only
-- SHA-256(token) here and resolveSession() looks it up by hash. Unique so a hash maps to at
-- most one session; NULL on legacy (pre-token) rows, which Postgres allows multiple of.
CREATE UNIQUE INDEX idx_auth_sessions_token_hash ON public.auth_sessions USING btree (token_hash);


-- hero_slides: active slides ordered for the homepage carousel
CREATE INDEX idx_hero_slides_active_order ON public.hero_slides USING btree (is_active, display_order) WHERE (is_active = true);

-- product_offers: active offers ordered for the homepage slider
CREATE INDEX idx_product_offers_active_order ON public.product_offers USING btree (is_active, display_order) WHERE (is_active = true);
-- product_offer_items: membership lookups both directions
CREATE INDEX idx_product_offer_items_product ON public.product_offer_items USING btree (product_id);


--
-- Name: idx_homepage_sections_active_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_homepage_sections_active_order ON public.homepage_sections USING btree (is_active, display_order) WHERE (is_active = true);

-- Barcode / serial scanning: fast lookup by scannable identifiers
CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products USING btree (barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_gtin ON public.products USING btree (gtin) WHERE gtin IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_variants_gtin ON public.product_variants USING btree (gtin) WHERE gtin IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_serials_serial ON public.product_serials USING btree (serial_number);
CREATE INDEX IF NOT EXISTS idx_product_serials_product ON public.product_serials USING btree (product_id);
CREATE INDEX IF NOT EXISTS idx_product_serials_status ON public.product_serials USING btree (status);
CREATE INDEX IF NOT EXISTS idx_product_serials_order ON public.product_serials USING btree (order_id) WHERE order_id IS NOT NULL;
-- A leaf's open batches: the stock valuation sums them per page of products (lib/orders/stock-valuation.ts).
CREATE INDEX IF NOT EXISTS idx_product_batches_leaf_open ON public.product_batches USING btree (product_id, variant_id, sub_variant_id) WHERE quantity_remaining > 0;
-- One in-stock serial per (product, serial_number): prevents duplicate in-stock units
CREATE UNIQUE INDEX IF NOT EXISTS uniq_product_serials_instock ON public.product_serials USING btree (product_id, serial_number) WHERE status = 'in_stock';
-- Serial numbers must be globally unique among in-stock units (no two in-stock
-- serials may share a number, even across different products).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_product_serials_instock_global ON public.product_serials USING btree (serial_number) WHERE status = 'in_stock';


--
-- Name: idx_offer_display_settings_visible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_offer_display_settings_visible ON public.offer_display_settings USING btree (is_visible, display_order);


--
-- Name: idx_loyalty_ledger_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_loyalty_ledger_user ON public.loyalty_ledger USING btree (user_id, created_at DESC);


--
-- Name: idx_loyalty_ledger_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_loyalty_ledger_order ON public.loyalty_ledger USING btree (order_id) WHERE (order_id IS NOT NULL);


--
-- Name: idx_loyalty_ledger_coupon; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_loyalty_ledger_coupon ON public.loyalty_ledger USING btree (coupon_id) WHERE (coupon_id IS NOT NULL);


--
-- Name: idx_loyalty_accounts_tier; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_loyalty_accounts_tier ON public.loyalty_accounts USING btree (tier, tier_updated_at DESC);


--
-- Name: idx_referrals_referrer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referrals_referrer ON public.referrals USING btree (referrer_user_id, status);


--
-- Name: idx_referral_signups_referrer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_referral_signups_referrer ON public.referral_signups USING btree (referrer_user_id, status);


--
-- Digital products, vault & customer subscriptions
--

CREATE INDEX idx_product_files_product ON public.product_files USING btree (product_id, display_order);
CREATE INDEX idx_product_files_draft ON public.product_files USING btree (draft_id) WHERE (draft_id IS NOT NULL);

CREATE INDEX idx_orders_subscription ON public.orders USING btree (subscription_id) WHERE subscription_id IS NOT NULL;
CREATE INDEX idx_upload_sessions_product ON public.upload_sessions USING btree (product_id, status);

-- One live session per admin + resource. closed_at IS NULL rows cover the "open" state;
-- closed sessions are historical and can repeat without conflict.
CREATE UNIQUE INDEX idx_editor_sessions_open
  ON public.editor_sessions (admin_id, resource_type, resource_id)
  WHERE closed_at IS NULL;

CREATE INDEX idx_editor_sessions_resource
  ON public.editor_sessions (resource_type, resource_id, started_at DESC);

-- Drafts dashboard ("mine"), deactivation release, and the SSE poll cursor.
CREATE INDEX idx_draft_locks_owner ON public.draft_locks (owner_admin_id) WHERE closed_at IS NULL;
CREATE INDEX idx_draft_locks_updated ON public.draft_locks (updated_at);
CREATE INDEX idx_draft_presence_seen ON public.draft_presence (seen_at);
-- One pending request per requester and draft; inbox / outbox reads; the sweep's pending scan.
CREATE UNIQUE INDEX idx_draft_access_requests_pending
  ON public.draft_access_requests (resource_type, resource_id, requester_admin_id) WHERE status = 'pending';
CREATE INDEX idx_draft_access_requests_holder ON public.draft_access_requests (holder_admin_id, created_at DESC);
CREATE INDEX idx_draft_access_requests_requester ON public.draft_access_requests (requester_admin_id, created_at DESC);
CREATE INDEX idx_offer_drafts_updated ON public.offer_drafts (updated_at DESC);

CREATE UNIQUE INDEX idx_campaign_drafts_kind ON public.campaign_drafts (kind);
CREATE INDEX idx_campaign_drafts_updated ON public.campaign_drafts (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_campaign_logs_campaign_channel ON public.email_campaign_logs (campaign_id, channel);

CREATE INDEX IF NOT EXISTS idx_channel_sync_log_channel ON public.channel_sync_log (channel, kind, started_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_alerts_active_key ON public.channel_alerts (channel, dedupe_key) WHERE ((status)::text = ANY ((ARRAY['open'::character varying, 'dismissed'::character varying])::text[]));

CREATE INDEX IF NOT EXISTS idx_channel_alerts_key_notified ON public.channel_alerts (channel, dedupe_key, notified_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_alerts_status_seen ON public.channel_alerts (channel, status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_change_log_channel ON public.channel_change_log (channel, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_gmc_product_performance_offer ON public.gmc_product_performance (offer_id, date);

CREATE INDEX IF NOT EXISTS idx_gmc_best_sellers_status ON public.gmc_best_sellers (report_date, catalog_status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_amazon_repricer_rules_sku ON public.amazon_repricer_rules (COALESCE(sku, ''));

CREATE INDEX IF NOT EXISTS idx_amazon_orders_updated ON public.amazon_orders (last_update_date DESC);

CREATE INDEX IF NOT EXISTS idx_amazon_order_items_order ON public.amazon_order_items (amazon_order_id);

CREATE INDEX IF NOT EXISTS idx_amazon_order_items_sku ON public.amazon_order_items (sku);

CREATE INDEX IF NOT EXISTS idx_amazon_finance_transactions_order ON public.amazon_finance_transactions (amazon_order_id) WHERE (amazon_order_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_amazon_finance_transactions_posted ON public.amazon_finance_transactions (posted_at DESC);

CREATE INDEX IF NOT EXISTS idx_amazon_finance_transactions_deferred_ref ON public.amazon_finance_transactions (deferred_transaction_id) WHERE (deferred_transaction_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_aads_search_terms_term ON public.aads_search_terms (search_term, date);

CREATE INDEX IF NOT EXISTS idx_aads_keywords_ad_group ON public.aads_keywords (ad_group_id);

CREATE INDEX IF NOT EXISTS idx_mads_daily_metrics_campaign ON public.mads_daily_metrics (campaign_id, date);

CREATE INDEX IF NOT EXISTS idx_mads_capi_events_status ON public.mads_capi_events (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mads_campaign_drafts_admin ON public.mads_campaign_drafts (admin_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_gallery_videos_tenant_created ON public.gallery_videos USING btree (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gallery_videos_tenant_source ON public.gallery_videos USING btree (tenant_id, source);
CREATE UNIQUE INDEX IF NOT EXISTS uq_gallery_videos_bucket_key ON public.gallery_videos USING btree (s3_bucket, s3_key);


-- Several drafts per entity (infra/docs/plans/MULTI_DRAFT_PLAN.md): the old key is a plain index.
CREATE INDEX IF NOT EXISTS idx_brand_drafts_brand ON public.brand_drafts USING btree (brand_id);
CREATE INDEX IF NOT EXISTS idx_category_drafts_category ON public.category_drafts USING btree (category_id);
CREATE INDEX IF NOT EXISTS idx_product_drafts_product ON public.product_drafts USING btree (product_id);
CREATE INDEX IF NOT EXISTS idx_supplier_drafts_supplier ON public.supplier_drafts USING btree (supplier_id);
CREATE INDEX IF NOT EXISTS idx_coupon_drafts_coupon ON public.coupon_drafts USING btree (coupon_id);
CREATE INDEX IF NOT EXISTS idx_homepage_draft_branches_updated ON public.homepage_draft_branches USING btree (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_review_form_drafts_form ON public.review_form_drafts USING btree (form_id);
CREATE INDEX IF NOT EXISTS idx_offer_drafts_offer ON public.offer_drafts USING btree (offer_id);
CREATE INDEX IF NOT EXISTS idx_entity_revisions_resource ON public.entity_revisions USING btree (resource_type, resource_id, revision DESC);

-- Razorpay: the captured webhook finds a payment by its Razorpay order id.
CREATE INDEX IF NOT EXISTS idx_payments_razorpay_order_id ON public.payments USING btree (((gateway_response ->> 'razorpay_order_id'::text)));
CREATE INDEX IF NOT EXISTS idx_payment_refunds_order ON public.payment_refunds USING btree (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_refunds_payment ON public.payment_refunds USING btree (razorpay_payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_refunds_pending ON public.payment_refunds USING btree (created_at) WHERE (status = 'pending'::text);
-- Bank transfer proofs: an order's latest, the admin review queue, and one open proof per order.
CREATE INDEX IF NOT EXISTS idx_bank_transfer_proofs_order ON public.bank_transfer_proofs USING btree (order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_bank_transfer_proofs_status_created ON public.bank_transfer_proofs USING btree (status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_transfer_proofs_open ON public.bank_transfer_proofs USING btree (order_id) WHERE ((status)::text = 'pending'::text);
-- UPI intents: the sweep and the admin confirmations page read by status; an order's payments by its ref.
CREATE INDEX IF NOT EXISTS idx_upi_payment_intents_status_created ON public.upi_payment_intents USING btree (status, created_at);
CREATE INDEX IF NOT EXISTS idx_upi_payment_intents_order ON public.upi_payment_intents USING btree (((refs ->> 'orderId'::text)));
-- UPG: one payer per UPI ID at a time; the queue behind it is read FIFO.
CREATE UNIQUE INDEX IF NOT EXISTS uq_upi_payment_intents_vpa_slot ON public.upi_payment_intents USING btree (receiving_vpa) WHERE ((status)::text = ANY (ARRAY['active'::text, 'processing'::text]));
CREATE INDEX IF NOT EXISTS idx_upi_payment_intents_vpa_queue ON public.upi_payment_intents USING btree (receiving_vpa, status, created_at) WHERE (receiving_vpa IS NOT NULL);
-- QR intents: the webhook finds one by its QR, the sweep reads the open ones; a payment finalises one intent.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_intents_qr ON public.payment_intents USING btree (razorpay_qr_id) WHERE (razorpay_qr_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_intents_payment ON public.payment_intents USING btree (razorpay_payment_id) WHERE (razorpay_payment_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_payment_intents_open ON public.payment_intents USING btree (status, expires_at) WHERE ((status)::text = ANY (ARRAY['pending'::text, 'paid'::text]));
CREATE UNIQUE INDEX IF NOT EXISTS uq_upi_bank_observations_utr ON public.upi_bank_observations USING btree (utr) WHERE (utr IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_upi_bank_observations_vpa_observed ON public.upi_bank_observations USING btree (receiving_vpa, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_disputes_order ON public.payment_disputes USING btree (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_disputes_open ON public.payment_disputes USING btree (respond_by) WHERE (status = ANY (ARRAY['open'::text, 'under_review'::text]));
CREATE INDEX IF NOT EXISTS idx_razorpay_settlements_settled_at ON public.razorpay_settlements USING btree (settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_razorpay_settlement_items_entity ON public.razorpay_settlement_items USING btree (entity_id);
CREATE INDEX IF NOT EXISTS idx_razorpay_settlement_items_payment ON public.razorpay_settlement_items USING btree (payment_id);
CREATE INDEX IF NOT EXISTS idx_razorpay_settlement_items_order ON public.razorpay_settlement_items USING btree (order_id);
CREATE INDEX IF NOT EXISTS idx_razorpay_settlement_items_scope ON public.razorpay_settlement_items USING btree (scope, source_tenant_id);

-- Marketplaces (database/marketplace.sql).
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_order_id ON public.marketplace_orders USING btree (order_id) WHERE (order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_alt_order_id ON public.marketplace_orders USING btree (channel, alt_order_id) WHERE (alt_order_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_channel_status ON public.marketplace_orders USING btree (channel, status, placed_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_stock_attention ON public.marketplace_orders USING btree (channel) WHERE ((stock_state)::text = ANY (ARRAY['short'::text, 'unmatched'::text]));
CREATE INDEX IF NOT EXISTS idx_marketplace_order_items_sku ON public.marketplace_order_items USING btree (channel, sku);
CREATE INDEX IF NOT EXISTS idx_marketplace_order_items_product ON public.marketplace_order_items USING btree (product_id) WHERE (product_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_marketplace_shipments_order ON public.marketplace_shipments USING btree (marketplace_order_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_shipments_packet ON public.marketplace_shipments USING btree (channel, packet_id) WHERE (packet_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_marketplace_shipments_manifest ON public.marketplace_shipments USING btree (channel, manifest_id) WHERE (manifest_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_marketplace_returns_order ON public.marketplace_returns USING btree (marketplace_order_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_returns_status ON public.marketplace_returns USING btree (channel, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_listings_sku ON public.marketplace_listings USING btree (channel, marketplace_sku) WHERE (marketplace_sku IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_listings_unit ON public.marketplace_listings USING btree (channel, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_status ON public.marketplace_listings USING btree (channel, status);
CREATE INDEX IF NOT EXISTS idx_marketplace_listing_tasks_open ON public.marketplace_listing_tasks USING btree (channel, submitted_at) WHERE ((status)::text = ANY (ARRAY['pending'::text, 'processing'::text]));
CREATE INDEX IF NOT EXISTS idx_marketplace_webhook_events_due ON public.marketplace_webhook_events USING btree (channel, next_attempt_at) WHERE ((status)::text = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_marketplace_webhook_events_received ON public.marketplace_webhook_events USING btree (channel, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_webhook_events_order ON public.marketplace_webhook_events USING btree (channel, external_order_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_settlements_settled ON public.marketplace_settlements USING btree (channel, settled_on DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_settlement_lines_settlement ON public.marketplace_settlement_lines USING btree (settlement_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_settlement_lines_order ON public.marketplace_settlement_lines USING btree (channel, external_order_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_settlement_lines_order_id ON public.marketplace_settlement_lines USING btree (order_id) WHERE (order_id IS NOT NULL);
-- Marketplace ads (database/marketplace-ads.sql).
CREATE INDEX IF NOT EXISTS idx_marketplace_ad_products_product ON public.marketplace_ad_products USING btree (channel, product_id) WHERE (product_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_marketplace_ad_imports_channel ON public.marketplace_ad_imports USING btree (channel, imported_at DESC);
CREATE INDEX IF NOT EXISTS idx_setup_guide_progress_state ON public.setup_guide_progress USING btree (state);
-- product_media / product_faqs
CREATE INDEX IF NOT EXISTS idx_product_media_root ON public.product_media USING btree (root_product_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_product_media_variant ON public.product_media USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_product_media_sub_variant ON public.product_media USING btree (sub_variant_id) WHERE (sub_variant_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_product_faqs_product ON public.product_faqs USING btree (product_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_category_faqs_category ON public.category_faqs USING btree (category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_entity_ai_log_entity ON public.entity_ai_enrichment_log USING btree (entity_type, entity_id, proposed_at DESC);
CREATE INDEX IF NOT EXISTS idx_entity_ai_log_status ON public.entity_ai_enrichment_log USING btree (status, proposed_at DESC);


--
-- Site Builder (tables/site-builder.sql).
--

CREATE INDEX idx_site_versions_target ON public.site_versions USING btree (target, target_key, version DESC);

CREATE INDEX idx_site_assets_created ON public.site_assets USING btree (created_at DESC);

CREATE INDEX idx_support_notes_session ON public.support_notes USING btree (session_id, created_at);
CREATE INDEX idx_support_ai_insights_session ON public.support_ai_insights USING btree (session_id, created_at DESC);
CREATE UNIQUE INDEX idx_support_ai_insights_message ON public.support_ai_insights USING btree (message_id) WHERE (message_id IS NOT NULL AND (kind)::text = 'message'::text);
CREATE INDEX idx_support_ai_insights_entity ON public.support_ai_insights USING btree (entity_type, entity_id) WHERE (entity_id IS NOT NULL);
CREATE INDEX idx_support_sessions_wa_list ON public.support_sessions USING btree (pinned_at DESC NULLS LAST, last_message_at DESC) WHERE ((wa_provider)::text = 'meta'::text);
CREATE INDEX idx_support_sessions_labels ON public.support_sessions USING gin (labels);
CREATE INDEX idx_support_messages_reply_to ON public.support_messages USING btree (reply_to_id) WHERE (reply_to_id IS NOT NULL);
CREATE INDEX idx_support_sessions_ai_reply_due ON public.support_sessions USING btree (ai_reply_due_at) WHERE (ai_reply_due_at IS NOT NULL);
CREATE INDEX idx_support_sessions_remind_at ON public.support_sessions USING btree (remind_at) WHERE (remind_at IS NOT NULL AND reminded_at IS NULL);
CREATE INDEX idx_support_message_parts_message ON public.support_message_parts USING btree (message_id);
CREATE INDEX idx_support_messages_text_trgm ON public.support_messages USING gin (message public.gin_trgm_ops);
CREATE UNIQUE INDEX idx_wa_quick_replies_shortcut ON public.wa_quick_replies USING btree (lower((shortcut)::text));
-- Team hub (tables/team-hub.sql).
CREATE INDEX idx_team_channel_members_admin ON public.team_channel_members USING btree (admin_id);
CREATE INDEX idx_team_messages_channel_created ON public.team_messages USING btree (channel_id, created_at DESC, id DESC);
CREATE INDEX idx_team_messages_thread ON public.team_messages USING btree (thread_root_id) WHERE (thread_root_id IS NOT NULL);
CREATE INDEX idx_team_messages_body_trgm ON public.team_messages USING gin (body public.gin_trgm_ops);
CREATE INDEX idx_team_messages_pinned ON public.team_messages USING btree (channel_id, pinned_at DESC) WHERE (pinned_at IS NOT NULL);
CREATE INDEX idx_team_channels_last_message ON public.team_channels USING btree (last_message_at DESC NULLS LAST);
CREATE INDEX idx_team_meetings_starts ON public.team_meetings USING btree (starts_at) WHERE ((status)::text = 'scheduled'::text);
CREATE INDEX idx_team_meeting_attendees_admin ON public.team_meeting_attendees USING btree (admin_id);
CREATE INDEX idx_support_sessions_wa_phone10 ON public.support_sessions USING btree (right(regexp_replace((contact_phone)::text, '\D'::text, ''::text, 'g'::text), 10)) WHERE (((wa_provider)::text = 'meta'::text) AND (contact_phone IS NOT NULL));

-- Warehouses section (tables/warehouses.sql) and order routing columns.
CREATE UNIQUE INDEX uq_product_warehouses_grain ON public.product_warehouses USING btree (warehouse_id, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX idx_product_warehouses_product ON public.product_warehouses USING btree (product_id);
CREATE INDEX idx_orders_warehouse ON public.orders USING btree (warehouse_id) WHERE (warehouse_id IS NOT NULL);
CREATE INDEX idx_orders_unassigned_open ON public.orders USING btree (created_at) WHERE (warehouse_id IS NULL AND shipped_at IS NULL);
CREATE INDEX idx_order_items_warehouse ON public.order_items USING btree (warehouse_id) WHERE (warehouse_id IS NOT NULL);
CREATE INDEX idx_delhivery_pickup_requests_warehouse ON public.delhivery_pickup_requests USING btree (warehouse_id, pickup_date);

-- Packing station (tables/packing.sql).
CREATE UNIQUE INDEX packaging_boxes_code_key ON public.packaging_boxes USING btree (lower(code)) WHERE (code IS NOT NULL);
CREATE INDEX idx_order_packages_order ON public.order_packages USING btree (order_id);
CREATE INDEX idx_order_packages_awb ON public.order_packages USING btree (awb_number) WHERE (awb_number IS NOT NULL);
CREATE UNIQUE INDEX uq_pack_sessions_open ON public.pack_sessions USING btree (order_id, COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE (status <> 'cancelled');
CREATE INDEX idx_pack_sessions_status ON public.pack_sessions USING btree (status, updated_at DESC);
CREATE INDEX idx_pack_events_session ON public.pack_events USING btree (session_id, created_at);
CREATE INDEX idx_pack_photos_order ON public.pack_photos USING btree (order_id, created_at);
-- product_addons / product_addon_targets
CREATE INDEX IF NOT EXISTS idx_product_addons_product ON public.product_addons USING btree (product_id, kind, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_addon_targets_leaf ON public.product_addon_targets USING btree (addon_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- document_addons
CREATE INDEX IF NOT EXISTS idx_document_addons_active ON public.document_addons USING btree (is_active, sort_order, name);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_received ON public.channel_enquiries USING btree (received_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_status ON public.channel_enquiries USING btree (status, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_phone ON public.channel_enquiries USING btree (phone_key) WHERE (phone_key IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_email ON public.channel_enquiries USING btree (lower(buyer_email)) WHERE (buyer_email IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_assigned ON public.channel_enquiries USING btree (assigned_to) WHERE (assigned_to IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_quotation ON public.channel_enquiries USING btree (quotation_id) WHERE (quotation_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_user ON public.channel_enquiries USING btree (user_id) WHERE (user_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_product ON public.channel_enquiries USING btree (product_id) WHERE (product_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_unprocessed ON public.channel_enquiries USING btree (created_at) WHERE (processed_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_channel_enquiries_variant ON public.channel_enquiries USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_conversion_rules_scope ON public.channel_conversion_rules USING btree (channel, scope, COALESCE(category_id, product_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_field_maps_field ON public.channel_field_maps USING btree (channel, channel_category, COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid), field);
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_products_unit ON public.channel_products USING btree (channel, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_channel_products_product ON public.channel_products USING btree (product_id);
CREATE INDEX IF NOT EXISTS idx_channel_products_variant ON public.channel_products USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_stock_unit ON public.channel_stock USING btree (channel, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_channel_stock_product ON public.channel_stock USING btree (product_id);
CREATE INDEX IF NOT EXISTS idx_channel_stock_variant ON public.channel_stock USING btree (variant_id) WHERE (variant_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_channel_stock_sub_variant ON public.channel_stock USING btree (sub_variant_id) WHERE (sub_variant_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gtin_candidates_unit_asin ON public.gtin_candidates USING btree (unit_level, unit_id, asin);
CREATE INDEX IF NOT EXISTS idx_gtin_candidates_pending ON public.gtin_candidates USING btree (product_id) WHERE ((status)::text = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_gtin_sync_runs_active ON public.gtin_sync_runs USING btree (created_at) WHERE ((status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[]));
-- One Controls job at a time per store: a second queued or running row is refused.
CREATE UNIQUE INDEX IF NOT EXISTS controls_operation_log_one_active ON public.controls_operation_log USING btree ((true)) WHERE ((status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[]));


--
-- Name: idx_product_price_history_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_price_history_product ON public.product_price_history USING btree (product_id, variant_id, sub_variant_id, recorded_at DESC);


--
-- Name: tasks and task_*; Type: INDEX; Schema: public; Owner: -
-- idx_tasks_source_open is the auto-task dedup key (one open task per source); the open partial indexes serve
-- "my open tasks", due-soon and the customer page.
--

CREATE UNIQUE INDEX task_projects_key_key ON public.task_projects USING btree (key);
CREATE UNIQUE INDEX idx_task_projects_one_default ON public.task_projects USING btree (is_default) WHERE is_default;
CREATE INDEX idx_task_statuses_project ON public.task_statuses USING btree (project_id, "position");
CREATE UNIQUE INDEX idx_task_statuses_project_key ON public.task_statuses USING btree (project_id, key) WHERE (key IS NOT NULL);
CREATE INDEX idx_task_components_project ON public.task_components USING btree (project_id, name);
CREATE INDEX idx_task_sprints_project ON public.task_sprints USING btree (project_id, state, created_at);
CREATE UNIQUE INDEX idx_task_sprints_one_active ON public.task_sprints USING btree (project_id) WHERE ((state)::text = 'active'::text);
CREATE UNIQUE INDEX idx_tasks_project_number ON public.tasks USING btree (project_id, number);
CREATE INDEX idx_tasks_project_rank ON public.tasks USING btree (project_id, rank);
CREATE INDEX idx_tasks_status_id ON public.tasks USING btree (status_id);
CREATE INDEX idx_tasks_sprint ON public.tasks USING btree (sprint_id, rank) WHERE (sprint_id IS NOT NULL);
CREATE INDEX idx_tasks_parent ON public.tasks USING btree (parent_id) WHERE (parent_id IS NOT NULL);
CREATE INDEX idx_tasks_labels ON public.tasks USING gin (labels);
CREATE INDEX idx_tasks_assigned_status_due ON public.tasks USING btree (assigned_to, status, due_date) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'in_progress'::character varying])::text[]));
CREATE INDEX idx_tasks_status_due ON public.tasks USING btree (status, due_date) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'in_progress'::character varying])::text[]));
CREATE INDEX idx_tasks_source ON public.tasks USING btree (source_kind, source_ref_id);
CREATE UNIQUE INDEX idx_tasks_source_open ON public.tasks USING btree (source_kind, source_ref_id) WHERE ((source_kind IS NOT NULL) AND ((status)::text = ANY ((ARRAY['pending'::character varying, 'in_progress'::character varying])::text[])));
CREATE INDEX idx_tasks_user_status ON public.tasks USING btree (user_id, status) WHERE (user_id IS NOT NULL);
CREATE INDEX idx_tasks_channel ON public.tasks USING btree (channel_id, created_at DESC) WHERE (channel_id IS NOT NULL);
CREATE INDEX idx_tasks_created_at ON public.tasks USING btree (created_at);
CREATE INDEX idx_tasks_completed_at ON public.tasks USING btree (completed_at) WHERE (completed_at IS NOT NULL);
CREATE INDEX idx_task_records_record ON public.task_records USING btree (kind, record_id);
CREATE INDEX idx_task_links_from ON public.task_links USING btree (from_task_id);
CREATE INDEX idx_task_links_to ON public.task_links USING btree (to_task_id);
CREATE UNIQUE INDEX idx_task_links_pair ON public.task_links USING btree (from_task_id, to_task_id, kind);
CREATE INDEX idx_task_comments_task ON public.task_comments USING btree (task_id, created_at);
CREATE INDEX idx_task_attachments_task ON public.task_attachments USING btree (task_id, created_at);
CREATE INDEX idx_task_worklogs_task ON public.task_worklogs USING btree (task_id, started_at);
CREATE INDEX idx_task_watchers_admin ON public.task_watchers USING btree (admin_id);
CREATE INDEX idx_task_activity_task ON public.task_activity USING btree (task_id, created_at);
CREATE INDEX idx_task_activity_created ON public.task_activity USING btree (created_at DESC);
CREATE INDEX idx_task_reminders_due ON public.task_reminders USING btree (remind_at) WHERE (sent_at IS NULL);
CREATE INDEX idx_task_reminders_task ON public.task_reminders USING btree (task_id, admin_id);
CREATE UNIQUE INDEX idx_admin_widget_layouts_admin_area ON public.admin_widget_layouts USING btree (admin_id, area_key) WHERE (admin_id IS NOT NULL);
CREATE UNIQUE INDEX idx_admin_widget_layouts_store_area ON public.admin_widget_layouts USING btree (area_key) WHERE (admin_id IS NULL);
CREATE INDEX idx_analytics_dashboards_owner ON public.analytics_dashboards USING btree (owner_id, updated_at DESC);
CREATE INDEX idx_analytics_dashboards_team ON public.analytics_dashboards USING btree (updated_at DESC) WHERE ((team_access)::text <> 'none'::text);
CREATE INDEX idx_analytics_dashboards_area ON public.analytics_dashboards USING btree (area_key, updated_at DESC) WHERE (area_key IS NOT NULL);
CREATE INDEX idx_analytics_dashboard_shares_admin ON public.analytics_dashboard_shares USING btree (admin_id);
CREATE INDEX idx_analytics_dashboard_watchers_admin ON public.analytics_dashboard_watchers USING btree (admin_id);
CREATE INDEX idx_bank_statement_imports_account ON public.bank_statement_imports USING btree (account_id, imported_at DESC);
CREATE UNIQUE INDEX uq_bank_statement_imports_file ON public.bank_statement_imports USING btree (account_id, file_sha256) WHERE ((status)::text = 'imported'::text);
CREATE INDEX idx_bank_transactions_account_date ON public.bank_transactions USING btree (account_id, txn_date DESC, line_index);
CREATE INDEX idx_bank_transactions_date ON public.bank_transactions USING btree (txn_date DESC, line_index);
CREATE INDEX idx_bank_transactions_import ON public.bank_transactions USING btree (import_id);
CREATE INDEX idx_bank_transactions_status ON public.bank_transactions USING btree (match_status, txn_date DESC);
CREATE INDEX idx_bank_transactions_utr ON public.bank_transactions USING btree (utr) WHERE (utr IS NOT NULL);
CREATE INDEX idx_bank_matches_record ON public.bank_matches USING btree (record_type, record_id);
CREATE INDEX IF NOT EXISTS idx_ebay_offers_product ON public.ebay_offers USING btree (product_id);
CREATE INDEX IF NOT EXISTS idx_ebay_offers_offer ON public.ebay_offers USING btree (offer_id) WHERE (offer_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ebay_category_choices_key ON public.ebay_category_choices USING btree (COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid), site);
CREATE INDEX IF NOT EXISTS idx_ebay_order_contacts_buyer ON public.ebay_order_contacts USING btree (buyer_ref) WHERE (buyer_ref IS NOT NULL);


--
-- Name: idx_price_versions_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_price_versions_product ON public.price_versions USING btree (product_id, variant_id, sub_variant_id, kind, scope, recorded_at DESC);

CREATE INDEX idx_price_versions_recorded ON public.price_versions USING btree (recorded_at, kind);
