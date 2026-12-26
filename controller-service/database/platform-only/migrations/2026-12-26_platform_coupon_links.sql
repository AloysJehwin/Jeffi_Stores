-- The links between the platform's coupon tables: the release's schema diff creates tables, not foreign keys.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_coupon_claims_coupon_id_fkey' AND conrelid = 'public.platform_coupon_claims'::regclass) THEN
    ALTER TABLE ONLY public.platform_coupon_claims ADD CONSTRAINT platform_coupon_claims_coupon_id_fkey
      FOREIGN KEY (coupon_id) REFERENCES public.platform_coupons(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_coupon_claims_owner_id_fkey' AND conrelid = 'public.platform_coupon_claims'::regclass) THEN
    ALTER TABLE ONLY public.platform_coupon_claims ADD CONSTRAINT platform_coupon_claims_owner_id_fkey
      FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_coupon_uses_claim_id_fkey' AND conrelid = 'public.platform_coupon_uses'::regclass) THEN
    ALTER TABLE ONLY public.platform_coupon_uses ADD CONSTRAINT platform_coupon_uses_claim_id_fkey
      FOREIGN KEY (claim_id) REFERENCES public.platform_coupon_claims(id) ON DELETE CASCADE;
  END IF;
END $$;
