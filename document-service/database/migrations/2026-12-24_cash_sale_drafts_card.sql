-- A held counter bill abroad can be paid by card (the shop's own terminal). The release diff does not replace a
-- changed CHECK, so the constraint is dropped and added again (constraints.sql carries the same end state).
ALTER TABLE public.cash_sale_drafts DROP CONSTRAINT IF EXISTS cash_sale_drafts_payment_mode_check;
ALTER TABLE ONLY public.cash_sale_drafts ADD CONSTRAINT cash_sale_drafts_payment_mode_check CHECK (((payment_mode)::text = ANY ((ARRAY['cash'::character varying, 'upi'::character varying, 'upi_qr'::character varying, 'card'::character varying])::text[])));
