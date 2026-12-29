-- controller-service: platform-only tables (flagship DB only, never a store tenant's). Load order comes from infra/scripts/db-files.mjs.

-- Jeffi's own tax invoices to tenants (plan subscription charges, wallet top-ups). One per Razorpay
-- payment (kind + external_ref), so the browser verify, admin verify and webhook paths issue it once.
CREATE TABLE IF NOT EXISTS public.platform_invoices (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tenant_id uuid NOT NULL,
    kind character varying(24) NOT NULL,
    external_ref character varying(64) NOT NULL,
    number character varying(40),
    document_id uuid,
    view_url text,
    taxable_inr numeric(12,2) NOT NULL DEFAULT 0,
    gst_inr numeric(12,2) NOT NULL DEFAULT 0,
    total_inr numeric(12,2) NOT NULL DEFAULT 0,
    emailed_to character varying(255),
    sent_at timestamp with time zone,
    error text,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- An export invoice: the store's country, and the papers that show its payment came in from abroad (the bank's FIRA and
-- the e-BRC made from it), entered by hand.
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS export_country character varying(2);
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS fira_ref character varying(64);
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS ebrc_ref character varying(64);

-- An invoice in the store's own currency: its total in that currency (total_inr is then the rupee value at the day's
-- rate, inr_rate rupees per unit) and the letter of undertaking it was issued under. None is issued while the console
-- has no LUT number: the row keeps error 'lut_missing' so the owner's invoices say why.
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS currency character(3) NOT NULL DEFAULT 'INR';
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS total numeric(12,2);
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS inr_rate numeric(14,6) NOT NULL DEFAULT 1;
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS lut_number character varying(32);
-- A held invoice's charge, as issuePlatformInvoice took it, so it can go out once a letter holds.
ALTER TABLE public.platform_invoices ADD COLUMN IF NOT EXISTS charge jsonb;
