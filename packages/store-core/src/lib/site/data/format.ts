import { DEFAULT_CURRENCY, currencyDigits, formatDate, isSupportedStoreCurrency, numberTagFor } from '@jeffi/i18n'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { Money, PriorView } from './types'

/** A theme price as text. */
export type MoneyFormat = (value: number) => string

/**
 * Theme prices in `currency`, India's by default. They drop zero decimals, as Indian themes always have (1,299 and
 * 1,299.5); other currencies show cents in full when there are any (12 and 12.50).
 */
export function moneyFormat(currency?: string | null, locale?: string): MoneyFormat {
  const code = currency && isSupportedStoreCurrency(currency) ? currency : DEFAULT_CURRENCY
  const tag = numberTagFor(code, locale ?? 'en')
  const digits = currencyDigits(code)
  const whole = new Intl.NumberFormat(tag, { style: 'currency', currency: code, minimumFractionDigits: 0, maximumFractionDigits: digits })
  if (code === DEFAULT_CURRENCY) return value => whole.format(value)
  const cents = new Intl.NumberFormat(tag, { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits })
  return value => (Number.isInteger(value) ? whole : cents).format(value)
}

const INDIA = moneyFormat()

export const money = (value: number, format: MoneyFormat = INDIA): Money => ({ value, formatted: format(value) })

export const stars = (rating: number) => {
  const n = Math.max(0, Math.min(5, Math.round(rating)))
  return '★'.repeat(n) + '☆'.repeat(5 - n)
}

/** A prior price's line (common.priorPrice), given the shown amount. */
export type PriorText = (prior: ShownPrior, price: string) => string

/** `timeZone`: the store's; India's when left out. */
export const priorDate = (since: string, locale: string, timeZone?: string) =>
  formatDate(since, locale, { day: 'numeric', month: 'short' }, timeZone)

// Outside a request (studio sample renders, scripts) the line stays English, as the badges do.
const englishPrior: PriorText = (p, price) =>
  p.since ? `Lowest price since ${priorDate(p.since, 'en')}: ${price}` : `Lowest price in the last 30 days: ${price}`

export function priorView(prior: ShownPrior | null | undefined, text?: PriorText, format?: MoneyFormat): PriorView | null {
  if (!prior) return null
  const m = money(prior.price, format)
  return { ...m, since: prior.since, note: (text ?? englishPrior)(prior, m.formatted) }
}
