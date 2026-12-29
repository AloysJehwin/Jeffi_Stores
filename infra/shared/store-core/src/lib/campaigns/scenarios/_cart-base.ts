import { unitScopeSql } from '@jeffi/api-contracts/src/selling-units'
import { inPacks } from '@/lib/orders/cart-prices'
import type { SoldUnit } from '@/lib/catalog/bought-unit'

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

/** A cart line in a mail: `quantity` of `pack` (null: a piece), which holds `factor` pieces and costs `price` today. */
export interface CartMailLine {
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  buy_mode: string
  buy_unit: string | null
  quantity: number
  factor: number
  pack: string | null
  price: number
}

/** Its columns, beside the product's own. */
export const CART_LINE_COLS = `ci.variant_id::text AS variant_id, ci.sub_variant_id::text AS sub_variant_id, ci.buy_mode, ci.buy_unit,
             ci.quantity::float AS quantity, ${LINE_FACTOR_SQL}::float AS factor, ${LINE_PACK_SQL} AS pack,
             ${LINE_PRICE_SQL}::float AS price`

/** The lines as the cart shows them: pieces from before of goods sold by the pack are the packs that hold them. */
export async function linesInCart<T extends CartMailLine>(lines: T[]): Promise<T[]> {
  const shown = await inPacks(lines.map(l => ({ ...l, price_at_addition: l.price, cart_item_unit: null as SoldUnit | null })))
  return shown.map(l => {
    const unit = l.cart_item_unit
    if (!unit || unit.factor === 1) return l
    return { ...l, price: Number(l.price_at_addition), factor: unit.factor, pack: unit.display_label || unit.unit }
  })
}
