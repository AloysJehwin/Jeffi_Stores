-- platform_invoices: Jeffi's tax invoice for a store's site design, paid for in the wizard's Your site step (kind
-- site_design, lib/site-studio/design-payment.ts). The check keeps its name, so the schema diff leaves it as it is:
-- this replaces it. Flagship only. Safe to run twice.
ALTER TABLE public.platform_invoices DROP CONSTRAINT IF EXISTS platform_invoices_kind_check;
ALTER TABLE public.platform_invoices ADD CONSTRAINT platform_invoices_kind_check CHECK (((kind)::text = ANY ((ARRAY['subscription'::character varying, 'wallet_topup'::character varying, 'site_design'::character varying])::text[])));
