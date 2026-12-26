/** What buy-now answers for a product whose option isn't chosen; the shop says it in the words of its cards. */
export const OPTION_MISSING = 'Choose options'

/**
 * SQL, true while product `p` can't be sold yet: it has options, or the one named by `variant` has sizes, and none is chosen.
 * The product page insists on the same; `variant` and `sub` are uuids, null for none.
 */
export const optionMissingSql = (variant: string, sub: string) => `(${sub} IS NULL AND CASE WHEN ${variant} IS NULL
  THEN p.has_variants IS TRUE AND EXISTS (SELECT 1 FROM product_variants o WHERE o.product_id = p.id AND o.is_active)
  ELSE EXISTS (SELECT 1 FROM product_sub_variants s WHERE s.variant_id = ${variant} AND s.is_active) END)`

/** SQL, false for a cart line (`ci` joined to its `p`, `pv` and `psv`) whose option is switched off, not one of its product, or missing. */
export const OPTION_HOLDS_SQL = `COALESCE(
  (ci.variant_id IS NULL OR (pv.is_active AND pv.product_id = ci.product_id))
  AND (ci.sub_variant_id IS NULL OR (psv.is_active AND psv.product_id = ci.product_id AND psv.variant_id = COALESCE(ci.variant_id, psv.variant_id)))
  AND NOT ${optionMissingSql('ci.variant_id', 'ci.sub_variant_id')},
  FALSE)`
