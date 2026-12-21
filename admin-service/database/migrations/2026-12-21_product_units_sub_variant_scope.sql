-- A sub-variant's own selling units replace its variant's as a set and may reuse the same unit names, so the
-- variant-level unique index now leaves sub-variant rows out (indexes.sql: uniq_product_units_variant_own_unit,
-- created by the schema diff). Drop the old one, then give sub-variant rows their variant's id.
DROP INDEX IF EXISTS public.uniq_product_units_variant_unit;

UPDATE public.product_units pu
   SET variant_id = sv.variant_id, updated_at = NOW()
  FROM public.product_sub_variants sv
 WHERE pu.sub_variant_id = sv.id AND pu.variant_id IS NULL;
