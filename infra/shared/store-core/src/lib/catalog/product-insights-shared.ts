// The figures of one product's analysis page, worked out from its order lines and its price versions. Pure, safe for the browser.
import { addDays, spanDays, type Period } from '@/lib/overview/period'
import { priceChange, type PriceVersion } from './price-versions-shared'

const DAY_MS = 86_400_000
/** Days looked at on each side of a price change. */
export const EFFECT_DAYS = 14
/** Days a new price needs before its sales say anything. */
export const EARLY_DAYS = 3
/** How far back price changes are listed, and the lowest and highest price taken. */
export const PRICE_HISTORY_DAYS = 365

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const share = (a: number, b: number) => (b > 0 ? a / b : null)

/** One order line of the product. */
export interface SaleLine {
  order: string
  /** When the order was placed: ms, and the store's day. */
  at: number
  day: string
  /** 'product', or the variant's or sub-variant's id. */
  item: string
  pieces: number
  /** Its price on the order, and the same less its part of the order's coupon and business discount. */
  value: number
  paid: number
  /** A paid sale. False: refunded in full or sent again for nothing, which only costs. */
  counts: boolean
  /** Without tax and less what was refunded; what the goods cost less those back in stock. Null: no cost known, or not for this reader. */
  net: number | null
  cost: number | null
  /** What its pieces cost, before any came back. */
  goods: number | null
}

export interface SaleSums {
  revenue: number
  orders: number
  units: number
  /** What a piece brought after coupons and business discounts. */
  avgPrice: number | null
  discount: number
}

export function sumSales(lines: SaleLine[]): SaleSums {
  const sold = lines.filter(l => l.counts)
  const units = sold.reduce((s, l) => s + l.pieces, 0)
  const revenue = sold.reduce((s, l) => s + l.value, 0)
  const paid = sold.reduce((s, l) => s + l.paid, 0)
  return { revenue: round2(revenue), orders: new Set(sold.map(l => l.order)).size, units: Math.round(units * 1000) / 1000, avgPrice: share(paid, units), discount: round2(revenue - paid) }
}

export interface ProfitSums {
  /** Null: no line has a cost. */
  profit: number | null
  margin: number | null
  costPerPiece: number | null
  discount: number
  /** Of everything sold at full line price. */
  discountShare: number | null
  lines: number
  costedLines: number
}

export function sumProfit(lines: SaleLine[]): ProfitSums {
  const { discount, revenue } = sumSales(lines)
  const costed = lines.filter(l => l.net != null && l.cost != null)
  const net = costed.reduce((s, l) => s + l.net!, 0)
  const cost = costed.reduce((s, l) => s + l.cost!, 0)
  const sold = costed.filter(l => l.counts && l.goods != null)
  return {
    profit: costed.length ? round2(net - cost) : null,
    // Goods the store makes itself cost nothing: all of it is margin.
    margin: net > 0 && (cost > 0 || costed.every(l => l.goods === 0)) ? (net - cost) / net : null,
    costPerPiece: share(sold.reduce((s, l) => s + l.goods!, 0), sold.reduce((s, l) => s + l.pieces, 0)),
    discount,
    discountShare: share(discount, revenue),
    lines: lines.filter(l => l.counts).length,
    costedLines: sold.length,
  }
}

export const inPeriod = (p: Period) => (x: { day: string }) => x.day >= p.from && x.day <= p.to

// ── Price over time ──

/** A price from `day` on; null: none. */
export interface PriceStep {
  day: string
  value: number | null
}

/** The version in force at `at` (ms). */
export function versionAt<V extends { at: string }>(versions: V[], at: number): V | null {
  let found: V | null = null
  for (const v of versions) {
    if (Date.parse(v.at) > at) break
    found = v
  }
  return found
}

/** The price on each day it changed in the period, starting with the one that held when the period began. */
export function stepsIn(p: Period, steps: PriceStep[]): PriceStep[] {
  const before = steps.filter(s => s.day <= p.from).at(-1)
  const out: PriceStep[] = before ? [{ day: p.from, value: before.value }] : []
  for (const s of steps) {
    if (s.day <= p.from || s.day > p.to) continue
    // Changed twice in a day: the day ends with the last one.
    if (out.at(-1)?.day === s.day) out.pop()
    if (out.at(-1)?.value !== s.value) out.push(s)
  }
  return out
}

export interface PriceMark {
  day: string
  from: number | null
  to: number | null
  change: number | null
}

export interface PriceFigures {
  now: number | null
  /** When the price before this period's first day is known: that price. */
  before: number | null
  last: { at: string; from: number | null; to: number | null; change: number | null } | null
  /** Since when the price is known. */
  since: string | null
  changes: number
  changesBefore: number
  low: number | null
  high: number | null
  /** What a piece brought, and the price the shop showed when it was bought, over the pieces whose price then is known. */
  got: number | null
  shown: number | null
  gotBefore: number | null
}

/** `versions` are one item's selling prices, `lines` its sales. */
export function priceFigures(versions: PriceVersion[], lines: SaleLine[], { cur, prev, dayOf }: { cur: Period; prev: Period; dayOf: (at: string) => string }): PriceFigures {
  const days = versions.map(v => dayOf(v.at))
  const last = versions.length > 1 ? versions.length - 1 : 0
  const yearAgo = addDays(cur.to, 1 - PRICE_HISTORY_DAYS)
  const held = versions.filter((v, i) => v.value != null && (days[i + 1] === undefined || days[i + 1] >= yearAgo)).map(v => v.value!)
  const changesIn = (p: Period) => versions.filter((v, i) => i > 0 && days[i] >= p.from && days[i] <= p.to).length
  const shownAt = (l: SaleLine) => versionAt(versions, l.at)?.value ?? null
  const sold = lines.filter(l => l.counts && l.pieces > 0)
  const known = sold.filter(inPeriod(cur)).filter(l => shownAt(l) != null)
  const pieces = known.reduce((s, l) => s + l.pieces, 0)
  return {
    now: versions.at(-1)?.value ?? null,
    before: versions.filter((_, i) => days[i] < cur.from).at(-1)?.value ?? null,
    last: last ? { at: versions[last].at, from: versions[last - 1].value, to: versions[last].value, change: versions[last].change } : null,
    since: versions[0]?.at ?? null,
    changes: changesIn(cur),
    changesBefore: changesIn(prev),
    low: held.length ? Math.min(...held) : null,
    high: held.length ? Math.max(...held) : null,
    got: share(known.reduce((s, l) => s + l.paid, 0), pieces),
    shown: share(known.reduce((s, l) => s + shownAt(l)! * l.pieces, 0), pieces),
    gotBefore: sumSales(sold.filter(inPeriod(prev))).avgPrice,
  }
}

// ── What each price change did ──

export interface EffectSide {
  /** Days it covers, at most EFFECT_DAYS. */
  days: number
  /** All per day. Profit is null when a sale in it has no cost, or for a reader who may not see it. */
  units: number
  revenue: number
  profit: number | null
}

export interface PriceEffect {
  id: string
  at: string
  by: string | null
  from: number | null
  to: number | null
  change: number | null
  /** Null: no day before it that is known. */
  before: EffectSide | null
  /** Null: too early to tell, or the price changed again before that (`again`, in days). */
  after: EffectSide | null
  again: number | null
}

/** Newest first. Each side is cut at the neighbouring change; `born` is the day the item came to the shop. */
export function priceEffects(versions: PriceVersion[], lines: SaleLine[], { now, born, money }: { now: number; born: number; money: boolean }): PriceEffect[] {
  const at = versions.map(v => Date.parse(v.at))
  const since = now - PRICE_HISTORY_DAYS * DAY_MS
  const side = (from: number, to: number): EffectSide => {
    const days = (to - from) / DAY_MS
    const within = lines.filter(l => l.at >= from && l.at < to)
    const sales = sumSales(within)
    // Nothing sold earns nothing; a sale without a cost leaves the profit unknown.
    const profit = !money || within.some(l => l.counts && l.net == null) ? null : (sumProfit(within).profit ?? 0)
    return { days: Math.round(days * 10) / 10, units: sales.units / days, revenue: sales.revenue / days, profit: profit == null ? null : profit / days }
  }
  return versions
    .flatMap((v, i): PriceEffect[] => {
      if (!i || at[i] < since) return []
      const from = Math.max(at[i] - EFFECT_DAYS * DAY_MS, at[i - 1], born)
      const next = at[i + 1] ?? Infinity
      const to = Math.min(at[i] + EFFECT_DAYS * DAY_MS, next, now)
      const told = to - at[i] >= EARLY_DAYS * DAY_MS
      return [
        {
          id: `${v.n}`,
          at: v.at,
          by: v.by,
          from: versions[i - 1].value,
          to: v.value,
          change: priceChange('selling', versions[i - 1].value, v.value),
          before: at[i] - from >= DAY_MS ? side(from, at[i]) : null,
          after: told ? side(at[i], to) : null,
          again: !told && next <= now ? Math.round(((next - at[i]) / DAY_MS) * 10) / 10 : null,
        },
      ]
    })
    .reverse()
}

// ── Sales per day or week ──

export interface SalesBar {
  from: string
  to: string
  units: number
  revenue: number
}

/** Days up to a month and a half, else runs of seven days counted back from the last, so that the newest bar is a whole week. */
export function salesBars(p: Period, lines: SaleLine[]): { bucket: 'day' | 'week'; bars: SalesBar[] } {
  const n = spanDays(p)
  const size = n <= 45 ? 1 : 7
  const bars: SalesBar[] = []
  for (let to = p.to; to >= p.from; to = addDays(to, -size)) {
    const from = addDays(to, 1 - size)
    bars.unshift({ from: from < p.from ? p.from : from, to, units: 0, revenue: 0 })
  }
  const first = bars[0]
  const lead = spanDays({ from: first.from, to: first.to })
  for (const l of lines) {
    if (!l.counts || l.day < p.from || l.day > p.to) continue
    const day = spanDays({ from: p.from, to: l.day }) - 1
    const bar = bars[day < lead ? 0 : 1 + Math.floor((day - lead) / size)]
    bar.units += l.pieces
    bar.revenue += l.value
  }
  return { bucket: size === 1 ? 'day' : 'week', bars: bars.map(b => ({ ...b, units: Math.round(b.units * 1000) / 1000, revenue: round2(b.revenue) })) }
}

// ── The page's data ──

export interface ItemOption {
  key: string
  name: string
}

export interface VariantRow {
  key: string
  variantName: string | null
  orders: number
  /** Pieces. */
  quantity: number
  revenue: number
  share: number | null
  profit: number | null
  priceNow: number | null
}

export interface StockFigures {
  onHand: number
  /** At the period's pace; null: nothing sold. */
  daysLeft: number | null
  /** Sold in the period, of that and what is left. */
  sellThrough: number | null
  /** At buying prices; null: none known. */
  value: number | null
  /** Pieces without a buying price, left out of the value. */
  uncosted: number
}

export const stockFigures = (s: Pick<StockFigures, 'onHand' | 'value' | 'uncosted'>, sold: number, days: number): StockFigures => ({
  ...s,
  daysLeft: sold > 0 ? Math.round(s.onHand / (sold / days)) : null,
  sellThrough: share(sold, sold + s.onHand),
})

export interface AfterSale {
  sold: number
  returned: number
  soldBefore: number
  returnedBefore: number
  rating: number | null
  reviews: number
  newReviews: number
  newReviewsBefore: number
  wishlists: number
  wishlisted: number
  wishlistedBefore: number
}

export interface PriceBlock {
  /** What the reader can choose from; one entry or none: nothing to choose. */
  items: ItemOption[]
  item: string
  figures: PriceFigures
  bucket: 'day' | 'week'
  bars: SalesBar[]
  line: PriceStep[]
  marks: PriceMark[]
  effects: PriceEffect[]
  /** Without tax, per piece; null for a reader who may not see margins. */
  margin: { selling: PriceStep[]; buying: PriceStep[] } | null
}
