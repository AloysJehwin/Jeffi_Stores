import { unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

// price_at_addition holds the price of the unit bought, a whole box for a line of boxes, so what the line costs
// today has to be worked out for the same unit. Aliases: ci (cart_items), p (its product).
const BOUGHT_UNIT = `FROM product_units pu
  WHERE ${unitScopeSql('pu', 'ci.product_id', 'ci.variant_id', 'ci.sub_variant_id')} AND pu.unit = ci.buy_mode AND ci.buy_mode <> 'unit'`

/** How many pieces one of the unit bought holds. */
export const LINE_FACTOR_SQL = `COALESCE((SELECT pu.factor ${BOUGHT_UNIT} LIMIT 1), 1)`

/** The name of that unit where it isn't a single piece, else null. */
export const LINE_PACK_SQL = `(SELECT COALESCE(NULLIF(pu.display_label, ''), pu.unit) ${BOUGHT_UNIT} AND pu.factor <> 1 LIMIT 1)`

/** What one of the unit bought costs today. */
export const LINE_PRICE_SQL = `(COALESCE(
    (SELECT sv.price FROM product_sub_variants sv WHERE sv.id = ci.sub_variant_id),
    (SELECT pv.price FROM product_variants pv WHERE pv.id = ci.variant_id),
    p.base_price) * ${LINE_FACTOR_SQL})`
