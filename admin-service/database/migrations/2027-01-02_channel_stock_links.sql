-- The links of channel_stock: a release adds the table, but no foreign key on a database that exists (copies of
-- foreign-keys.sql). The table is new and empty then. Safe to run twice.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_stock_product_fkey' AND conrelid = 'public.channel_stock'::regclass) THEN ALTER TABLE public.channel_stock ADD CONSTRAINT channel_stock_product_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_stock_variant_fkey' AND conrelid = 'public.channel_stock'::regclass) THEN ALTER TABLE public.channel_stock ADD CONSTRAINT channel_stock_variant_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_stock_sub_variant_fkey' AND conrelid = 'public.channel_stock'::regclass) THEN ALTER TABLE public.channel_stock ADD CONSTRAINT channel_stock_sub_variant_fkey FOREIGN KEY (sub_variant_id) REFERENCES public.product_sub_variants(id) ON DELETE CASCADE; END IF; END $$;

COMMIT;
