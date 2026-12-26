-- A selling unit's name has up to 20 characters (product_units.unit), a cart or order line kept 10 of them, so a product
-- sold by the "Master carton" couldn't be bought. Widening a varchar is metadata-only and safe to re-run.
ALTER TABLE public.cart_items ALTER COLUMN buy_mode TYPE character varying(20), ALTER COLUMN buy_unit TYPE character varying(20);
ALTER TABLE public.order_items ALTER COLUMN buy_mode TYPE character varying(20), ALTER COLUMN buy_unit TYPE character varying(20);

-- A line says "unit" for one piece, so a pack of that name was sold as a piece. Such packs become "pack" ("pack-2", … where
-- their set has one), also in open product drafts and in the cart lines the product page named them on: those showed the
-- pack and held a piece's price. A second run finds none.
DO $$
DECLARE
  r record;
  new_name text;
BEGIN
  FOR r IN
    SELECT id, product_id, variant_id, sub_variant_id, unit, factor FROM public.product_units
     WHERE lower(btrim(unit)) = 'unit' AND factor <> 1 ORDER BY is_base DESC, id
  LOOP
    SELECT n INTO new_name
      FROM (SELECT i, CASE i WHEN 1 THEN 'pack' ELSE 'pack-' || i END AS n FROM generate_series(1, 100) i) names
     WHERE NOT EXISTS (
             SELECT 1 FROM public.product_units o
              WHERE o.product_id = r.product_id AND lower(btrim(o.unit)) = n
                AND o.variant_id IS NOT DISTINCT FROM r.variant_id AND o.sub_variant_id IS NOT DISTINCT FROM r.sub_variant_id)
     ORDER BY i LIMIT 1;

    UPDATE public.product_units SET unit = new_name, updated_at = now() WHERE id = r.id;

    UPDATE public.product_drafts d
       SET units = (SELECT jsonb_agg(CASE WHEN u ->> 'id' = r.id::text AND u ->> 'unit' = r.unit
                                          THEN jsonb_set(u, '{unit}', to_jsonb(new_name)) ELSE u END ORDER BY i)
                      FROM jsonb_array_elements(d.units) WITH ORDINALITY AS t(u, i))
     WHERE d.product_id = r.product_id AND jsonb_typeof(d.units) = 'array'
       AND d.units @> jsonb_build_array(jsonb_build_object('id', r.id::text, 'unit', r.unit));

    -- The lines whose set in force is the pack's: the option's own, else the variant's, else the product's.
    UPDATE public.cart_items ci
       SET buy_mode = new_name, buy_unit = new_name,
           price_at_addition = CASE WHEN ci.buy_mode = 'unit' THEN round(ci.price_at_addition * r.factor, 2) ELSE ci.price_at_addition END
     WHERE ci.product_id = r.product_id AND ci.buy_mode = r.unit AND ci.buy_unit = r.unit
       AND CASE
             WHEN r.sub_variant_id IS NOT NULL THEN ci.sub_variant_id = r.sub_variant_id
             WHEN EXISTS (SELECT 1 FROM public.product_units o WHERE o.sub_variant_id = ci.sub_variant_id) THEN FALSE
             WHEN r.variant_id IS NOT NULL THEN ci.variant_id = r.variant_id
             ELSE NOT EXISTS (SELECT 1 FROM public.product_units o WHERE o.variant_id = ci.variant_id AND o.sub_variant_id IS NULL)
           END
       AND NOT EXISTS (
             SELECT 1 FROM public.cart_items o
              WHERE o.user_id = ci.user_id AND o.product_id = ci.product_id AND o.buy_mode = new_name
                AND o.variant_id IS NOT DISTINCT FROM ci.variant_id AND o.sub_variant_id IS NOT DISTINCT FROM ci.sub_variant_id);
  END LOOP;
END $$;
