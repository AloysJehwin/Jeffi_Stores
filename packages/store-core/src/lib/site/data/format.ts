import { DEFAULT_CURRENCY, currencyDigits, formatDate, isSupportedStoreCurrency, numberTagFor } from '@jeffi/i18n'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import { packNote, perPack, type SoldPack, type UnitWord } from '@jeffi/api-contracts/src/sold-as'
import type { Money, PriorView, ProductView } from './types'

/** A theme price as text. */
export type MoneyFormat = (value: number) => string

/**
 * Theme prices in `currency`, India's by default: a whole amount without decimals, any other with all of them (1,299
 * and 1,299.50).
 */
export function moneyFormat(currency?: string | null, locale?: string): MoneyFormat {
  const code = currency && isSupportedStoreCurrency(currency) ? currency : DEFAULT_CURRENCY
  const tag = numberTagFor(code, locale ?? 'en')
  const digits = currencyDigits(code)
  const whole = new Intl.NumberFormat(tag, { style: 'currency', currency: code, minimumFractionDigits: 0, maximumFractionDigits: digits })
  const cents = new Intl.NumberFormat(tag, { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits })
  return value => (Number.isInteger(value) ? whole : cents).format(value)
}

const INDIA = moneyFormat()

export const money = (value: number, format: MoneyFormat = INDIA): Money => ({ value, formatted: format(value) })

/** A pack's price and what the pack holds, in the visitor's words. */
export interface PackText {
  price: (price: string, pack: SoldPack) => string
  note: (pack: SoldPack) => string
}

export const packText = (word: UnitWord, number: (n: number, digits: number) => string, min: (value: string) => string): PackText => ({
  price: (price, pack) => perPack(price, pack, word),
  note: pack => packNote(pack, word, number, min),
})

// Outside a request (studio sample renders, scripts) the words stay as the store wrote them.
const plainPack = packText(unit => unit ?? '', n => String(n), value => `Min: ${value}`)

/** A product view's price fields: one pack's where only packs are sold. */
export function soldPrice(value: number, pack: SoldPack | null | undefined, format?: MoneyFormat, text: PackText = plainPack): Pick<ProductView, 'price' | 'pack' | 'packNote'> {
  const price = money(value, format)
  return pack ? { price: { value, formatted: text.price(price.formatted, pack) }, pack, packNote: text.note(pack) } : { price }
}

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
