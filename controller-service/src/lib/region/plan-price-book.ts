// The store plans' prices in one country, as planPricesFor (./plan-prices.ts) makes them: what the pricing page and the plan
// choice show and the checkout charges. The shape was agreed between the owner portal and the console on 28 Dec 2026 (the
// console owns the inside: currencies, rates, rounding); change it together. Client-safe: types and pure helpers.
import { formatMoney } from '@jeffi/i18n'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { DEDICATED_PRESETS, presetSpec, withDedicatedDb } from '@/lib/compute/presets'
import { PRESET_RANK } from '@/lib/compute/validate'
import type { Catalog, ComputeSpec, PresetKey } from '@/lib/compute/spec'
import { monthlyTotal, quoteSpec, type PlanMargins } from '@controller/lib/compute/pricing'

export type PriceInterval = 'monthly' | 'yearly'

/** A price in the book's currency, rounded as charged: before tax, the tax in it, what is paid (net + tax = total). */
export interface Amount {
  net: number
  tax: number
  total: number
}

export interface SizePrice {
  size: PresetKey
  /** One month on this size: the database on the server, one server. */
  month: Amount
  /** A year paid at once: `yearlyMonths` months. */
  year: Amount
  /** The same size with its database on its own managed server. */
  dedicatedDb?: { month: Amount; year: Amount }
  /** While the book's offer lasts: a month's price and for how many months. */
  offer?: { month: Amount; months: number }
}

export interface PlanPrice {
  slug: string
  name: string
  tier: number
  /** The size the plan choice starts on. */
  defaultSize: PresetKey
  /** Every size the plan offers, smallest first: sizes[0] is its "from" price. */
  sizes: SizePrice[]
}

export const ADDON_LINE_IDS = ['messaging', 'ad_free', 'showcase_site', 'showcase_multilingual'] as const
export type AddonLineId = (typeof ADDON_LINE_IDS)[number]
/** A monthly line of the subscription besides the plan. */
export interface PriceLine {
  id: AddonLineId
  month: Amount
}

/** Prices per use, taken from the wallet: one message, one document, one AI job. */
export const UNIT_IDS = [
  'sms', 'whatsapp', 'email', 'invoice', 'quotation', 'receipt', 'packing_slip', 'label', 'purchase_order',
  'site_design_ai', 'site_design_theme', 'studio_change', 'showcase_redesign', 'showcase_picture',
] as const
export type UnitId = (typeof UNIT_IDS)[number]
export interface UnitPrice {
  id: UnitId
  amount: number
  /** The usual price, when `amount` is lower for now. */
  list?: number
  /** Uses a week that cost nothing before `amount` applies. */
  freePerWeek?: number
}

/** What the portal offers every new owner of the country by itself (an offered coupon without a list of addresses). */
export interface BookOffer {
  code: string
  percentOff: number | null
  /** Rupees off a month (localAmount for the book's currency). */
  amountOff: number | null
  months: number
  /** The plans it is for; null: all. */
  plans: string[] | null
  endsAt: string | null
  /** Owners who can still take it; null: no limit. */
  left: number | null
}

export interface PlanPriceBook {
  /** ISO 3166 alpha-2; 'IN' is India. */
  country: string
  /** ISO 4217. */
  currency: string
  /** How rupee figures became `currency`; null when the book is in rupees. */
  fx: { perInr: number; asOf: string } | null
  /** India: GST, a line of its own. Elsewhere today: none shown, the total is what is paid. */
  tax: { name: string | null; rate: number; shown: boolean }
  /** A year paid at once costs this many months. */
  yearlyMonths: number
  /** The store plans on sale, by tier. */
  plans: PlanPrice[]
  addons: PriceLine[]
  units: UnitPrice[]
  offer: BookOffer | null
  /** When it was made (ISO). */
  at: string
}

export const bookPlan = (book: PlanPriceBook, slug: string): PlanPrice | null => book.plans.find(p => p.slug === slug) ?? null

/** A plan's size for a month or a year (with its database on its own server when asked); null when the plan has no such price. */
export function bookAmount(book: PlanPriceBook, slug: string, size: PresetKey, interval: PriceInterval, opts: { dedicatedDb?: boolean } = {}): Amount | null {
  const s = bookPlan(book, slug)?.sizes.find(x => x.size === size)
  const at = opts.dedicatedDb ? s?.dedicatedDb : s
  return at ? (interval === 'yearly' ? at.year : at.month) : null
}

/** A plan's lowest price for the interval: its smallest size. */
export const fromAmount = (plan: PlanPrice, interval: PriceInterval): Amount | null =>
  plan.sizes[0] ? (interval === 'yearly' ? plan.sizes[0].year : plan.sizes[0].month) : null

export const unitAmount = (book: PlanPriceBook, id: UnitId): number | null => book.units.find(u => u.id === id)?.amount ?? null
export const addonAmount = (book: PlanPriceBook, id: AddonLineId): Amount | null => book.addons.find(a => a.id === id)?.month ?? null

/** A rupee figure in the book's currency (servers the book doesn't list, a coupon), rounded as its prices are. Rupees stay as they are. */
export function localAmount(book: Pick<PlanPriceBook, 'currency' | 'fx'>, inr: number): number {
  if (!book.fx || book.currency === PLATFORM_CURRENCY) return inr
  return Math.round(inr * book.fx.perInr * 100) / 100
}

/** An amount of the book in words: whole units where it has no cents. */
export function bookMoney(book: Pick<PlanPriceBook, 'currency'>, amount: number, locale?: string): string {
  return formatMoney(amount, { currency: book.currency, locale, fractionDigits: Number.isInteger(amount) ? 0 : 2 })
}

// ── How the book's figures are made; the plan choice (_compute/ComputeConfigurator) prices with the same ──

/** A price with its tax in it, split as the book shows it: India's GST, elsewhere all of it the price. */
export function splitTax(total: number, tax: PlanPriceBook['tax']): Amount {
  if (!tax.shown || !tax.rate) return { net: total, tax: 0, total }
  const net = Math.round((total / (1 + tax.rate)) * 100) / 100
  return { net, tax: Math.round((total - net) * 100) / 100, total }
}

type SizedPlan = { minPreset?: PresetKey | null; defaultPreset?: PresetKey | null; minPlacement?: string | null }
const rankOf = (k: PresetKey) => (k === 'shared' ? -1 : PRESET_RANK[k])

/** The sizes the plan choice offers on a plan, smallest first, and the one it starts on. */
export function planSizes(p: SizedPlan): { sizes: PresetKey[]; start: PresetKey } {
  if (p.minPreset === 'basic') return { sizes: ['basic'], start: 'basic' }
  if (p.minPlacement === 'pool') return { sizes: ['shared'], start: 'shared' }
  const floor = Math.max(1, p.minPreset ? rankOf(p.minPreset) : 1)
  const sizes = DEDICATED_PRESETS.filter(k => rankOf(k) >= floor)
  const want = p.defaultPreset ?? p.minPreset ?? 'small'
  return { sizes, start: sizes.includes(want) ? want : sizes[0] }
}

/** A size card's servers: the preset, its database on the server or on its own (shared and Basic's server stay one). */
export const sizeSpec = (size: PresetKey, dedicatedDb = false): ComputeSpec =>
  dedicatedDb && size !== 'shared' ? withDedicatedDb(presetSpec(size), size) : presetSpec(size)

/** What a month of `spec` on `plan` is charged, in whole rupees (tenant_compute.price_inr_month); null when a part has no price. */
export function chargedMonthInr(spec: ComputeSpec, plan: PlanMargins & { monthlyPriceInr: number }, catalog: Catalog, feeInr = plan.monthlyPriceInr): number | null {
  try {
    return Math.round(monthlyTotal(quoteSpec(spec, catalog, plan), feeInr, catalog.settings.gstRate).total)
  } catch {
    return null
  }
}
