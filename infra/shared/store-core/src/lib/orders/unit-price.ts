// What one unit of an order line cost, as it was sold. A shop order keeps that as unit_price. An order made from a
// quotation, a typed invoice or a counter sale keeps the price of one piece beside a quantity in packs, or the price
// before the line's own discount. So where price times quantity isn't the line's total, the total decides.

type PricedLine = { unit_price?: unknown; quantity?: unknown; total_price?: unknown }

export function soldUnitPrice({ unit_price, quantity, total_price }: PricedLine): number {
  const price = Number(unit_price) || 0
  const qty = Number(quantity)
  const total = Number(total_price)
  if (total_price == null || !(qty > 0) || !(total >= 0)) return price
  return Math.abs(price * qty - total) > 0.01 ? total / qty : price
}

/** SQL: the same, to two decimals, for an order_items row. */
export const soldUnitPriceSql = (oi = 'oi'): string =>
  `CASE WHEN ${oi}.quantity > 0 AND ABS(${oi}.unit_price * ${oi}.quantity - ${oi}.total_price) > 0.01
        THEN ROUND(${oi}.total_price / ${oi}.quantity, 2) ELSE ${oi}.unit_price END`
