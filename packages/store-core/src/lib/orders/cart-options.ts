/** SQL, false for a cart line (`ci` joined to its `pv` and `psv`) whose option is switched off or not one of its product. */
export const OPTION_HOLDS_SQL = `COALESCE(
  (ci.variant_id IS NULL OR (pv.is_active AND pv.product_id = ci.product_id))
  AND (ci.sub_variant_id IS NULL OR (psv.is_active AND psv.product_id = ci.product_id AND psv.variant_id = COALESCE(ci.variant_id, psv.variant_id))),
  FALSE)`
