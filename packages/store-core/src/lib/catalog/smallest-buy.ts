import { unitsInForce, type UnitScopeRow } from '@jeffi/api-contracts/src/selling-units'
import { buyableQuantity, toBaseQuantity, toSellingUnit } from './selling-unit'
import { priorKey, type PriorPrice } from './prior-price-shared'
import { pickUnitPrice } from './pricing'

// The smallest amount of a product that can be bought. Search engines and the Google and Meta feeds are told its price:
// a box of ten that isn't opened costs ten pieces, not one.

export interface BuyUnitRow extends UnitScopeRow {
  dimension?: string | null
  min_qty?: string | number | null
  qty_step?: string | number | null
}

/** `pieces` (metres, kg) is what the price counts, `weighs` how many times the item's own weight, as checkout counts it. */
export interface SmallestAmount {
  pieces: number
  weighs: number
}

/** The least that can be bought in any of the units in force; one piece of a product without units. */
export function smallestAmount(units: BuyUnitRow[], variantId?: string | null, subVariantId?: string | null): SmallestAmount {
  let least: SmallestAmount | null = null
  for (const row of unitsInForce(units, variantId, subVariantId)) {
    const unit = toSellingUnit(row)
    if (!unit) continue
    const quantity = buyableQuantity(1, unit)
    const pieces = quantity * unit.factor
    if (!least || pieces < least.pieces) least = { pieces, weighs: toBaseQuantity(quantity, unit) }
  }
  return least ?? { pieces: 1, weighs: 1 }
}

const times = (v: unknown, n: number) => (v == null || v === '' ? v : Math.round(Number(v) * n * 1e4) / 1e4)
const firstSet = (...values: unknown[]) => values.find(v => Number(v) > 0) ?? null

/**
 * A product row whose prices and cost are those of the smallest amount; `weighs` is on what comes in more than one piece. An
 * option with sub-options has the cheapest one's price, for it can't be bought without. Anything sold by the piece stays as it is.
 */
export function asSmallestBuy<T>(product: T): T {
  const p = product as any
  const units: BuyUnitRow[] = p.product_units ?? []
  const recorded: Record<string, PriorPrice> | undefined = p.prior_prices
  const prior = { ...recorded }
  const setPrior = (key: string, from: string, n: number) => {
    const known = recorded?.[from]
    if (known) prior[key] = { ...known, price: times(known.price, n) as number, priceExGst: times(known.priceExGst, n) as number | null }
    else delete prior[key]
  }

  if (p.has_variants && p.product_variants?.length) {
    let changed = false
    const product_variants = p.product_variants.map((v: any) => {
      const subs: any[] = (v.sub_variants ?? []).filter((s: any) => s.price != null)
      const buys = (subs.length ? subs : [null]).map(sub => ({ sub, ...smallestAmount(units, v.id, sub?.id) }))
      const cost = (b: { sub: any; pieces: number }) => Number((b.sub ?? v).price) * b.pieces
      const { sub, pieces, weighs } = buys.reduce((a, b) => (cost(b) < cost(a) ? b : a))
      if (!sub && pieces === 1) return v
      changed = true
      setPrior(priorKey(v.id), priorKey(v.id, sub?.id), pieces)
      return {
        ...v,
        price: times((sub ?? v).price, pieces),
        price_ex_gst: times((sub ?? v).price_ex_gst, pieces),
        mrp: times(firstSet(sub?.mrp, v.mrp, p.mrp), pieces),
        cost_price: times(firstSet(v.cost_price, p.cost_price), pieces),
        weight_grams: sub?.weight_grams ?? v.weight_grams,
        weighs,
      }
    })
    return changed ? { ...p, product_variants, ...(recorded && { prior_prices: prior }) } : product
  }

  const { pieces, weighs } = smallestAmount(units)
  if (pieces === 1) return product
  setPrior(priorKey(), priorKey(), pieces)
  return {
    ...p,
    base_price: times(p.base_price, pieces),
    price_ex_gst: times(p.price_ex_gst, pieces),
    mrp: times(p.mrp, pieces),
    cost_price: times(p.cost_price, pieces),
    weighs,
    ...(recorded && { prior_prices: prior }),
  }
}

/** What the smallest amount costs as the shop shows prices: of a product with options, the cheapest one's. */
export function smallestBuyPrice(product: any, gstEnabled: boolean): number {
  const p = asSmallestBuy(product)
  const options: number[] = p.has_variants
    ? (p.product_variants ?? []).map((v: any) => pickUnitPrice({ inclusive: v.price, exGst: v.price_ex_gst }, gstEnabled)).filter((n: number) => n > 0)
    : []
  return options.length ? Math.min(...options) : pickUnitPrice({ inclusive: p.base_price, exGst: p.price_ex_gst }, gstEnabled)
}
