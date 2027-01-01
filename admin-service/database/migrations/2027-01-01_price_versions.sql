-- Starts price_versions: a release adds the table, never functions, triggers or foreign keys on a database that exists, so this
-- creates them (copies of functions.sql, triggers.sql and foreign-keys.sql), then brings in the prices known from before: the
-- price history, each supplier's dated rows and the change log. Safe to run twice: the older prices come in once.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_versions_product_id_fkey' AND conrelid = 'public.price_versions'::regclass) THEN ALTER TABLE public.price_versions ADD CONSTRAINT price_versions_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_versions_variant_id_fkey' AND conrelid = 'public.price_versions'::regclass) THEN ALTER TABLE public.price_versions ADD CONSTRAINT price_versions_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_versions_sub_variant_id_fkey' AND conrelid = 'public.price_versions'::regclass) THEN ALTER TABLE public.price_versions ADD CONSTRAINT price_versions_sub_variant_id_fkey FOREIGN KEY (sub_variant_id) REFERENCES public.product_sub_variants(id) ON DELETE CASCADE; END IF; END $$;

-- Every price the products have now, one row each (kinds: tables/price-versions.sql). 0 is no price.
CREATE OR REPLACE FUNCTION public.current_prices(p_products uuid[]) RETURNS TABLE(product_id uuid, variant_id uuid, sub_variant_id uuid, kind text, scope text, scope_name text, value numeric, ex_tax numeric, currency character varying)
    LANGUAGE sql STABLE
    AS $$
  WITH p AS (
    SELECT t.*, 1 + COALESCE(t.gst_percentage, 0) / 100.0 AS g FROM public.products t WHERE t.id = ANY (p_products)
  ),
  item AS (
    -- A product with variants sells by its variants: its own selling price is only what cards show as "from".
    SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, p.g,
           CASE WHEN NOT p.has_variants THEN p.base_price END AS price, CASE WHEN NOT p.has_variants THEN p.price_ex_gst END AS price_ex,
           CASE WHEN NOT p.has_variants THEN p.mrp END AS mrp, CASE WHEN NOT p.has_variants THEN p.mrp_ex_gst END AS mrp_ex,
           CASE WHEN NOT p.has_variants THEN p.discount_pct END AS discount, p.cost_price AS cost, p.subscription_price AS sub_price, p.subscription_prices AS sub_prices
      FROM p
    UNION ALL
    SELECT p.id, v.id, NULL, p.g, v.price, v.price_ex_gst, v.mrp, v.mrp_ex_gst, v.discount_pct, v.cost_price, v.subscription_price, v.subscription_prices
      FROM p JOIN public.product_variants v ON v.product_id = p.id
    UNION ALL
    SELECT p.id, v.id, s.id, p.g, s.price, s.price_ex_gst, s.mrp, s.mrp_ex_gst, s.discount_pct, NULL, s.subscription_price, s.subscription_prices
      FROM p JOIN public.product_variants v ON v.product_id = p.id JOIN public.product_sub_variants s ON s.variant_id = v.id
  ),
  bought AS (
    SELECT DISTINCT ON (ps.product_id, ps.variant_id, ps.sub_variant_id, ps.supplier_id)
           ps.product_id, COALESCE(ps.variant_id, s.variant_id) AS variant_id, ps.sub_variant_id, ps.supplier_id, su.name, ps.list_price, ps.discount_pct, ps.currency,
           CASE WHEN ps.list_price > 0 AND round(ps.list_price * (1 - COALESCE(ps.discount_pct, 0) / 100.0), 2) = ps.unit_cost
                THEN round(ps.list_price * (1 - COALESCE(ps.discount_pct, 0) / 100.0), 4)
                ELSE round(ps.unit_cost / CASE WHEN ps.gst_inclusive THEN p.g ELSE 1 END, 4) END AS cost
      FROM p JOIN public.product_suppliers ps ON ps.product_id = p.id
      LEFT JOIN public.product_sub_variants s ON s.id = ps.sub_variant_id
      LEFT JOIN public.suppliers su ON su.id = ps.supplier_id
     WHERE ps.is_active
     ORDER BY ps.product_id, ps.variant_id, ps.sub_variant_id, ps.supplier_id, ps.effective_date DESC, ps.created_at DESC
  ),
  prices AS (
    SELECT i.product_id, i.variant_id, i.sub_variant_id, k.kind, ''::text AS scope, NULL::text AS scope_name, k.value, k.ex_tax, NULL::varchar AS currency
      FROM item i CROSS JOIN LATERAL (VALUES
        ('selling', i.price, COALESCE(NULLIF(i.price_ex, 0), i.price / i.g)),
        ('mrp', i.mrp, COALESCE(NULLIF(i.mrp_ex, 0), i.mrp / i.g)),
        ('discount', i.discount, NULL),
        ('cost', i.cost, i.cost),
        ('subscription', i.sub_price, i.sub_price / i.g)) AS k(kind, value, ex_tax)
    UNION ALL
    SELECT i.product_id, i.variant_id, i.sub_variant_id, 'subscription', e.key, e.key, (e.value)::numeric, (e.value)::numeric / i.g, NULL
      FROM item i CROSS JOIN LATERAL jsonb_each_text(CASE WHEN jsonb_typeof(i.sub_prices) = 'object' THEN i.sub_prices ELSE '{}'::jsonb END) e
     WHERE e.value ~ '^[0-9]+(\.[0-9]+)?$'
    UNION ALL
    SELECT b.product_id, b.variant_id, b.sub_variant_id, k.kind, b.supplier_id::text, b.name, k.value, k.ex_tax, b.currency
      FROM bought b CROSS JOIN LATERAL (VALUES
        ('supplier_list', b.list_price, b.list_price),
        ('supplier_discount', CASE WHEN b.list_price > 0 THEN b.discount_pct END, NULL),
        ('supplier_cost', b.cost, b.cost)) AS k(kind, value, ex_tax)
    UNION ALL
    SELECT DISTINCT ON (u.product_id, u.variant_id, u.sub_variant_id, lower(u.unit), u.factor)
           u.product_id, COALESCE(u.variant_id, s.variant_id), u.sub_variant_id, 'unit', lower(u.unit) || ':' || trim_scale(u.factor), COALESCE(NULLIF(u.display_label, ''), u.unit), u.price_override, u.price_override / p.g, NULL
      FROM p JOIN public.product_units u ON u.product_id = p.id LEFT JOIN public.product_sub_variants s ON s.id = u.sub_variant_id
    UNION ALL
    SELECT a.product_id, NULL, NULL, 'service', a.id::text, a.name, a.price, a.price / (1 + COALESCE(CASE WHEN a.gst_from_product THEN p.gst_percentage ELSE a.gst_rate END, 0) / 100.0), NULL
      FROM p JOIN public.product_addons a ON a.product_id = p.id
    UNION ALL
    SELECT a.product_id, COALESCE(t.variant_id, s.variant_id), t.sub_variant_id, 'service', a.id::text, a.name, t.price, t.price / (1 + COALESCE(CASE WHEN a.gst_from_product THEN p.gst_percentage ELSE a.gst_rate END, 0) / 100.0), NULL
      FROM p JOIN public.product_addons a ON a.product_id = p.id JOIN public.product_addon_targets t ON t.addon_id = a.id LEFT JOIN public.product_sub_variants s ON s.id = t.sub_variant_id
     WHERE COALESCE(t.variant_id, t.sub_variant_id) IS NOT NULL
    UNION ALL
    SELECT DISTINCT ON (l.product_id, l.variant_id, l.sub_variant_id, l.channel)
           l.product_id, COALESCE(l.variant_id, s.variant_id), l.sub_variant_id, 'channel', l.channel::text, l.channel::text, l.listed_price, l.listed_price / p.g, NULL
      FROM p JOIN public.marketplace_listings l ON l.product_id = p.id LEFT JOIN public.product_sub_variants s ON s.id = l.sub_variant_id
    UNION ALL
    SELECT DISTINCT ON (o.product_id, o.variant_id, o.sub_variant_id, o.site)
           o.product_id, COALESCE(o.variant_id, s.variant_id), o.sub_variant_id, 'channel', 'ebay:' || o.site, 'eBay ' || o.site, o.typed_price, NULL, o.currency
      FROM p JOIN public.ebay_offers o ON o.product_id = p.id LEFT JOIN public.product_sub_variants s ON s.id = o.sub_variant_id
  )
  SELECT c.product_id, c.variant_id, c.sub_variant_id, c.kind, c.scope, c.scope_name, NULLIF(round(c.value, 4), 0), CASE WHEN c.value <> 0 THEN round(c.ex_tax, 4) END, c.currency FROM prices c
$$;


-- Appends each price of the products that differs from the last version recorded.
CREATE OR REPLACE FUNCTION public.record_price_versions(p_products uuid[]) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_admin uuid;
BEGIN
  BEGIN
    v_admin := NULLIF(current_setting('audit.admin_id', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_admin := NULL;
  END;
  INSERT INTO public.price_versions (product_id, variant_id, sub_variant_id, kind, scope, scope_name, value, ex_tax, currency, admin_id, actor)
  WITH today AS (
    SELECT c.*, COALESCE(c.sub_variant_id, c.variant_id, c.product_id) AS item FROM public.current_prices(p_products) c
  ),
  last AS (
    SELECT DISTINCT ON (i.item, l.kind, l.scope) l.*, i.item
      FROM public.price_versions l CROSS JOIN LATERAL (SELECT COALESCE(l.sub_variant_id, l.variant_id, l.product_id) AS item) i
     WHERE l.product_id = ANY (p_products)
     ORDER BY i.item, l.kind, l.scope, l.recorded_at DESC
  ),
  changed AS (
    SELECT t.product_id, t.variant_id, t.sub_variant_id, t.kind, t.scope, t.scope_name, t.value, t.ex_tax, t.currency
      FROM today t LEFT JOIN last l ON l.item = t.item AND l.kind = t.kind AND l.scope = t.scope
     WHERE t.value IS DISTINCT FROM l.value
    UNION ALL
    -- The supplier, unit, service or channel is gone: its price ends. Items deleted in this statement take their versions along.
    SELECT l.product_id, l.variant_id, l.sub_variant_id, l.kind, l.scope, l.scope_name, NULL, NULL, l.currency
      FROM last l
     WHERE l.value IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM today t WHERE t.item = l.item AND t.kind = l.kind AND t.scope = l.scope)
       AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = l.product_id)
       AND (l.variant_id IS NULL OR EXISTS (SELECT 1 FROM public.product_variants v WHERE v.id = l.variant_id))
       AND (l.sub_variant_id IS NULL OR EXISTS (SELECT 1 FROM public.product_sub_variants s WHERE s.id = l.sub_variant_id))
  )
  SELECT c.product_id, c.variant_id, c.sub_variant_id, c.kind, c.scope, c.scope_name, c.value, c.ex_tax, c.currency, v_admin, NULLIF(current_setting('audit.actor', true), '')
    FROM changed c;
END
$$;


-- Statement-level, so a save that rewrites hundreds of sub-variants reads each product once. TG_ARGV: the price columns; an
-- update that changes none of them (stock, views) is skipped.
CREATE OR REPLACE FUNCTION public.track_price_versions() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
DECLARE
  v_ids uuid[];
  v_id text := CASE TG_TABLE_NAME WHEN 'products' THEN 'n.id' WHEN 'product_addon_targets' THEN '(SELECT a.product_id FROM public.product_addons a WHERE a.id = n.addon_id)' ELSE 'n.product_id' END;
  v_cols text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    EXECUTE format('SELECT array_agg(DISTINCT %s) FROM new_rows n', v_id) INTO v_ids;
  ELSIF TG_OP = 'DELETE' THEN
    EXECUTE format('SELECT array_agg(DISTINCT %s) FROM old_rows n', v_id) INTO v_ids;
  ELSE
    SELECT string_agg(format('n.%1$I IS DISTINCT FROM o.%1$I', c), ' OR ') INTO v_cols FROM unnest(string_to_array(TG_ARGV[0], ',')) c;
    EXECUTE format('SELECT array_agg(DISTINCT %s) FROM new_rows n JOIN old_rows o ON o.id = n.id WHERE %s', v_id, v_cols) INTO v_ids;
  END IF;
  v_ids := array_remove(v_ids, NULL);
  IF cardinality(v_ids) > 0 THEN PERFORM public.record_price_versions(v_ids); END IF;
  RETURN NULL;
END
$_$;

DROP TRIGGER IF EXISTS trg_price_versions_products_ins ON public.products;
CREATE TRIGGER trg_price_versions_products_ins AFTER INSERT ON public.products REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_products_upd ON public.products;
CREATE TRIGGER trg_price_versions_products_upd AFTER UPDATE ON public.products REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('base_price,price_ex_gst,mrp,mrp_ex_gst,discount_pct,subscription_price,subscription_prices,cost_price,gst_percentage,has_variants');
DROP TRIGGER IF EXISTS trg_price_versions_variants_ins ON public.product_variants;
CREATE TRIGGER trg_price_versions_variants_ins AFTER INSERT ON public.product_variants REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_variants_upd ON public.product_variants;
CREATE TRIGGER trg_price_versions_variants_upd AFTER UPDATE ON public.product_variants REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('price,price_ex_gst,mrp,mrp_ex_gst,discount_pct,subscription_price,subscription_prices,cost_price');
DROP TRIGGER IF EXISTS trg_price_versions_sub_variants_ins ON public.product_sub_variants;
CREATE TRIGGER trg_price_versions_sub_variants_ins AFTER INSERT ON public.product_sub_variants REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_sub_variants_upd ON public.product_sub_variants;
CREATE TRIGGER trg_price_versions_sub_variants_upd AFTER UPDATE ON public.product_sub_variants REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('price,price_ex_gst,mrp,mrp_ex_gst,discount_pct,subscription_price,subscription_prices');
DROP TRIGGER IF EXISTS trg_price_versions_suppliers_ins ON public.product_suppliers;
CREATE TRIGGER trg_price_versions_suppliers_ins AFTER INSERT ON public.product_suppliers REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_suppliers_upd ON public.product_suppliers;
CREATE TRIGGER trg_price_versions_suppliers_upd AFTER UPDATE ON public.product_suppliers REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('unit_cost,list_price,discount_pct,gst_inclusive,currency,is_active,effective_date');
DROP TRIGGER IF EXISTS trg_price_versions_suppliers_del ON public.product_suppliers;
CREATE TRIGGER trg_price_versions_suppliers_del AFTER DELETE ON public.product_suppliers REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_units_ins ON public.product_units;
CREATE TRIGGER trg_price_versions_units_ins AFTER INSERT ON public.product_units REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_units_upd ON public.product_units;
CREATE TRIGGER trg_price_versions_units_upd AFTER UPDATE ON public.product_units REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('price_override,unit,factor');
DROP TRIGGER IF EXISTS trg_price_versions_units_del ON public.product_units;
CREATE TRIGGER trg_price_versions_units_del AFTER DELETE ON public.product_units REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_services_ins ON public.product_addons;
CREATE TRIGGER trg_price_versions_services_ins AFTER INSERT ON public.product_addons REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_services_upd ON public.product_addons;
CREATE TRIGGER trg_price_versions_services_upd AFTER UPDATE ON public.product_addons REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('price,gst_rate,gst_from_product');
DROP TRIGGER IF EXISTS trg_price_versions_services_del ON public.product_addons;
CREATE TRIGGER trg_price_versions_services_del AFTER DELETE ON public.product_addons REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_service_targets_ins ON public.product_addon_targets;
CREATE TRIGGER trg_price_versions_service_targets_ins AFTER INSERT ON public.product_addon_targets REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_service_targets_upd ON public.product_addon_targets;
CREATE TRIGGER trg_price_versions_service_targets_upd AFTER UPDATE ON public.product_addon_targets REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('price');
DROP TRIGGER IF EXISTS trg_price_versions_service_targets_del ON public.product_addon_targets;
CREATE TRIGGER trg_price_versions_service_targets_del AFTER DELETE ON public.product_addon_targets REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_listings_ins ON public.marketplace_listings;
CREATE TRIGGER trg_price_versions_listings_ins AFTER INSERT ON public.marketplace_listings REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_listings_upd ON public.marketplace_listings;
CREATE TRIGGER trg_price_versions_listings_upd AFTER UPDATE ON public.marketplace_listings REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('listed_price');
DROP TRIGGER IF EXISTS trg_price_versions_listings_del ON public.marketplace_listings;
CREATE TRIGGER trg_price_versions_listings_del AFTER DELETE ON public.marketplace_listings REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_ebay_ins ON public.ebay_offers;
CREATE TRIGGER trg_price_versions_ebay_ins AFTER INSERT ON public.ebay_offers REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();
DROP TRIGGER IF EXISTS trg_price_versions_ebay_upd ON public.ebay_offers;
CREATE TRIGGER trg_price_versions_ebay_upd AFTER UPDATE ON public.ebay_offers REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions('typed_price,currency');
DROP TRIGGER IF EXISTS trg_price_versions_ebay_del ON public.ebay_offers;
CREATE TRIGGER trg_price_versions_ebay_del AFTER DELETE ON public.ebay_offers REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_price_versions();

INSERT INTO public.price_versions (product_id, variant_id, sub_variant_id, kind, scope, scope_name, value, ex_tax, currency, admin_id, actor, source, change_id, recorded_at)
WITH item AS (
  SELECT p.id AS entity, 'products' AS tbl, p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, p.created_at, p.has_variants, 1 + COALESCE(p.gst_percentage, 0) / 100.0 AS g FROM public.products p
  UNION ALL
  SELECT v.id, 'product_variants', p.id, v.id, NULL, v.created_at, false, 1 + COALESCE(p.gst_percentage, 0) / 100.0 FROM public.product_variants v JOIN public.products p ON p.id = v.product_id
  UNION ALL
  SELECT s.id, 'product_sub_variants', p.id, v.id, s.id, s.created_at, false, 1 + COALESCE(p.gst_percentage, 0) / 100.0
    FROM public.product_sub_variants s JOIN public.product_variants v ON v.id = s.variant_id JOIN public.products p ON p.id = v.product_id
),
logged AS (
  SELECT i.*, k.kind, a.created_at AS at, a.admin_id, a.metadata->>'actor' AS actor, a.diff->k.col->>'from' AS was, a.diff->k.col->>'to' AS becomes,
         row_number() OVER (PARTITION BY a.entity_type, a.entity_id, k.col ORDER BY a.created_at) AS nth
    FROM public.admin_audit_log a
    JOIN item i ON i.tbl = a.entity_type AND i.entity::text = a.entity_id
    CROSS JOIN (VALUES ('base_price', 'selling'), ('price', 'selling'), ('mrp', 'mrp'), ('discount_pct', 'discount'), ('cost_price', 'cost')) AS k(col, kind)
   WHERE a.action = 'update' AND a.diff ? k.col AND NOT (i.has_variants AND k.kind IN ('selling', 'mrp', 'discount'))
),
seen AS (
  SELECT l.product_id, l.variant_id, l.sub_variant_id, l.kind, ''::text AS scope, NULL::text AS scope_name, l.becomes AS value, l.g, NULL::numeric AS ex_tax, NULL::varchar AS currency, l.admin_id, l.actor, l.at FROM logged l
  UNION ALL
  -- What it was before the first change the log knows.
  SELECT l.product_id, l.variant_id, l.sub_variant_id, l.kind, '', NULL, l.was, l.g, NULL, NULL, NULL, NULL, LEAST(l.created_at, l.at - interval '1 second') FROM logged l WHERE l.nth = 1
  UNION ALL
  SELECT h.product_id, h.variant_id, h.sub_variant_id, k.kind, '', NULL, k.value::text, i.g, k.ex_tax, NULL, NULL, NULL, h.recorded_at
    FROM public.product_price_history h
    JOIN item i ON i.entity = COALESCE(h.sub_variant_id, h.variant_id, h.product_id)
    CROSS JOIN LATERAL (VALUES ('selling', h.price, h.price_ex_gst), ('mrp', h.mrp, NULL)) AS k(kind, value, ex_tax)
   WHERE h.price > 0 AND NOT i.has_variants
  UNION ALL
  SELECT ps.product_id, COALESCE(ps.variant_id, s.variant_id), ps.sub_variant_id, k.kind, ps.supplier_id::text, su.name, k.value::text, 1, k.ex_tax, ps.currency, NULL, NULL,
         CASE WHEN ps.effective_date < ps.created_at::date THEN ps.effective_date::timestamptz ELSE ps.created_at END
    FROM public.product_suppliers ps
    JOIN public.products p ON p.id = ps.product_id
    LEFT JOIN public.product_sub_variants s ON s.id = ps.sub_variant_id
    LEFT JOIN public.suppliers su ON su.id = ps.supplier_id
    CROSS JOIN LATERAL (SELECT round(ps.unit_cost / CASE WHEN ps.gst_inclusive THEN 1 + COALESCE(p.gst_percentage, 0) / 100.0 ELSE 1 END, 4) AS cost) c
    CROSS JOIN LATERAL (VALUES ('supplier_cost', c.cost, c.cost), ('supplier_list', ps.list_price, ps.list_price), ('supplier_discount', CASE WHEN ps.list_price > 0 THEN ps.discount_pct END, NULL)) AS k(kind, value, ex_tax)
),
read AS (
  SELECT s.*, NULLIF(round(CASE WHEN s.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN s.value::numeric END, 4), 0) AS price FROM seen s
),
steps AS (
  SELECT r.*, lag(r.price) OVER w AS before, row_number() OVER w AS n
    FROM read r WINDOW w AS (PARTITION BY r.product_id, r.variant_id, r.sub_variant_id, r.kind, r.scope ORDER BY r.at)
)
SELECT product_id, variant_id, sub_variant_id, kind, scope, scope_name, price,
       CASE WHEN kind IN ('discount', 'supplier_discount') THEN NULL WHEN kind IN ('cost', 'supplier_cost', 'supplier_list') THEN price ELSE COALESCE(NULLIF(ex_tax, 0), round(price / g, 4)) END,
       currency, admin_id, actor, 'history', NULL, at
  FROM steps
 WHERE price IS DISTINCT FROM before AND at < now() - interval '1 second'
   AND NOT EXISTS (SELECT 1 FROM public.price_versions WHERE source = 'history');

-- Today's prices, where the above does not end with them.
SELECT public.record_price_versions(ARRAY(SELECT id FROM public.products));

COMMIT;
