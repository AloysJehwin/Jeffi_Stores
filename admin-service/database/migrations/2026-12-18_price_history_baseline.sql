-- Price history on a database that predates it: the schema diff applies no functions or triggers, so this file
-- creates them (copies of functions.sql and triggers.sql), then starts product_price_history at today's prices.
-- Safe to re-run: functions are replaced, triggers recreated, and a product whose prices are recorded gets no new row.

BEGIN;

CREATE OR REPLACE FUNCTION public.record_product_prices(p_product uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
-- Appends to product_price_history every selling price of the product that differs from the last one
-- recorded: each active variant and sub-variant, and the product itself (its lowest active price when it
-- has variants, as cards show it). The selling price follows the storefront: MRP less the product's
-- discount_pct when one is set, else the stored price.
BEGIN
  INSERT INTO product_price_history (product_id, variant_id, sub_variant_id, price, price_ex_gst, mrp, recorded_at)
  WITH p AS (
    SELECT has_variants, base_price, price_ex_gst, mrp, mrp_ex_gst,
           COALESCE(discount_pct, 0) / 100 AS d, 1 + COALESCE(gst_percentage, 0) / 100 AS g
    FROM products WHERE id = p_product
  ),
  raw AS (
    SELECT pv.id AS variant_id, NULL::uuid AS sub_variant_id, pv.price, pv.price_ex_gst, pv.mrp, pv.mrp_ex_gst,
           NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active) AS leaf
    FROM product_variants pv
    WHERE pv.product_id = p_product AND pv.is_active AND pv.price IS NOT NULL
    UNION ALL
    SELECT sv.variant_id, sv.id, sv.price, sv.price_ex_gst, sv.mrp, sv.mrp_ex_gst, true
    FROM product_sub_variants sv JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p_product AND pv.is_active AND sv.is_active AND sv.price IS NOT NULL
  ),
  priced AS (
    SELECT r.variant_id, r.sub_variant_id, r.leaf, r.mrp,
           CASE WHEN p.d > 0 AND r.mrp > 0 THEN round(r.mrp * (1 - p.d), 2) ELSE r.price END AS price,
           CASE WHEN p.d > 0 AND r.mrp_ex_gst > 0 THEN round(r.mrp_ex_gst * (1 - p.d), 2)
                WHEN p.d > 0 AND r.mrp > 0 THEN round(r.mrp / p.g * (1 - p.d), 2)
                ELSE COALESCE(NULLIF(r.price_ex_gst, 0), round(r.price / p.g, 2)) END AS price_ex_gst
    FROM raw r, p
  ),
  own AS (
    SELECT CASE WHEN p.d > 0 AND p.mrp > 0 THEN round(p.mrp * (1 - p.d), 2) ELSE p.base_price END AS price,
           CASE WHEN p.d > 0 AND p.mrp_ex_gst > 0 THEN round(p.mrp_ex_gst * (1 - p.d), 2)
                WHEN p.d > 0 AND p.mrp > 0 THEN round(p.mrp / p.g * (1 - p.d), 2)
                ELSE COALESCE(NULLIF(p.price_ex_gst, 0), round(p.base_price / p.g, 2)) END AS price_ex_gst,
           p.mrp, p.has_variants
    FROM p
  ),
  from_leaf AS (
    SELECT min(price) AS price, min(price_ex_gst) AS price_ex_gst, min(mrp) FILTER (WHERE mrp > 0) AS mrp FROM priced WHERE leaf
  ),
  cur AS (
    SELECT variant_id, sub_variant_id, price, price_ex_gst, mrp FROM priced
    UNION ALL
    SELECT NULL::uuid, NULL::uuid,
           CASE WHEN o.has_variants AND f.price IS NOT NULL THEN f.price ELSE o.price END,
           CASE WHEN o.has_variants AND f.price IS NOT NULL THEN f.price_ex_gst ELSE o.price_ex_gst END,
           CASE WHEN o.has_variants AND f.price IS NOT NULL THEN f.mrp ELSE o.mrp END
    FROM own o, from_leaf f
  ),
  last AS (
    SELECT DISTINCT ON (variant_id, sub_variant_id) variant_id, sub_variant_id, price, price_ex_gst
    FROM product_price_history WHERE product_id = p_product
    ORDER BY variant_id, sub_variant_id, recorded_at DESC
  )
  SELECT p_product, c.variant_id, c.sub_variant_id, c.price, c.price_ex_gst, c.mrp, clock_timestamp()
  FROM cur c
  LEFT JOIN last l ON l.variant_id IS NOT DISTINCT FROM c.variant_id AND l.sub_variant_id IS NOT DISTINCT FROM c.sub_variant_id
  WHERE c.price IS NOT NULL AND (l.price IS NULL OR l.price <> c.price OR l.price_ex_gst IS DISTINCT FROM c.price_ex_gst);
END
$$;

CREATE OR REPLACE FUNCTION public.track_product_prices() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
-- Statement-level, so a save that rewrites hundreds of sub-variants records each product once.
-- Updates count only when a price input changed; stock and other edits are skipped.
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'products' THEN
    PERFORM public.record_product_prices(n.id) FROM new_rows n JOIN old_rows o ON o.id = n.id
    WHERE (n.base_price, n.price_ex_gst, n.mrp, n.mrp_ex_gst, n.discount_pct, n.gst_percentage, n.has_variants)
          IS DISTINCT FROM (o.base_price, o.price_ex_gst, o.mrp, o.mrp_ex_gst, o.discount_pct, o.gst_percentage, o.has_variants);
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.record_product_prices(s.product_id) FROM (
      SELECT DISTINCT n.product_id FROM new_rows n JOIN old_rows o ON o.id = n.id
      WHERE (n.price, n.price_ex_gst, n.mrp, n.mrp_ex_gst, n.is_active, n.product_id)
            IS DISTINCT FROM (o.price, o.price_ex_gst, o.mrp, o.mrp_ex_gst, o.is_active, o.product_id)
    ) s;
  ELSIF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'products' THEN
    PERFORM public.record_product_prices(n.id) FROM new_rows n;
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.record_product_prices(s.product_id) FROM (SELECT DISTINCT product_id FROM new_rows) s;
  ELSE
    PERFORM public.record_product_prices(s.product_id) FROM (SELECT DISTINCT product_id FROM old_rows) s;
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION public.product_prior_price(p_product uuid, p_variant uuid DEFAULT NULL, p_sub uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE sql STABLE
    AS $$
-- "Prior price" of rule 4(13): the lowest price in the 30 days before the current reduction took effect,
-- or before now when the last change was not a reduction. {price, priceExGst, since}; since is set when
-- the history starts inside that window (the lowest price since then), null when the 30 days are covered.
  WITH h AS (
    SELECT price, price_ex_gst, recorded_at FROM public.product_price_history
    WHERE product_id = p_product AND variant_id IS NOT DISTINCT FROM p_variant AND sub_variant_id IS NOT DISTINCT FROM p_sub
  ),
  cur AS (SELECT price, recorded_at FROM h ORDER BY recorded_at DESC LIMIT 1),
  prev AS (SELECT h.price FROM h, cur WHERE h.recorded_at < cur.recorded_at ORDER BY h.recorded_at DESC LIMIT 1),
  a AS (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM cur, prev WHERE cur.price < prev.price) THEN (SELECT recorded_at FROM cur) ELSE now() END AS at
  ),
  win AS (
    SELECT h.price, h.price_ex_gst FROM h, a WHERE h.recorded_at < a.at AND h.recorded_at > a.at - interval '30 days'
    UNION ALL
    (SELECT h.price, h.price_ex_gst FROM h, a WHERE h.recorded_at <= a.at - interval '30 days' ORDER BY h.recorded_at DESC LIMIT 1)
  )
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE jsonb_build_object(
    'price', min(win.price)::float8,
    'priceExGst', min(win.price_ex_gst)::float8,
    'since', (SELECT CASE WHEN min(h.recorded_at) > (SELECT at FROM a) - interval '30 days' THEN min(h.recorded_at) END FROM h)
  ) END
  FROM win
$$;

DROP TRIGGER IF EXISTS trg_price_history_products_ins ON public.products;
CREATE TRIGGER trg_price_history_products_ins AFTER INSERT ON public.products REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_products_upd ON public.products;
CREATE TRIGGER trg_price_history_products_upd AFTER UPDATE ON public.products REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_variants_ins ON public.product_variants;
CREATE TRIGGER trg_price_history_variants_ins AFTER INSERT ON public.product_variants REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_variants_upd ON public.product_variants;
CREATE TRIGGER trg_price_history_variants_upd AFTER UPDATE ON public.product_variants REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_variants_del ON public.product_variants;
CREATE TRIGGER trg_price_history_variants_del AFTER DELETE ON public.product_variants REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_sub_variants_ins ON public.product_sub_variants;
CREATE TRIGGER trg_price_history_sub_variants_ins AFTER INSERT ON public.product_sub_variants REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_sub_variants_upd ON public.product_sub_variants;
CREATE TRIGGER trg_price_history_sub_variants_upd AFTER UPDATE ON public.product_sub_variants REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();
DROP TRIGGER IF EXISTS trg_price_history_sub_variants_del ON public.product_sub_variants;
CREATE TRIGGER trg_price_history_sub_variants_del AFTER DELETE ON public.product_sub_variants REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.track_product_prices();

SELECT public.record_product_prices(id) FROM public.products;

COMMIT;
