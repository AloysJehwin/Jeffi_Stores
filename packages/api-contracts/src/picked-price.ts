const cents = (n: number) => Math.round((n + Number.EPSILON) * 100)

/**
 * What a picked product's line starts at on a quotation, an invoice or a counter sale, tax included, so that it costs what the
 * shop asks: its MRP with its own discount to come off, or with the one the two prices make (two decimals, as papers keep it).
 * Where neither gives the price, or no MRP stands above it, the price itself, which has the discount in it already.
 */
export function pickedLinePrice(mrp: number, price: number, discountPct?: number | string | null): { unit_price: number; discount_pct: number } {
  const own = Number(discountPct) || 0
  // No price at all: only the MRP to go by.
  if (!(price > 0)) return { unit_price: mrp, discount_pct: own }
  const worked = Math.round((1 - price / mrp) * 10000) / 100
  const pct = mrp > price ? [own, worked].find(d => cents(mrp * (1 - d / 100)) === cents(price)) : undefined
  return pct === undefined ? { unit_price: price, discount_pct: 0 } : { unit_price: mrp, discount_pct: pct }
}
