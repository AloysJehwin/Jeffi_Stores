import { currencyDigits, currencySymbol, DEFAULT_CURRENCY, numberTagFor } from '@jeffi/i18n'

// Amounts in a store's currency, with no React and no app state, so tests can run it. Rupees keep the app's own forms
// byte for byte: the sign, then Indian digits ('₹-12.50' for a negative, as before). Any other currency is Intl's
// currency style in the reader's tag.

/**
 * fixed: two decimals ('₹1,504.50', '₹1,504.00'). trim: fixed without a whole amount's '.00'. whole: no decimals.
 * loose: as many as the amount has, up to three ('₹1,504.5'); loose2 up to two. bare: two decimals, no grouping
 * ('₹1504.50'); bare0 none ('₹1505'). raw: the number as JavaScript writes it ('₹1500', '₹999.5').
 * milli: three decimals at least. currency: Intl's own currency style, also in rupees ('-₹12.50' for a negative).
 * Abroad, trim, loose, loose2 and raw drop a whole amount's decimals and keep the currency's; currency reads as fixed.
 */
export type MoneyStyle = 'fixed' | 'trim' | 'whole' | 'loose' | 'loose2' | 'bare' | 'bare0' | 'raw' | 'milli' | 'currency'

// The options each style always had in rupees.
const RUPEE: Record<MoneyStyle, Intl.NumberFormatOptions> = {
  fixed: { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  trim: { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  whole: { maximumFractionDigits: 0 },
  loose: {},
  loose2: { maximumFractionDigits: 2 },
  bare: { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false },
  bare0: { maximumFractionDigits: 0, useGrouping: false },
  raw: {},
  milli: { minimumFractionDigits: 3 },
  currency: { style: 'currency', currency: DEFAULT_CURRENCY },
}

const formats = new Map<string, Intl.NumberFormat | null>()

/** A cached Intl.NumberFormat; null where Intl is missing or refuses the options. */
export function numberFormatFor(tag: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat | null {
  const key = `${tag}|${JSON.stringify(options)}`
  let f = formats.get(key)
  if (f === undefined) {
    try {
      f = typeof Intl === 'undefined' ? null : new Intl.NumberFormat(tag, options)
    } catch {
      f = null
    }
    formats.set(key, f)
  }
  return f
}

const signs = new Map<string, string>()

/** '₹', '€', '$', or the code where a currency has no sign of its own. */
export function moneySignOf(currency: string, locale = 'en'): string {
  const key = `${currency}|${locale}`
  let sign = signs.get(key)
  if (sign === undefined) {
    try {
      sign = currencySymbol(currency, locale)
    } catch {
      // No formatToParts: read the sign off a zero.
      const zero = numberFormatFor(numberTagFor(currency, locale), { style: 'currency', currency, maximumFractionDigits: 0 })
      sign = zero?.format(0).replace(/[0\s]/g, '') || currency
    }
    signs.set(key, sign)
  }
  return sign
}

function rupees(value: number, locale: string, style: MoneyStyle): string {
  const sign = moneySignOf(DEFAULT_CURRENCY, locale)
  if (style === 'bare' || style === 'bare0') return `${sign}${value.toFixed(style === 'bare' ? 2 : 0)}`
  if (style === 'raw') return `${sign}${String(value)}`
  const tag = numberTagFor(DEFAULT_CURRENCY, locale)
  const options = RUPEE[style]
  const f = numberFormatFor(tag, options)
  const digits = f ? f.format(value) : value.toLocaleString(tag, options)
  if (style === 'currency') return digits
  return `${sign}${style === 'trim' ? digits.replace(/\.00$/, '') : digits}`
}

/**
 * A price filter's chip, from `min` up to `max` (0 for none). Rupees as the chips always read: "₹500–₹2k", "₹10k+"; any
 * other currency in whole amounts, the last band in words ("From €10,000"). `ltr` keeps an amount in one piece in Arabic.
 */
export function bandLabel(
  min: number,
  max: number,
  currency: string,
  locale: string,
  words: { under: (price: string) => string; from: (price: string) => string },
  ltr: (amount: string) => string = s => s
): string {
  const inRupees = currency === DEFAULT_CURRENCY
  const price = (n: number) =>
    ltr(inRupees ? `${moneySignOf(currency, locale)}${n < 1000 ? n : `${n / 1000}k`}` : formatAmount(n, currency, locale, 'whole'))
  if (!min) return words.under(price(max))
  if (max) return `${price(min)}–${price(max)}`
  return inRupees ? `${price(min)}+` : words.from(price(min))
}

export function formatAmount(amount: number | string | null | undefined, currency: string, locale: string, style: MoneyStyle = 'fixed'): string {
  const value = Number(amount ?? 0)
  if (currency === DEFAULT_CURRENCY) return rupees(value, locale, style)
  const own = currencyDigits(currency)
  const whole = Number.isInteger(Math.round(value * 100) / 100)
  const loose = style === 'trim' || style === 'loose' || style === 'loose2' || style === 'raw'
  const digits = style === 'whole' || style === 'bare0' || (loose && whole) ? 0 : style === 'milli' ? Math.max(own, 3) : own
  const f = numberFormatFor(numberTagFor(currency, locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...(style === 'bare' || style === 'bare0' ? { useGrouping: false } : {}),
  })
  return f ? f.format(value) : `${currency} ${value.toFixed(digits)}`
}
