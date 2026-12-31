-- Release statements schema-diff.sh never applies (it adds no FKs and no triggers, and never alters a column).
-- Run on jeffi_stores as app_user by 12-manual.sh, after the diff of the platform and the control-plane set; idempotent.

-- Phone-channel campaign logs carry no email.
ALTER TABLE public.email_campaign_logs ALTER COLUMN email DROP NOT NULL;

-- Foreign keys added since 5c4ffbf4 (NOT VALID first so existing rows don't block the add, then validated).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bulk_job_items_job_fkey' AND conrelid = 'public.bulk_job_items'::regclass) THEN
    ALTER TABLE ONLY public.bulk_job_items ADD CONSTRAINT bulk_job_items_job_fkey FOREIGN KEY (job_id) REFERENCES public.bulk_jobs(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.bulk_job_items VALIDATE CONSTRAINT bulk_job_items_job_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campaign_drafts_kind_fkey' AND conrelid = 'public.campaign_drafts'::regclass) THEN
    ALTER TABLE ONLY public.campaign_drafts ADD CONSTRAINT campaign_drafts_kind_fkey FOREIGN KEY (kind) REFERENCES public.campaigns(kind) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.campaign_drafts VALIDATE CONSTRAINT campaign_drafts_kind_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'offer_drafts_offer_id_fkey' AND conrelid = 'public.offer_drafts'::regclass) THEN
    ALTER TABLE ONLY public.offer_drafts ADD CONSTRAINT offer_drafts_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES public.product_offers(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.offer_drafts VALIDATE CONSTRAINT offer_drafts_offer_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_note_closes_admin_id_fkey' AND conrelid = 'public.support_note_closes'::regclass) THEN
    ALTER TABLE ONLY public.support_note_closes ADD CONSTRAINT support_note_closes_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_note_closes_session_id_fkey' AND conrelid = 'public.support_note_closes'::regclass) THEN
    ALTER TABLE ONLY public.support_note_closes ADD CONSTRAINT support_note_closes_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.support_sessions(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_adjustment_lines_adjustment_id_fkey' AND conrelid = 'public.order_adjustment_lines'::regclass) THEN
    ALTER TABLE ONLY public.order_adjustment_lines ADD CONSTRAINT order_adjustment_lines_adjustment_id_fkey FOREIGN KEY (adjustment_id) REFERENCES public.order_adjustments(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.order_adjustment_lines VALIDATE CONSTRAINT order_adjustment_lines_adjustment_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_price_history_product_id_fkey' AND conrelid = 'public.product_price_history'::regclass) THEN
    ALTER TABLE ONLY public.product_price_history ADD CONSTRAINT product_price_history_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.product_price_history VALIDATE CONSTRAINT product_price_history_product_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_price_history_variant_id_fkey' AND conrelid = 'public.product_price_history'::regclass) THEN
    ALTER TABLE ONLY public.product_price_history ADD CONSTRAINT product_price_history_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.product_price_history VALIDATE CONSTRAINT product_price_history_variant_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_price_history_sub_variant_id_fkey' AND conrelid = 'public.product_price_history'::regclass) THEN
    ALTER TABLE ONLY public.product_price_history ADD CONSTRAINT product_price_history_sub_variant_id_fkey FOREIGN KEY (sub_variant_id) REFERENCES public.product_sub_variants(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.product_price_history VALIDATE CONSTRAINT product_price_history_sub_variant_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_adjustments_order_id_fkey' AND conrelid = 'public.order_adjustments'::regclass) THEN
    ALTER TABLE ONLY public.order_adjustments ADD CONSTRAINT order_adjustments_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.order_adjustments VALIDATE CONSTRAINT order_adjustments_order_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_adjustments_requested_by_admin_id_fkey' AND conrelid = 'public.order_adjustments'::regclass) THEN
    ALTER TABLE ONLY public.order_adjustments ADD CONSTRAINT order_adjustments_requested_by_admin_id_fkey FOREIGN KEY (requested_by_admin_id) REFERENCES public.admins(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.order_adjustments VALIDATE CONSTRAINT order_adjustments_requested_by_admin_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_template_family_fkey' AND conrelid = 'public.platform_template'::regclass) THEN
    ALTER TABLE ONLY public.platform_template ADD CONSTRAINT platform_template_family_fkey FOREIGN KEY (family_id) REFERENCES public.platform_template_family(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.platform_template VALIDATE CONSTRAINT platform_template_family_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_template_variant_template_fkey' AND conrelid = 'public.platform_template_variant'::regclass) THEN
    ALTER TABLE ONLY public.platform_template_variant ADD CONSTRAINT platform_template_variant_template_fkey FOREIGN KEY (template_id) REFERENCES public.platform_template(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.platform_template_variant VALIDATE CONSTRAINT platform_template_variant_template_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_template_version_variant_fkey' AND conrelid = 'public.platform_template_version'::regclass) THEN
    ALTER TABLE ONLY public.platform_template_version ADD CONSTRAINT platform_template_version_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.platform_template_variant(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.platform_template_version VALIDATE CONSTRAINT platform_template_version_variant_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pub_template_asset_variant_fkey' AND conrelid = 'public.pub_template_asset'::regclass) THEN
    ALTER TABLE ONLY public.pub_template_asset ADD CONSTRAINT pub_template_asset_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.pub_template_variant(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.pub_template_asset VALIDATE CONSTRAINT pub_template_asset_variant_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pub_template_family_fkey' AND conrelid = 'public.pub_template'::regclass) THEN
    ALTER TABLE ONLY public.pub_template ADD CONSTRAINT pub_template_family_fkey FOREIGN KEY (family_id) REFERENCES public.pub_template_family(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.pub_template VALIDATE CONSTRAINT pub_template_family_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pub_template_variant_template_fkey' AND conrelid = 'public.pub_template_variant'::regclass) THEN
    ALTER TABLE ONLY public.pub_template_variant ADD CONSTRAINT pub_template_variant_template_fkey FOREIGN KEY (template_id) REFERENCES public.pub_template(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.pub_template_variant VALIDATE CONSTRAINT pub_template_variant_template_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pub_template_version_variant_fkey' AND conrelid = 'public.pub_template_version'::regclass) THEN
    ALTER TABLE ONLY public.pub_template_version ADD CONSTRAINT pub_template_version_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.pub_template_variant(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.pub_template_version VALIDATE CONSTRAINT pub_template_version_variant_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sms_dlt_template_variant_fkey' AND conrelid = 'public.sms_dlt_template'::regclass) THEN
    ALTER TABLE ONLY public.sms_dlt_template ADD CONSTRAINT sms_dlt_template_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.template_variant(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.sms_dlt_template VALIDATE CONSTRAINT sms_dlt_template_variant_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'template_asset_variant_fkey' AND conrelid = 'public.template_asset'::regclass) THEN
    ALTER TABLE ONLY public.template_asset ADD CONSTRAINT template_asset_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.template_variant(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.template_asset VALIDATE CONSTRAINT template_asset_variant_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'template_family_fkey' AND conrelid = 'public.template'::regclass) THEN
    ALTER TABLE ONLY public.template ADD CONSTRAINT template_family_fkey FOREIGN KEY (family_id) REFERENCES public.template_family(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.template VALIDATE CONSTRAINT template_family_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'template_variant_template_fkey' AND conrelid = 'public.template_variant'::regclass) THEN
    ALTER TABLE ONLY public.template_variant ADD CONSTRAINT template_variant_template_fkey FOREIGN KEY (template_id) REFERENCES public.template(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.template_variant VALIDATE CONSTRAINT template_variant_template_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'template_version_variant_fkey' AND conrelid = 'public.template_version'::regclass) THEN
    ALTER TABLE ONLY public.template_version ADD CONSTRAINT template_version_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.template_variant(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.template_version VALIDATE CONSTRAINT template_version_variant_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_devices_user_id_fkey' AND conrelid = 'public.push_devices'::regclass) THEN
    ALTER TABLE ONLY public.push_devices ADD CONSTRAINT push_devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.push_devices VALIDATE CONSTRAINT push_devices_user_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_preferences_user_id_fkey' AND conrelid = 'public.notification_preferences'::regclass) THEN
    ALTER TABLE ONLY public.notification_preferences ADD CONSTRAINT notification_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.notification_preferences VALIDATE CONSTRAINT notification_preferences_user_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_sends_user_id_fkey' AND conrelid = 'public.push_sends'::regclass) THEN
    ALTER TABLE ONLY public.push_sends ADD CONSTRAINT push_sends_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.push_sends VALIDATE CONSTRAINT push_sends_user_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_sends_push_device_id_fkey' AND conrelid = 'public.push_sends'::regclass) THEN
    ALTER TABLE ONLY public.push_sends ADD CONSTRAINT push_sends_push_device_id_fkey FOREIGN KEY (push_device_id) REFERENCES public.push_devices(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.push_sends VALIDATE CONSTRAINT push_sends_push_device_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_queue_notification_id_fkey' AND conrelid = 'public.push_queue'::regclass) THEN
    ALTER TABLE ONLY public.push_queue ADD CONSTRAINT push_queue_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.push_queue VALIDATE CONSTRAINT push_queue_notification_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_queue_push_device_id_fkey' AND conrelid = 'public.push_queue'::regclass) THEN
    ALTER TABLE ONLY public.push_queue ADD CONSTRAINT push_queue_push_device_id_fkey FOREIGN KEY (push_device_id) REFERENCES public.push_devices(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.push_queue VALIDATE CONSTRAINT push_queue_push_device_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_campaign_logs_push_device_id_fkey' AND conrelid = 'public.email_campaign_logs'::regclass) THEN
    ALTER TABLE ONLY public.email_campaign_logs ADD CONSTRAINT email_campaign_logs_push_device_id_fkey FOREIGN KEY (push_device_id) REFERENCES public.push_devices(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.email_campaign_logs VALIDATE CONSTRAINT email_campaign_logs_push_device_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'email_campaign_logs_user_id_fkey' AND conrelid = 'public.email_campaign_logs'::regclass) THEN
    ALTER TABLE ONLY public.email_campaign_logs ADD CONSTRAINT email_campaign_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.email_campaign_logs VALIDATE CONSTRAINT email_campaign_logs_user_id_fkey;

-- product_media / product_faqs (new tables: nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_media_root_product_id_fkey' AND conrelid = 'public.product_media'::regclass) THEN
    ALTER TABLE ONLY public.product_media ADD CONSTRAINT product_media_root_product_id_fkey FOREIGN KEY (root_product_id) REFERENCES public.products(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_media_product_id_fkey' AND conrelid = 'public.product_media'::regclass) THEN
    ALTER TABLE ONLY public.product_media ADD CONSTRAINT product_media_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_media_variant_id_fkey' AND conrelid = 'public.product_media'::regclass) THEN
    ALTER TABLE ONLY public.product_media ADD CONSTRAINT product_media_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_media_sub_variant_id_fkey' AND conrelid = 'public.product_media'::regclass) THEN
    ALTER TABLE ONLY public.product_media ADD CONSTRAINT product_media_sub_variant_id_fkey FOREIGN KEY (sub_variant_id) REFERENCES public.product_sub_variants(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_faqs_product_id_fkey' AND conrelid = 'public.product_faqs'::regclass) THEN
    ALTER TABLE ONLY public.product_faqs ADD CONSTRAINT product_faqs_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
  END IF;
END $$;

-- channel_enquiries (new table: nothing to validate; its audit trigger too, which the diff never creates).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_enquiries_product_fkey' AND conrelid = 'public.channel_enquiries'::regclass) THEN
    ALTER TABLE ONLY public.channel_enquiries ADD CONSTRAINT channel_enquiries_product_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_enquiries_variant_fkey' AND conrelid = 'public.channel_enquiries'::regclass) THEN
    ALTER TABLE ONLY public.channel_enquiries ADD CONSTRAINT channel_enquiries_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_enquiries_user_fkey' AND conrelid = 'public.channel_enquiries'::regclass) THEN
    ALTER TABLE ONLY public.channel_enquiries ADD CONSTRAINT channel_enquiries_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_enquiries_assigned_to_fkey' AND conrelid = 'public.channel_enquiries'::regclass) THEN
    ALTER TABLE ONLY public.channel_enquiries ADD CONSTRAINT channel_enquiries_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES public.admins(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_enquiries_quotation_fkey' AND conrelid = 'public.channel_enquiries'::regclass) THEN
    ALTER TABLE ONLY public.channel_enquiries ADD CONSTRAINT channel_enquiries_quotation_fkey FOREIGN KEY (quotation_id) REFERENCES public.quotations(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_channel_enquiries' AND tgrelid = 'public.channel_enquiries'::regclass) THEN
    CREATE TRIGGER trg_audit_channel_enquiries AFTER DELETE OR UPDATE ON public.channel_enquiries FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('status,assigned_to,quotation_id,replied_at,product_id,variant_id');
  END IF;
END $$;

-- order_tracking_updates (new table: nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_tracking_updates_order_id_fkey' AND conrelid = 'public.order_tracking_updates'::regclass) THEN
    ALTER TABLE ONLY public.order_tracking_updates ADD CONSTRAINT order_tracking_updates_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_tracking_updates_created_by_admin_id_fkey' AND conrelid = 'public.order_tracking_updates'::regclass) THEN
    ALTER TABLE ONLY public.order_tracking_updates ADD CONSTRAINT order_tracking_updates_created_by_admin_id_fkey FOREIGN KEY (created_by_admin_id) REFERENCES public.admins(id) ON DELETE SET NULL;
  END IF;
END $$;

-- order_trackers, withdrawal_requests, team_wa_conversations.consent_by (new tables and a new column: nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_trackers_order_id_fkey' AND conrelid = 'public.order_trackers'::regclass) THEN
    ALTER TABLE ONLY public.order_trackers ADD CONSTRAINT order_trackers_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'withdrawal_requests_order_id_fkey' AND conrelid = 'public.withdrawal_requests'::regclass) THEN
    ALTER TABLE ONLY public.withdrawal_requests ADD CONSTRAINT withdrawal_requests_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'withdrawal_requests_user_id_fkey' AND conrelid = 'public.withdrawal_requests'::regclass) THEN
    ALTER TABLE ONLY public.withdrawal_requests ADD CONSTRAINT withdrawal_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'withdrawal_requests_handled_by_fkey' AND conrelid = 'public.withdrawal_requests'::regclass) THEN
    ALTER TABLE ONLY public.withdrawal_requests ADD CONSTRAINT withdrawal_requests_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES public.admins(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_wa_conversations_consent_by_fkey' AND conrelid = 'public.team_wa_conversations'::regclass) THEN
    ALTER TABLE ONLY public.team_wa_conversations ADD CONSTRAINT team_wa_conversations_consent_by_fkey FOREIGN KEY (consent_by) REFERENCES public.controller_users(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Incidents in Support (new tables: nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incidents_owner_controller_user_id_fkey' AND conrelid = 'public.support_incidents'::regclass) THEN
    ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_owner_controller_user_id_fkey FOREIGN KEY (owner_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incidents_created_by_controller_user_id_fkey' AND conrelid = 'public.support_incidents'::regclass) THEN
    ALTER TABLE ONLY public.support_incidents ADD CONSTRAINT support_incidents_created_by_controller_user_id_fkey FOREIGN KEY (created_by_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_reports_incident_id_fkey' AND conrelid = 'public.support_incident_reports'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_incident_id_fkey FOREIGN KEY (incident_id) REFERENCES public.support_incidents(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_reports_owner_id_fkey' AND conrelid = 'public.support_incident_reports'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_reports_tenant_id_fkey' AND conrelid = 'public.support_incident_reports'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_reports_added_by_controller_user_id_fkey' AND conrelid = 'public.support_incident_reports'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_reports ADD CONSTRAINT support_incident_reports_added_by_controller_user_id_fkey FOREIGN KEY (added_by_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_events_incident_id_fkey' AND conrelid = 'public.support_incident_events'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_incident_id_fkey FOREIGN KEY (incident_id) REFERENCES public.support_incidents(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_events_actor_controller_user_id_fkey' AND conrelid = 'public.support_incident_events'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_actor_controller_user_id_fkey FOREIGN KEY (actor_controller_user_id) REFERENCES public.controller_users(id) ON DELETE SET NULL;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_incident_events_owner_id_fkey' AND conrelid = 'public.support_incident_events'::regclass) THEN
    ALTER TABLE ONLY public.support_incident_events ADD CONSTRAINT support_incident_events_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE SET NULL;
  END IF;
END $$;

-- channel_products (new table: nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_products_product_fkey' AND conrelid = 'public.channel_products'::regclass) THEN
    ALTER TABLE ONLY public.channel_products ADD CONSTRAINT channel_products_product_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_products_variant_fkey' AND conrelid = 'public.channel_products'::regclass) THEN
    ALTER TABLE ONLY public.channel_products ADD CONSTRAINT channel_products_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_products_sub_variant_fkey' AND conrelid = 'public.channel_products'::regclass) THEN
    ALTER TABLE ONLY public.channel_products ADD CONSTRAINT channel_products_sub_variant_fkey FOREIGN KEY (sub_variant_id) REFERENCES public.product_sub_variants(id) ON DELETE CASCADE;
  END IF;
END $$;

-- eBay's tables (new tables: nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ebay_offers_product_fkey' AND conrelid = 'public.ebay_offers'::regclass) THEN
    ALTER TABLE ONLY public.ebay_offers ADD CONSTRAINT ebay_offers_product_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ebay_offers_variant_fkey' AND conrelid = 'public.ebay_offers'::regclass) THEN
    ALTER TABLE ONLY public.ebay_offers ADD CONSTRAINT ebay_offers_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ebay_offers_sub_variant_fkey' AND conrelid = 'public.ebay_offers'::regclass) THEN
    ALTER TABLE ONLY public.ebay_offers ADD CONSTRAINT ebay_offers_sub_variant_fkey FOREIGN KEY (sub_variant_id) REFERENCES public.product_sub_variants(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ebay_category_choices_category_fkey' AND conrelid = 'public.ebay_category_choices'::regclass) THEN
    ALTER TABLE ONLY public.ebay_category_choices ADD CONSTRAINT ebay_category_choices_category_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ebay_order_contacts_order_fkey' AND conrelid = 'public.ebay_order_contacts'::regclass) THEN
    ALTER TABLE ONLY public.ebay_order_contacts ADD CONSTRAINT ebay_order_contacts_order_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
  END IF;
END $$;
-- Own columns on admin lists (new table).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_list_columns_admin_id_fkey' AND conrelid = 'public.admin_list_columns'::regclass) THEN
    ALTER TABLE ONLY public.admin_list_columns ADD CONSTRAINT admin_list_columns_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON DELETE CASCADE;
  END IF;
END $$;

-- The country price version a store pays (control plane; a new table, so nothing to validate).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_price_sets_tenant_id_fkey' AND conrelid = 'public.tenant_price_sets'::regclass) THEN
    ALTER TABLE ONLY public.tenant_price_sets ADD CONSTRAINT tenant_price_sets_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_price_sets_set_id_fkey' AND conrelid = 'public.tenant_price_sets'::regclass) THEN
    ALTER TABLE ONLY public.tenant_price_sets ADD CONSTRAINT tenant_price_sets_set_id_fkey FOREIGN KEY (set_id) REFERENCES public.country_price_sets(id) ON DELETE RESTRICT;
  END IF;
END $$;

-- admin_card_alert_states, analytics_dashboard_watchers (new tables: nothing to validate); analytics_dashboards.area_key (new column, all NULL).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_card_alert_states_admin_id_fkey' AND conrelid = 'public.admin_card_alert_states'::regclass) THEN
    ALTER TABLE ONLY public.admin_card_alert_states ADD CONSTRAINT admin_card_alert_states_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_dashboard_watchers_dashboard_id_fkey' AND conrelid = 'public.analytics_dashboard_watchers'::regclass) THEN
    ALTER TABLE ONLY public.analytics_dashboard_watchers ADD CONSTRAINT analytics_dashboard_watchers_dashboard_id_fkey FOREIGN KEY (dashboard_id) REFERENCES public.analytics_dashboards(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_dashboard_watchers_admin_id_fkey' AND conrelid = 'public.analytics_dashboard_watchers'::regclass) THEN
    ALTER TABLE ONLY public.analytics_dashboard_watchers ADD CONSTRAINT analytics_dashboard_watchers_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.admins(id) ON DELETE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_dashboards_area_key_check' AND conrelid = 'public.analytics_dashboards'::regclass) THEN
    ALTER TABLE ONLY public.analytics_dashboards ADD CONSTRAINT analytics_dashboards_area_key_check CHECK (((area_key IS NULL) OR ((area_key)::text ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,4}$'::text)));
  END IF;
END $$;

-- The audit trigger of a new table (the diff creates no triggers).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_tax_rates' AND tgrelid = 'public.tax_rates'::regclass) THEN
    CREATE TRIGGER trg_audit_tax_rates AFTER INSERT OR DELETE OR UPDATE ON public.tax_rates FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
  END IF;
END $$;

-- Specifications are an object or NULL (function from functions.mjs, added after the main database had its triggers).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'normalize_products_specifications' AND tgrelid = 'public.products'::regclass) THEN
    CREATE TRIGGER normalize_products_specifications BEFORE INSERT OR UPDATE OF specifications ON public.products FOR EACH ROW WHEN (((new.specifications IS NOT NULL) AND (jsonb_typeof(new.specifications) <> 'object'::text))) EXECUTE FUNCTION public.normalize_product_specifications();
  END IF;
END $$;

-- Purchase order shipments (round of 30 Dec 2026).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'po_shipments_po_id_fkey' AND conrelid = 'public.po_shipments'::regclass) THEN
    ALTER TABLE ONLY public.po_shipments ADD CONSTRAINT po_shipments_po_id_fkey FOREIGN KEY (po_id) REFERENCES public.purchase_orders(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.po_shipments VALIDATE CONSTRAINT po_shipments_po_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'po_shipments_grn_id_fkey' AND conrelid = 'public.po_shipments'::regclass) THEN
    ALTER TABLE ONLY public.po_shipments ADD CONSTRAINT po_shipments_grn_id_fkey FOREIGN KEY (grn_id) REFERENCES public.grns(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.po_shipments VALIDATE CONSTRAINT po_shipments_grn_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'po_shipment_items_shipment_id_fkey' AND conrelid = 'public.po_shipment_items'::regclass) THEN
    ALTER TABLE ONLY public.po_shipment_items ADD CONSTRAINT po_shipment_items_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.po_shipments(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.po_shipment_items VALIDATE CONSTRAINT po_shipment_items_shipment_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'po_shipment_items_po_item_id_fkey' AND conrelid = 'public.po_shipment_items'::regclass) THEN
    ALTER TABLE ONLY public.po_shipment_items ADD CONSTRAINT po_shipment_items_po_item_id_fkey FOREIGN KEY (po_item_id) REFERENCES public.purchase_order_items(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.po_shipment_items VALIDATE CONSTRAINT po_shipment_items_po_item_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'po_shipment_documents_shipment_id_fkey' AND conrelid = 'public.po_shipment_documents'::regclass) THEN
    ALTER TABLE ONLY public.po_shipment_documents ADD CONSTRAINT po_shipment_documents_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.po_shipments(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.po_shipment_documents VALIDATE CONSTRAINT po_shipment_documents_shipment_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'po_shipment_events_shipment_id_fkey' AND conrelid = 'public.po_shipment_events'::regclass) THEN
    ALTER TABLE ONLY public.po_shipment_events ADD CONSTRAINT po_shipment_events_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.po_shipments(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE public.po_shipment_events VALIDATE CONSTRAINT po_shipment_events_shipment_id_fkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grns_shipment_id_fkey' AND conrelid = 'public.grns'::regclass) THEN
    ALTER TABLE ONLY public.grns ADD CONSTRAINT grns_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.po_shipments(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
ALTER TABLE public.grns VALIDATE CONSTRAINT grns_shipment_id_fkey;
