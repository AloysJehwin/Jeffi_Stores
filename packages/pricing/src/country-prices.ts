// Store plans abroad in the country's own currency: our Indian price at the exchange rate of a given day, times the
// country's factor, made a normal price. Pure. The controller keeps one set per country with its history
// (country_price_sets); the price book (controller-service/src/lib/region/plan-prices.ts) applies the set in force.
import { SHOWCASE_ITEMS, SHOWCASE_PRICES_INR, SHOWCASE_PRICE_STEPS, type ShowcaseItem } from './showcase-prices'

export const PRICE_ROUNDINGS = ['whole', 'nine', 'cents'] as const
export type PriceRounding = (typeof PRICE_ROUNDINGS)[number]

/** One country's prices: what a rupee of the Indian price becomes, and the plan prices set by hand. */
export interface CountryPriceRule {
  country: string
  /** ISO 4217. */
  currency: string
  /** Units of `currency` per rupee, on `rateAsOf` (YYYY-MM-DD). */
  rate: number
  rateAsOf: string
  /** Times the converted price: 1 is the Indian price at that day's rate. */
  factor: number
  rounding: PriceRounding
  /** Own monthly prices in `currency`, by plan slug and size; they replace the computed ones. */
  planPrices: Record<string, Record<string, number>>
  /** Own prices in `currency` of single items (a Showcase month, a picture), by id; they replace the computed ones. */
  itemPrices?: Record<string, number>
}

/** The items a country can have its own price for. */
export const OWN_PRICE_ITEMS: readonly string[] = SHOWCASE_ITEMS

/** What one rupee of the Indian price is in the country's currency. */
export const perInr = (r: Pick<CountryPriceRule, 'rate' | 'factor'>): number => r.rate * r.factor

/** Decimals the currency is charged in (2 for most, 0 for the yen). */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

const up = (x: number, step: number) => Math.ceil(x / step - 1e-9) * step

/**
 * A price made normal, never lower than it was: whole 18.73 → 19, nine 23.10 → 29 (under 10 as whole),
 * cents 18.731 → 18.74. `digits`: the currency's decimals.
 */
export function normalPrice(amount: number, rounding: PriceRounding, digits = 2): number {
  if (!(amount > 0)) return 0
  // Off with the noise of floating point below a hundredth of a cent, so 19.0000001 stays 19.
  const a = Math.round(amount * 10 ** (digits + 2)) / 10 ** (digits + 2)
  if (rounding === 'cents') return up(a * 10 ** digits, 1) / 10 ** digits
  const whole = Math.max(1, up(a, 1))
  return rounding === 'whole' || a < 10 ? whole : up(whole + 1, 10) - 1
}

/** A monthly price of the Indian list in the country's currency, made normal. */
export const localMonthly = (rule: CountryPriceRule, inr: number): number => normalPrice(inr * perInr(rule), rule.rounding, minorDigits(rule.currency))

/** A price per use (a message, a document, an AI job): converted to the cent, at least one. */
export function localUnit(rule: CountryPriceRule, inr: number): number {
  if (!(inr > 0)) return 0
  const m = 10 ** minorDigits(rule.currency)
  return Math.max(1, Math.round(inr * perInr(rule) * m)) / m
}

/** The plan size's own monthly price in this country, when one was set. */
export function ownPlanPrice(rule: Pick<CountryPriceRule, 'planPrices'>, slug: string, size: string): number | null {
  const v = rule.planPrices?.[slug]?.[size]
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

/** The item's own price in this country (a month of a line, one use), when one was set. */
export function ownItemPrice(rule: Pick<CountryPriceRule, 'itemPrices'>, id: string): number | null {
  const v = rule.itemPrices?.[id]
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

const SANE = { rate: [1e-6, 1000], factor: [0.5, 5], price: 1_000_000 } as const

/** An amount the currency can charge as it is: positive, sane, no more decimals than the currency has. */
function chargeableAmount(v: unknown, currency: string): boolean {
  if (!(typeof v === 'number' && v > 0 && v <= SANE.price)) return false
  const m = v * 10 ** minorDigits(currency)
  return Math.abs(m - Math.round(m)) < 1e-6
}

/** Why a set can't be saved: the first problem, or null. */
export function ruleProblem(r: CountryPriceRule, today = new Date().toISOString().slice(0, 10)): string | null {
  if (!/^[A-Z]{2}$/.test(r.country)) return 'country'
  if (!/^[A-Z]{3}$/.test(r.currency) || r.currency === 'INR') return 'currency'
  if (!(r.rate >= SANE.rate[0] && r.rate <= SANE.rate[1])) return 'rate'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.rateAsOf) || Number.isNaN(Date.parse(r.rateAsOf)) || r.rateAsOf > today) return 'rateAsOf'
  if (!(r.factor >= SANE.factor[0] && r.factor <= SANE.factor[1])) return 'factor'
  if (!PRICE_ROUNDINGS.includes(r.rounding)) return 'rounding'
  for (const sizes of Object.values(r.planPrices ?? {}))
    for (const v of Object.values(sizes ?? {})) if (!chargeableAmount(v, r.currency)) return 'planPrice'
  for (const [id, v] of Object.entries(r.itemPrices ?? {})) if (!OWN_PRICE_ITEMS.includes(id) || !chargeableAmount(v, r.currency)) return 'itemPrice'
  return null
}

/** How far a rate may stray from the one it is checked against before it is refused: a quarter. */
export const RATE_TOLERANCE = 0.25

/**
 * A rate more than a quarter off the one it is checked against (the last confirmed, else the proposal's): 'rateInverted'
 * when its inverse would fit (rupees per unit typed for units per rupee), else 'rateOff'; null when it fits or nothing to
 * check against.
 */
export function rateProblem(rate: number, against: number | null | undefined): 'rateOff' | 'rateInverted' | null {
  if (!(rate > 0) || !(against != null && against > 0)) return null
  const fits = (r: number) => Math.abs(r / against - 1) <= RATE_TOLERANCE
  if (fits(rate)) return null
  return fits(1 / rate) ? 'rateInverted' : 'rateOff'
}

// ── Who can charge the platform's own bills in which currency ──

export type PlatformProviderId = 'razorpay' | 'paypal' | 'stripe'

export interface PlatformProvider {
  id: PlatformProviderId
  /** Currencies it can charge a store abroad in, settling to us in rupees. */
  currencies: readonly string[]
  /** Monthly or yearly charges without the owner paying each time. */
  recurring: boolean
  /** The platform has an account with it that can take these payments. */
  open: boolean
}

// From the providers' own pages, December 2026. Razorpay: international cards in the listed currencies, recurring by card
// only (UPI and e-mandates are rupees), once international and recurring card payments are on for the account. PayPal: an
// Indian account receives from abroad, but never AED, and MYR only on Malaysian accounts; no platform account for our
// bills. Stripe: new Indian accounts by invitation only since May 2024.
export const PLATFORM_PROVIDERS: readonly PlatformProvider[] = [
  { id: 'razorpay', currencies: ['INR', 'USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD', 'SGD', 'AED', 'MYR'], recurring: true, open: true },
  { id: 'paypal', currencies: ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD', 'SGD'], recurring: true, open: false },
  { id: 'stripe', currencies: ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD', 'SGD', 'AED', 'MYR'], recurring: true, open: false },
]

/** The provider that would charge this currency, or null: the country then pays in rupees, as today. */
export const providerFor = (currency: string): PlatformProvider | null =>
  PLATFORM_PROVIDERS.find(p => p.open && p.recurring && p.currencies.includes(currency)) ?? null

/**
 * The currencies the platform's subscriptions charge in (controller-service/src/lib/billing). Rupees only so far: a
 * country's own prices are shown and charged once its currency is here, a provider takes it and the set is confirmed.
 */
export const BILLED_CURRENCIES: readonly string[] = ['INR']

// ── The first proposal, for the founder to confirm (nothing is in force before) ──

/** ECB rates of 28 Dec 2026 (frankfurter.dev); the dirham from the dollar's peg, 3.6725. */
export const PROPOSAL_RATES_AS_OF = '2026-12-28'

export interface ProposedSet {
  country: string
  currency: string
  rate: number
  factor: number
  rounding: PriceRounding
  /** The Showcase items' own prices (proposedItemPrices). */
  itemPrices: Record<string, number>
}

/** Up to the next `step`, unless the amount is less than 1% over one: 2.14 → 3 and 2.0034 → 2 by whole units, 0.214 → 0.25 by 0.05. */
export function roundUpToStep(amount: number, step: number): number {
  if (!(amount > 0) || !(step > 0)) return 0
  const below = Math.floor(amount / step + 1e-9)
  const steps = below > 0 && amount - below * step <= amount * 0.01 ? below : below + 1
  return Math.round(steps * step * 1e6) / 1e6
}

/**
 * Fixed prices for the Showcase items: India's price (GST in it) at the set's rate, rounded up a step (a month or a design
 * to a whole unit, a picture or a change to five cents; never finer than the currency charges).
 */
export function proposedItemPrices(set: Pick<CountryPriceRule, 'currency' | 'rate' | 'factor'>): Record<ShowcaseItem, number> {
  const unit = 10 ** -minorDigits(set.currency)
  return Object.fromEntries(
    SHOWCASE_ITEMS.map(id => [id, roundUpToStep(SHOWCASE_PRICES_INR[id] * perInr(set), Math.max(SHOWCASE_PRICE_STEPS[id], unit))])
  ) as Record<ShowcaseItem, number>
}

// The Indian total with its GST in it, at the day's rate, rounded up to whole units: the export owes no GST, and that
// share pays the card and exchange fees. Factor 1 everywhere, so the price follows our dollar server costs as India's
// does; a country's factor is raised later if its stores show they'd pay more. One price for the whole euro area.
const EURO = { currency: 'EUR', rate: 0.010017, factor: 1, rounding: 'whole' } as const
const SETS: readonly Omit<ProposedSet, 'itemPrices'>[] = [
  { country: 'US', currency: 'USD', rate: 0.010695, factor: 1, rounding: 'whole' },
  { country: 'GB', currency: 'GBP', rate: 0.008368, factor: 1, rounding: 'whole' },
  { country: 'CA', currency: 'CAD', rate: 0.015347, factor: 1, rounding: 'whole' },
  { country: 'AU', currency: 'AUD', rate: 0.016452, factor: 1, rounding: 'whole' },
  { country: 'NZ', currency: 'NZD', rate: 0.019887, factor: 1, rounding: 'whole' },
  { country: 'IE', ...EURO },
  { country: 'DE', ...EURO },
  { country: 'FR', ...EURO },
  { country: 'NL', ...EURO },
  { country: 'ES', ...EURO },
  { country: 'IT', ...EURO },
  { country: 'AE', currency: 'AED', rate: 0.039277, factor: 1, rounding: 'whole' },
  { country: 'SG', currency: 'SGD', rate: 0.013916, factor: 1, rounding: 'whole' },
  { country: 'MY', currency: 'MYR', rate: 0.044572, factor: 1, rounding: 'whole' },
]
export const PROPOSED_SETS: readonly ProposedSet[] = SETS.map(s => ({ ...s, itemPrices: proposedItemPrices(s) }))

export const proposedSet = (country: string): ProposedSet | null => PROPOSED_SETS.find(p => p.country === country) ?? null
