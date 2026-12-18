import { formatDate } from '@jeffi/i18n'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { Money, PriorView } from './types'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 })

export const money = (value: number): Money => ({ value, formatted: inr.format(value) })

export const stars = (rating: number) => {
  const n = Math.max(0, Math.min(5, Math.round(rating)))
  return '★'.repeat(n) + '☆'.repeat(5 - n)
}

/** A prior price's line (common.priorPrice), given the shown amount. */
export type PriorText = (prior: ShownPrior, price: string) => string

export const priorDate = (since: string, locale: string) => formatDate(since, locale, { day: 'numeric', month: 'short' })

// Outside a request (studio sample renders, scripts) the line stays English, as the badges do.
const englishPrior: PriorText = (p, price) =>
  p.since ? `Lowest price since ${priorDate(p.since, 'en')}: ${price}` : `Lowest price in the last 30 days: ${price}`

export function priorView(prior: ShownPrior | null | undefined, text?: PriorText): PriorView | null {
  if (!prior) return null
  const m = money(prior.price)
  return { ...m, since: prior.since, note: (text ?? englishPrior)(prior, m.formatted) }
}
