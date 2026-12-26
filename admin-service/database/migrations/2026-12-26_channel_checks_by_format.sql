-- Channel columns take any well-formed channel id (constraints.sql: <table>_channel_format), so a new sales channel
-- needs no schema change. The old checks listed the channels by name; the schema diff never drops a constraint.
-- Safe to run twice.
ALTER TABLE public.channel_sync_log DROP CONSTRAINT IF EXISTS channel_sync_log_channel_check;
ALTER TABLE public.channel_alerts DROP CONSTRAINT IF EXISTS channel_alerts_channel_check;
ALTER TABLE public.marketplace_orders DROP CONSTRAINT IF EXISTS marketplace_orders_channel_check;
ALTER TABLE public.marketplace_order_items DROP CONSTRAINT IF EXISTS marketplace_order_items_channel_check;
ALTER TABLE public.marketplace_shipments DROP CONSTRAINT IF EXISTS marketplace_shipments_channel_check;
ALTER TABLE public.marketplace_returns DROP CONSTRAINT IF EXISTS marketplace_returns_channel_check;
ALTER TABLE public.marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_channel_check;
ALTER TABLE public.marketplace_listing_tasks DROP CONSTRAINT IF EXISTS marketplace_listing_tasks_channel_check;
ALTER TABLE public.marketplace_inventory_state DROP CONSTRAINT IF EXISTS marketplace_inventory_state_channel_check;
ALTER TABLE public.marketplace_webhook_events DROP CONSTRAINT IF EXISTS marketplace_webhook_events_channel_check;
ALTER TABLE public.marketplace_settlements DROP CONSTRAINT IF EXISTS marketplace_settlements_channel_check;
ALTER TABLE public.marketplace_settlement_lines DROP CONSTRAINT IF EXISTS marketplace_settlement_lines_channel_check;
ALTER TABLE public.marketplace_ad_daily DROP CONSTRAINT IF EXISTS marketplace_ad_daily_channel_check;
ALTER TABLE public.marketplace_ad_products DROP CONSTRAINT IF EXISTS marketplace_ad_products_channel_check;
ALTER TABLE public.marketplace_ad_imports DROP CONSTRAINT IF EXISTS marketplace_ad_imports_channel_check;
ALTER TABLE public.channel_brand_approvals DROP CONSTRAINT IF EXISTS channel_brand_approvals_channel_check;
ALTER TABLE public.channel_conversion_rules DROP CONSTRAINT IF EXISTS channel_conversion_rules_channel_check;
ALTER TABLE public.channel_field_maps DROP CONSTRAINT IF EXISTS channel_field_maps_channel_check;
