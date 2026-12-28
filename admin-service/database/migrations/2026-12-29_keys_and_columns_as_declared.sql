-- A release adds what is missing but never changes a key, an index or a column that exists, so older databases kept
-- these four as they were: Amazon's listing status could not be saved (ON CONFLICT (sku) without a key on sku), a second
-- sub-variant could not get its own base unit, a shelf took whole numbers only, and the assistant refused Excel and Word
-- files (their type names are longer than 64 characters). Everything here does nothing where it is right already.
DO $$
DECLARE v_key text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
     WHERE i.indrelid = 'public.amazon_listing_status'::regclass AND i.indisprimary AND i.indnkeyatts = 1 AND a.attname = 'sku'
  ) THEN
    DELETE FROM public.amazon_listing_status a USING public.amazon_listing_status b WHERE a.sku = b.sku AND a.ctid < b.ctid;
    SELECT conname INTO v_key FROM pg_constraint WHERE conrelid = 'public.amazon_listing_status'::regclass AND contype = 'p';
    IF v_key IS NOT NULL THEN EXECUTE format('ALTER TABLE public.amazon_listing_status DROP CONSTRAINT %I', v_key); END IF;
    ALTER TABLE public.amazon_listing_status ADD CONSTRAINT amazon_listing_status_pkey PRIMARY KEY (sku);
  END IF;
END $$;

DO $$
DECLARE i record;
BEGIN
  FOR i IN SELECT * FROM (VALUES
    ('uniq_product_units_one_base_product', 'product_id', 'is_base = true AND variant_id IS NULL'),
    ('uniq_product_units_one_base_variant', 'variant_id', 'is_base = true AND variant_id IS NOT NULL'),
    ('uniq_product_units_one_purchase_product', 'product_id', 'is_purchase_default = true AND variant_id IS NULL'),
    ('uniq_product_units_one_purchase_variant', 'variant_id', 'is_purchase_default = true AND variant_id IS NOT NULL')
  ) AS v(name, col, cond) LOOP
    IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = i.name AND indexdef NOT LIKE '%sub_variant_id%') THEN
      EXECUTE format('DROP INDEX public.%I', i.name);
      EXECUTE format('CREATE UNIQUE INDEX %I ON public.product_units USING btree (%I) WHERE (%s AND sub_variant_id IS NULL)', i.name, i.col, i.cond);
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.shelf_stock ALTER COLUMN quantity TYPE numeric(14,3);
ALTER TABLE public.admin_agent_attachments ALTER COLUMN mime_type TYPE character varying(128);
ALTER TABLE public.product_suppliers ALTER COLUMN notes TYPE text;
