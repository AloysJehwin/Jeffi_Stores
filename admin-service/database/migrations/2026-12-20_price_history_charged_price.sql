-- product_price_history held MRP less discount_pct for products with a discount, while the cart charges the stored
-- price, so "Low since" could show a price never charged. Replaces the function (a copy of functions.sql: the schema
-- diff applies none) and corrects the rows.
-- Safe to re-run: once the last row of each level holds the stored price, nothing is recorded or removed.

BEGIN;

CREATE OR REPLACE FUNCTION public.record_product_prices(p_product uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
-- Appends to product_price_history every selling price of the product that differs from the last one
-- recorded: each active variant and sub-variant, and the product itself (its lowest active price when it
-- has variants, as cards show it). The selling price is the stored one, which the cart charges; discount_pct
-- is only how it was worked out, and MRP less discount_pct can differ from it.
BEGIN
  INSERT INTO product_price_history (product_id, variant_id, sub_variant_id, price, price_ex_gst, mrp, recorded_at)
  WITH p AS (
    SELECT has_variants, base_price, price_ex_gst, mrp, 1 + COALESCE(gst_percentage, 0) / 100 AS g
    FROM products WHERE id = p_product
  ),
  raw AS (
    SELECT pv.id AS variant_id, NULL::uuid AS sub_variant_id, pv.price, pv.price_ex_gst, pv.mrp,
           NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active) AS leaf
    FROM product_variants pv
    WHERE pv.product_id = p_product AND pv.is_active AND pv.price IS NOT NULL
    UNION ALL
    SELECT sv.variant_id, sv.id, sv.price, sv.price_ex_gst, sv.mrp, true
    FROM product_sub_variants sv JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p_product AND pv.is_active AND sv.is_active AND sv.price IS NOT NULL
  ),
  priced AS (
    SELECT r.variant_id, r.sub_variant_id, r.leaf, r.mrp, r.price,
           COALESCE(NULLIF(r.price_ex_gst, 0), round(r.price / p.g, 2)) AS price_ex_gst
    FROM raw r, p
  ),
  own AS (
    SELECT p.base_price AS price, COALESCE(NULLIF(p.price_ex_gst, 0), round(p.base_price / p.g, 2)) AS price_ex_gst,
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

-- No price may be saved between the steps below.
LOCK TABLE public.product_price_history IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE price_history_before ON COMMIT DROP AS
SELECT id, product_id, variant_id, sub_variant_id, recorded_at FROM public.product_price_history;

-- Adds a row for each level whose last recorded price is not the stored one.
SELECT count(public.record_product_prices(id)) FROM public.products;

CREATE TEMP TABLE price_history_fixed ON COMMIT DROP AS
SELECT h.id, h.product_id, h.variant_id, h.sub_variant_id, max(b.recorded_at) AS since
FROM public.product_price_history h
JOIN price_history_before b ON b.product_id = h.product_id AND b.variant_id IS NOT DISTINCT FROM h.variant_id
                           AND b.sub_variant_id IS NOT DISTINCT FROM h.sub_variant_id
WHERE NOT EXISTS (SELECT 1 FROM price_history_before o WHERE o.id = h.id)
GROUP BY h.id, h.product_id, h.variant_id, h.sub_variant_id;

-- The new row takes the date of the wrong one. Older rows of that level go too: what was charged then is not known.
DELETE FROM public.product_price_history h
USING price_history_before b, price_history_fixed f
WHERE h.id = b.id AND f.product_id = b.product_id AND f.variant_id IS NOT DISTINCT FROM b.variant_id
  AND f.sub_variant_id IS NOT DISTINCT FROM b.sub_variant_id;

UPDATE public.product_price_history h SET recorded_at = f.since FROM price_history_fixed f WHERE h.id = f.id;

COMMIT;
