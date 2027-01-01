// A product, an option or a sub-option the store makes itself (made_by_us): it has no supplier and costs nothing to buy,
// so the whole selling price is profit. Its supplier prices and cost price stay stored, unused, for the day it is bought again.

interface At {
  /** The products row and the product_variants row of the query; null where there is no option. */
  p?: string
  v?: string | null
  /** The sub-option's id, as an expression. */
  sub?: string
}

/** True when the item is made by the store: marked itself, or the option or product above it. */
export const madeByUsSql = ({ p = 'p', v = 'pv', sub }: At = {}) =>
  `(${[
    `COALESCE(${p}.made_by_us, false)`,
    ...(v ? [`COALESCE(${v}.made_by_us, false)`] : []),
    ...(sub ? [`EXISTS (SELECT 1 FROM product_sub_variants mbu WHERE mbu.id = ${sub} AND mbu.made_by_us)`] : []),
  ].join(' OR ')})`

/** `cost` of a bought item, 0 of one the store makes itself. */
export const ownCostSql = (cost: string, at?: At) => `(CASE WHEN ${madeByUsSql(at)} THEN 0 ELSE ${cost} END)`

/** `cost` of a bought item, NULL of one the store makes itself: for the worth of stock, which then goes by its selling price. */
export const boughtAt = (cost: string, at?: At) => `(CASE WHEN ${madeByUsSql(at)} THEN NULL ELSE ${cost} END)`
