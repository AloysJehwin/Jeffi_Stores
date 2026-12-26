// Store prices on shopper pages, for the styles the store formatters lack. Rupees keep the styles Indian pages have
// always printed, so an Indian store sees no change; other currencies print their own digits. No React: server routes
// use these too, and client components reach them through useShopperPrices.
import { currencySymbol, formatMoney } from '@jeffi/i18n'
import { INDIA_REGION } from '@/lib/region/store-region'

/** The currency the pages always printed in, and kept their own styles for. */
export function isRupees(currency: string | null | undefined): boolean {
  return (currency || INDIA_REGION.currency) === INDIA_REGION.currency
}

/** The store currency, India's when a region is not known yet. */
export function storeCurrency(currency: string | null | undefined): string {
  return currency || INDIA_REGION.currency
}

/**
 * A price as small cards print it: whole rupees without decimals ("₹1,234"), any other amount with its currency's own
 * ("₹1,234.50", "$1,234.00", "¥1,235").
 */
export function plainPrice(amount: number, currency: string | null | undefined, locale = 'en'): string {
  const code = storeCurrency(currency)
  const whole = isRupees(code) && Number.isInteger(Number(amount))
  return formatMoney(amount, { currency: code, locale, ...(whole ? { fractionDigits: 0 } : {}) })
}

/** The sign printed before an amount: "₹", "$", "€", or a code where the currency has no sign ("CHF"). */
export function currencySign(currency: string | null | undefined, locale = 'en'): string {
  return currencySymbol(storeCurrency(currency), locale)
}

// The price filters Indian stores have always offered: under 500, 500-2,000, 2,000-10,000 and 10,000 up.
const RUPEE_CUTS = [500, 2000, 10000]
const NICE = [1, 2, 5, 10]

// The round price (1, 2 or 5 times a power of ten) nearest to x on a log scale.
function nicePrice(x: number): number {
  const power = 10 ** Math.floor(Math.log10(x))
  return NICE.map(n => n * power).reduce((best, c) => (Math.abs(Math.log(c / x)) < Math.abs(Math.log(best / x)) ? c : best))
}

/**
 * Where the price filters split: rupees keep India's fixed bands; any other currency gets up to three round prices
 * spread over the store's own range. Empty when the range is too narrow or unknown.
 */
export function priceCuts(min: number, max: number, currency: string | null | undefined): number[] {
  if (isRupees(currency)) return [...RUPEE_CUTS]
  if (!Number.isFinite(max) || max <= 0) return []
  const floor = Number.isFinite(min) && min > 0 ? min : 0
  const lo = Math.max(floor, max / 50, 1)
  if (max <= lo) return []
  const cuts: number[] = []
  for (const step of [0.25, 0.5, 0.75]) {
    const cut = nicePrice(lo * (max / lo) ** step)
    if (cut > floor && cut < max && !cuts.includes(cut)) cuts.push(cut)
  }
  return cuts
}

/** A filter band's bound, in whole units ("₹2,000", "$50"). */
export function bandAmount(amount: number, currency: string | null | undefined, locale = 'en'): string {
  return formatMoney(amount, { currency: storeCurrency(currency), locale, fractionDigits: 0 })
}

/** A band bound for narrow chips: rupees print thousands as "k" ("₹2k"), any other currency the whole amount. */
export function shortBandAmount(amount: number, currency: string | null | undefined, locale = 'en'): string {
  if (!isRupees(currency) || amount < 1000 || amount % 100 !== 0) return bandAmount(amount, currency, locale)
  return `${currencySign(currency, locale)}${amount / 1000}k`
}

/** The last band's chip: "₹10,000+", in another currency "From €2,000" in the reader's words (`from`). */
export function openBand(bound: string, currency: string | null | undefined, from: (price: string) => string): string {
  return isRupees(currency) ? `${bound}+` : from(bound)
}

/** An amount after its sign with fixed decimals and no grouping, as log lines and staff notes print it ("₹1234",
 *  "CHF 1234"). */
export function signedAmount(amount: number, currency: string | null | undefined, digits = 0): string {
  return withSign(Number(amount).toFixed(digits), currency)
}

/** Text already holding an amount, after the currency's sign, as the assistant's cards print it ("₹1299"). */
export function withSign(text: string, currency: string | null | undefined, locale = 'en'): string {
  const sign = currencySign(currency, locale)
  return `${sign}${/[A-Za-z]$/.test(sign) ? ' ' : ''}${text}`
}
