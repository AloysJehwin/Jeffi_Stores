-- Prices charged as entered outside India (admin-service/database/functions.sql, triggers.sql) on a database the schema
-- diff brought up to date: the diff adds neither functions nor triggers. A store already outside India then re-saves
-- its prices once; an Indian store is left as it is. Same definitions as the schema files; safe to run twice.

CREATE OR REPLACE FUNCTION public.price_as_entered() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    NEW.gst_percentage := 0;
    NEW.price_ex_gst := NEW.base_price;
    NEW.mrp_ex_gst := NEW.mrp;
    NEW.subscription_price_ex_gst := NEW.subscription_price;
  ELSIF TG_TABLE_NAME = 'product_addons' THEN
    NEW.gst_rate := 0;
  ELSE
    -- product_variants, product_sub_variants
    NEW.price_ex_gst := NEW.price;
    NEW.mrp_ex_gst := NEW.mrp;
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.reprice_as_entered() RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF public.store_country() = 'IN' THEN
    RETURN;
  END IF;
  UPDATE public.products SET base_price = base_price
   WHERE gst_percentage IS DISTINCT FROM 0 OR price_ex_gst IS DISTINCT FROM base_price
      OR mrp_ex_gst IS DISTINCT FROM mrp OR subscription_price_ex_gst IS DISTINCT FROM subscription_price;
  UPDATE public.product_variants SET price = price
   WHERE price_ex_gst IS DISTINCT FROM price OR mrp_ex_gst IS DISTINCT FROM mrp;
  UPDATE public.product_sub_variants SET price = price
   WHERE price_ex_gst IS DISTINCT FROM price OR mrp_ex_gst IS DISTINCT FROM mrp;
  UPDATE public.product_addons SET gst_rate = gst_rate WHERE gst_rate IS DISTINCT FROM 0;
END
$$;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
      ('trg_price_as_entered_products', 'products'),
      ('trg_price_as_entered_variants', 'product_variants'),
      ('trg_price_as_entered_sub_variants', 'product_sub_variants'),
      ('trg_price_as_entered_addons', 'product_addons')) AS v(name, tbl)
  LOOP
    IF to_regclass('public.' || t.tbl) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = t.name AND tgrelid = to_regclass('public.' || t.tbl)) THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW WHEN (public.store_country() <> %L) EXECUTE FUNCTION public.price_as_entered()',
        t.name, t.tbl, 'IN');
    END IF;
  END LOOP;
END
$$;

SELECT public.reprice_as_entered();
