// Prior price (Consumer Protection (E-Commerce) Rules, rule 4(13)): wherever a price reduction is shown, the
// lowest price of the item in the 30 days before the reduction is shown with it. Client-safe half.

export interface PriorPrice {
  price: number
  priceExGst: number | null
  // Set when the history starts inside the 30-day window: the lowest price since this ISO time.
  since: string | null
}

/** A prior price on the basis of the price it sits next to. */
export interface ShownPrior {
  price: number
  since: string | null
}

export function parsePriorPrice(raw: unknown): PriorPrice | null {
  const o = typeof raw === 'string' ? safeJson(raw) : raw
  if (!o || typeof o !== 'object') return null
  const r = o as Record<string, unknown>
  const price = Number(r.price)
  if (r.price == null || !Number.isFinite(price)) return null
  const ex = r.priceExGst == null ? null : Number(r.priceExGst)
  return { price, priceExGst: ex != null && Number.isFinite(ex) ? ex : null, since: typeof r.since === 'string' ? r.since : null }
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** The amount to show, on the same basis as the shown price: ex-GST when GST is off, times the buy-unit factor. */
export function priorAmount(prior: PriorPrice, gstEnabled: boolean, scale = 1): number {
  const base = !gstEnabled && prior.priceExGst != null ? prior.priceExGst : prior.price
  return round2(base * scale)
}

/**
 * The prior price to show next to `current`. With no history recorded the item has only its current price, the
 * lowest known since now.
 */
export function shownPrior(prior: PriorPrice | null, gstEnabled: boolean, current: number, scale = 1): ShownPrior {
  if (!prior) return { price: round2(current), since: new Date().toISOString() }
  return { price: priorAmount(prior, gstEnabled, scale), since: prior.since }
}

/** Key of one level of a product (the product itself, a variant, a sub-variant) in a prior-price map. */
export const priorKey = (variantId?: string | null, subVariantId?: string | null) => `${variantId ?? ''}:${subVariantId ?? ''}`

/** A feed row's prior price (GST-inclusive) at one level, from the `prior_prices` map attachPriorPrices() put on it; undefined when none is recorded. */
export function feedPrior(row: unknown, variantId?: string | null): number | undefined {
  if (!row || typeof row !== 'object' || !('prior_prices' in row)) return undefined
  const map = (row as { prior_prices?: Record<string, PriorPrice> | null }).prior_prices
  return map?.[priorKey(variantId)]?.price
}

/** A card row's prior price when its query selected prior_price, on the shown price's basis; else undefined. */
export function rowPrior(row: unknown, gstEnabled: boolean, current: number): ShownPrior | undefined {
  if (!row || typeof row !== 'object' || !('prior_price' in row)) return undefined
  return shownPrior(parsePriorPrice((row as { prior_price: unknown }).prior_price), gstEnabled, current)
}

/** Whether a price display announces a reduction: a struck-through higher price, a % off or a sale badge. */
export function announcesReduction(price: number, was: number | null | undefined, discountPct?: number | null): boolean {
  return (was != null && was > price) || Number(discountPct ?? 0) > 0
}
