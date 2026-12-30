-- products.off_with and categories.off_with: which category's or brand's switch took the row off sale, so that
-- switching it on brings back those rows and no others (infra/shared/store-core/src/lib/catalog/on-sale-switch.ts).
-- The schema diff adds the columns, but neither function nor triggers: this file does. What stands off sale in a
-- category or brand that is off today is marked as switched off with it, so it comes back with it as before.
-- Safe to run twice.

BEGIN;

CREATE OR REPLACE FUNCTION public.clear_off_with() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.off_with := NULL;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categories_off_with ON public.categories;
CREATE TRIGGER trg_categories_off_with BEFORE UPDATE OF is_active ON public.categories FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active AND OLD.off_with IS NOT DISTINCT FROM NEW.off_with) EXECUTE FUNCTION public.clear_off_with();

DROP TRIGGER IF EXISTS trg_products_off_with ON public.products;
CREATE TRIGGER trg_products_off_with BEFORE UPDATE OF is_active ON public.products FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active AND OLD.off_with IS NOT DISTINCT FROM NEW.off_with) EXECUTE FUNCTION public.clear_off_with();

-- No line in the change log per product.
SET LOCAL audit.skip = 'true';

UPDATE public.categories c SET off_with = p.id
  FROM public.categories p
 WHERE p.id = c.parent_category_id AND p.is_active IS NOT TRUE AND NOT p.is_draft
   AND c.is_active IS NOT TRUE AND NOT c.is_draft AND c.off_with IS NULL;

-- Its own category first, then that one's parent, then its brand.
UPDATE public.products p SET off_with = m.off_with
  FROM (SELECT x.id, COALESCE(c.id, pc.id, b.id) AS off_with
          FROM public.products x
          LEFT JOIN public.categories own ON own.id = x.category_id
          LEFT JOIN public.categories c ON c.id = own.id AND c.is_active IS NOT TRUE AND NOT c.is_draft
          LEFT JOIN public.categories pc ON pc.id = own.parent_category_id AND pc.is_active IS NOT TRUE AND NOT pc.is_draft
          LEFT JOIN public.brands b ON b.id = x.brand_id AND b.is_active IS NOT TRUE AND NOT b.is_draft
         WHERE x.is_active IS NOT TRUE AND NOT x.is_draft AND x.off_with IS NULL) m
 WHERE p.id = m.id AND m.off_with IS NOT NULL;

COMMIT;
