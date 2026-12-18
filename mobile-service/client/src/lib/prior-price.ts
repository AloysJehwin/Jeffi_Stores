// Prior price (Consumer Protection (E-Commerce) Rules, rule 4(13)): the lowest price of the last 30 days, shown
// wherever a reduction is. The web's lib/catalog/prior-price-shared.ts, for the app.

export interface PriorPrice {
  price: number
  priceExGst: number | null
  // The history starts inside the 30 days: the lowest price since this ISO time.
  since: string | null
}

/** On the basis of the price it sits next to. */
export interface ShownPrior {
  price: number
  since: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

export const priorKey = (variantId?: string | null, subVariantId?: string | null) => `${variantId ?? ''}:${subVariantId ?? ''}`

export function parsePriorPrice(raw: unknown): PriorPrice | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const price = Number(r.price)
  if (r.price == null || !Number.isFinite(price)) return null
  const ex = r.priceExGst == null ? null : Number(r.priceExGst)
  return { price, priceExGst: ex != null && Number.isFinite(ex) ? ex : null, since: typeof r.since === 'string' ? r.since : null }
}

/** No history: the current price, lowest since now. Ex-GST when GST is off; `scale` is the sell-unit factor. */
export function shownPrior(prior: PriorPrice | null, gstEnabled: boolean, current: number, scale = 1): ShownPrior {
  if (!prior) return { price: round2(current), since: new Date().toISOString() }
  const base = !gstEnabled && prior.priceExGst != null ? prior.priceExGst : prior.price
  return { price: round2(base * scale), since: prior.since }
}

/** A raw /api/products row's prior price; undefined when the row carries none. */
export function rowPrior(row: Record<string, unknown>, gstEnabled: boolean, current: number): ShownPrior | undefined {
  return 'prior_price' in row ? shownPrior(parsePriorPrice(row.prior_price), gstEnabled, current) : undefined
}

export function announcesReduction(price: number, was: number | null | undefined, discountPct?: number | null): boolean {
  return (was != null && was > price) || Number(discountPct ?? 0) > 0
}
