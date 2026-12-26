-- A product made as a draft was recorded at 0, and published at 500 the shop called 0 its lowest price of the last 30
-- days. 0 is no price: neither function counts it. Copies of functions.sql: the schema diff applies none.
-- Safe to re-run: once the last row above 0 of each level holds the stored price, nothing is recorded.

BEGIN;

CREATE OR REPLACE FUNCTION public.record_product_prices(p_product uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
-- Appends to product_price_history every selling price of the product that differs from the last one
-- recorded: each active variant and sub-variant, and the product itself (its lowest active price when it
-- has variants, as cards show it). The selling price is the stored one, which the cart charges; discount_pct
-- is only how it was worked out, and MRP less discount_pct can differ from it. 0 is no price: a draft has it
-- until somebody types one.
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
    SELECT min(price) AS price, min(price_ex_gst) AS price_ex_gst, min(mrp) FILTER (WHERE mrp > 0) AS mrp FROM priced WHERE leaf AND price > 0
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
    FROM product_price_history WHERE product_id = p_product AND price > 0
    ORDER BY variant_id, sub_variant_id, recorded_at DESC
  )
  SELECT p_product, c.variant_id, c.sub_variant_id, c.price, c.price_ex_gst, c.mrp, clock_timestamp()
  FROM cur c
  LEFT JOIN last l ON l.variant_id IS NOT DISTINCT FROM c.variant_id AND l.sub_variant_id IS NOT DISTINCT FROM c.sub_variant_id
  WHERE c.price > 0 AND (l.price IS NULL OR l.price <> c.price OR l.price_ex_gst IS DISTINCT FROM c.price_ex_gst);
END
$$;

CREATE OR REPLACE FUNCTION public.product_prior_price(p_product uuid, p_variant uuid DEFAULT NULL, p_sub uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE sql STABLE
    AS $$
-- "Prior price" of rule 4(13): the lowest price in the 30 days before the current reduction took effect,
-- or before now when the last change was not a reduction. {price, priceExGst, since}; since is set when
-- the history starts inside that window (the lowest price since then), null when the 30 days are covered.
-- Rows of 0 are drafts from before 26 December 2026, not prices.
  WITH h AS (
    SELECT price, price_ex_gst, recorded_at FROM public.product_price_history
    WHERE product_id = p_product AND variant_id IS NOT DISTINCT FROM p_variant AND sub_variant_id IS NOT DISTINCT FROM p_sub
      AND price > 0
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

-- Products whose lowest option stood at 0: the price their card says is recorded, as nothing above 0 was.
SELECT count(public.record_product_prices(id)) FROM public.products;

COMMIT;
