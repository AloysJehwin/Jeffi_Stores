import { DEFAULT_LOCALE } from '@jeffi/i18n'
import { readMoney, toMoney, type Money } from '@jeffi/pricing'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { priceText } from '@controller/lib/showcase-custom/price-text'

// A Showcase price on its way to the reader: the amount with its currency, and its text. The server writes the text; what
// the browser works out itself (a sum, several changes at once) stays in the same currency.

export interface ShownPrice extends Money {
  text: string
}

/** Anything with a price: in rupees, and beside it the price in the currency it is charged in, once the answer has it. */
export interface Priced {
  priceInr: number
  price?: ShownPrice | null
}

const shown = (money: Money, locale: string): ShownPrice => ({ ...money, text: priceText(money, locale) })

export const rupeePrice = (inr: number): ShownPrice => shown({ amount: inr, currency: PLATFORM_CURRENCY }, DEFAULT_LOCALE)

export const priceOf = (a: Priced): ShownPrice => a.price ?? rupeePrice(a.priceInr)

/** `a` with the price the page read, unless it brings its own. */
export const withPrice = <T extends Priced>(a: T, price: ShownPrice | null | undefined): T & Priced => (a.price || !price ? a : { ...a, price })

/** The price a server's answer names: `price` with its currency, else `priceInr`; null without either. */
export function readPrice(answer: unknown, locale: string): ShownPrice | null {
  if (!answer || typeof answer !== 'object') return null
  const { price, priceInr } = answer as { price?: unknown; priceInr?: unknown }
  const money = readMoney(price)
  if (money) {
    const { text } = price as { text?: unknown }
    return typeof text === 'string' && text ? { ...money, text } : shown(money, locale)
  }
  return typeof priceInr === 'number' ? rupeePrice(priceInr) : null
}

/** A price that was shown, as it goes back to the server to be compared with the price now. In rupees as ever, and with its currency once the answer named that. */
export const sentPrice = ({ priceInr, price }: Partial<Priced>): { priceInr?: number; price?: Money } => ({
  ...(price && price.currency !== PLATFORM_CURRENCY ? {} : { priceInr }),
  ...(price ? { price: { amount: price.amount, currency: price.currency } } : {}),
})

/** `n` of it. */
export const priceTimes = (p: Money, n: number, locale: string): ShownPrice => shown(toMoney(p.amount * n, p.currency), locale)

/** Both together; two currencies are never added up. */
export const priceSum = (a: ShownPrice, b: ShownPrice, locale: string): string =>
  a.currency === b.currency ? shown(toMoney(a.amount + b.amount, a.currency), locale).text : `${a.text} + ${b.text}`
