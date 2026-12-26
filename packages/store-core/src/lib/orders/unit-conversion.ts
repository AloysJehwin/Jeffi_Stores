// Selling-unit → piece conversion for order lines (stock is always tracked in pieces).
import { unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'

/** SQL: pieces per selling unit for an order_items row (NULL when it is not a count unit of the set in force). */
export function orderItemFactorSql(oi = 'oi'): string {
  return `COALESCE(${oi}.sold_unit_factor, (
    SELECT pu.factor FROM product_units pu
    WHERE ${unitScopeSql('pu', `${oi}.product_id`, `${oi}.variant_id`, `${oi}.sub_variant_id`)}
      AND pu.dimension = 'count'
      AND lower(pu.unit) = lower(COALESCE(NULLIF(${oi}.buy_unit, 'unit'), ${oi}.sold_unit))
    LIMIT 1))`
}

/** SQL: the pieces an order_items row took, for whatever is kept per piece: stock, weight, cost. */
export function orderItemPiecesSql(oi = 'oi'): string {
  return `COALESCE(${oi}.base_quantity, ${oi}.quantity * COALESCE(${orderItemFactorSql(oi)}, 1))`
}

/** SQL: the pieces a cash_sale_items row took: its unit in the set in force (none named, the set's default), as the sale did. */
export function saleItemPiecesSql(ci = 'ci'): string {
  return `${ci}.quantity * COALESCE((
    SELECT CASE WHEN pu.dimension = 'count' THEN pu.factor END FROM product_units pu
    WHERE ${unitScopeSql('pu', `${ci}.product_id`, `${ci}.variant_id`, `${ci}.sub_variant_id`)}
      AND (lower(pu.unit) = lower(${ci}.buy_unit) OR lower(COALESCE(${ci}.buy_unit, '')) IN ('', 'unit'))
    ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1), 1)`
}

/** SQL: the selling-unit name for an order_items row. */
export function orderItemUnitSql(oi = 'oi'): string {
  return `COALESCE(NULLIF(${oi}.buy_unit, 'unit'), ${oi}.sold_unit)`
}

export interface UnitConversion {
  /** e.g. "1 SET = 10 PCS" */
  perUnit: string
  /** e.g. "20 PCS" */
  total: string
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''))
const CAPITALS = { unit: (u: string) => u.toUpperCase(), number: fmt }

/** `write`: how a paper in another language writes its units and numbers. */
export function unitConversion(
  quantity: number | string | null | undefined,
  unit: string | null | undefined,
  factor: number | string | null | undefined,
  write: { unit(u: string): string; number(n: number): string } = CAPITALS
): UnitConversion | null {
  const f = Number(factor)
  const q = Number(quantity)
  if (!unit || !Number.isFinite(f) || f <= 1 || !Number.isFinite(q)) return null
  const u = unit.toUpperCase()
  if (u === 'PC' || u === 'PCS' || u === 'PIECE' || u === 'NOS') return null
  const pieces = (n: number) => `${write.number(n)} ${write.unit('pcs')}`
  return { perUnit: `1 ${write.unit(unit)} = ${pieces(f)}`, total: pieces(q * f) }
}
