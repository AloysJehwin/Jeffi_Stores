-- The Showcase multilingual add-on (₹99/month, autopay) is a subscription line of its own. The schema diff never
-- changes an existing CHECK, so the kind list is widened here. Safe to run twice.
ALTER TABLE public.billing_lines DROP CONSTRAINT IF EXISTS billing_lines_kind_check;
ALTER TABLE public.billing_lines ADD CONSTRAINT billing_lines_kind_check
    CHECK (kind IN ('store_plan','showcase_site','messaging_addon','ad_free','showcase_multilingual'));
