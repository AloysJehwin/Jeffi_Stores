// An amount always travels with its currency: in a price book, a wallet, an invoice, and from the browser back to the
// server when someone confirms a price. Amounts are in the currency's main unit (19.99 dollars, 200 rupees), rounded to
// its decimals. Pure; format with formatMoney (@jeffi/i18n) in the reader's language.
import { minorDigits } from './country-prices'

export interface Money {
  amount: number
  /** ISO 4217. */
  currency: string
}

/** `amount` in `currency`, rounded to its decimals (none for the yen, three for the dinar). */
export function toMoney(amount: number, currency: string): Money {
  const code = currency.trim().toUpperCase()
  const m = 10 ** minorDigits(code)
  return { amount: Math.round(amount * m) / m, currency: code }
}

/** In the currency's smallest unit (cents, paise), as payment providers and ledgers count. */
export const minorUnits = (m: Money): number => Math.round(m.amount * 10 ** minorDigits(m.currency))

/** From the smallest unit back to an amount. */
export const fromMinor = (units: number, currency: string): Money => toMoney(units / 10 ** minorDigits(currency.trim().toUpperCase()), currency)

/** The same price: the same currency and the same amount to its smallest unit. */
export const sameMoney = (a: Money | null | undefined, b: Money | null | undefined): boolean =>
  !!a && !!b && a.currency === b.currency && minorUnits(a) === minorUnits(b)

/** A price as the browser sends it back ({ amount, currency }), or null when it isn't one. */
export function readMoney(v: unknown): Money | null {
  if (!v || typeof v !== 'object') return null
  const { amount, currency } = v as Record<string, unknown>
  const n = typeof amount === 'string' && amount.trim() !== '' ? Number(amount) : amount
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null
  if (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency.trim())) return null
  return toMoney(n, currency)
}

/**
 * The price shown is no longer the price (or what came back isn't a price): ask again (409 price_changed) instead of
 * charging what the person didn't see.
 */
export const priceChanged = (shown: unknown, now: Money): boolean => !sameMoney(readMoney(shown), now)
