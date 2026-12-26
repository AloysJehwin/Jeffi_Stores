import { currencyDigits } from '@jeffi/i18n'

export interface SavedLine {
  quantity?: unknown
  sold_unit_factor?: unknown
  unit_price?: unknown
  mrp?: unknown
  discount_pct?: unknown
  total_price?: unknown
}

const n = (v: unknown) => Number(v) || 0

/**
 * The price and discount a form shows for a saved invoice or order line, so that the line comes to what it was saved
 * at. A form's price is one piece's, before the discount. Who wrote the row decides what its columns hold: a typed
 * invoice has that price in both, a converted quotation in mrp with the discounted price beside it, and an order keeps
 * what one selling unit cost in unit_price and the product's MRP in mrp.
 */
export function savedLinePrice(line: SavedLine, currency: string): { price: number; discountPct: number } {
  const [mrp, charged, pct] = [n(line.mrp), n(line.unit_price), n(line.discount_pct)]
  const pieces = n(line.quantity) * Math.max(n(line.sold_unit_factor), 1)
  const total = n(line.total_price)
  // A line still being written has no total to keep.
  if (!(pieces > 0) || (!total && !mrp && !charged) || line.total_price == null) return { price: mrp || charged, discountPct: pct }

  const digits = currencyDigits(currency)
  const gives = (price: number, off: number) => Math.abs(pieces * price * (1 - off / 100) - total) <= 0.5 * 10 ** -digits + 1e-9
  if (mrp && gives(mrp, pct)) return { price: mrp, discountPct: pct }
  // Below the MRP, its discount was never written down: the one that gives the total, where two decimals can say it.
  const off = mrp && !pct ? Math.round((1 - total / (pieces * mrp)) * 1e4) / 100 : 0
  if (off > 0 && gives(mrp, off)) return { price: mrp, discountPct: off }
  if (gives(charged, pct)) return { price: charged, discountPct: pct }

  const kept = pct < 100 ? pct : 0
  const exact = total / (pieces * (1 - kept / 100))
  for (let d = digits; d <= 6; d++) {
    const price = Math.round(exact * 10 ** d) / 10 ** d
    if (gives(price, kept)) return { price, discountPct: kept }
  }
  return { price: exact, discountPct: kept }
}
