// Money and number strings shared by the dashboard and the kit charts (plain module, server-safe). With no currency,
// or rupees, they read as always: "Rs" and lakh grouping; another currency gets its sign and grouping.
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, currencySymbol, numberTagFor } from '@jeffi/i18n'

const rupees = (currency?: string) => !currency || currency === DEFAULT_CURRENCY
const tagOf = (currency?: string) => numberTagFor(currency || DEFAULT_CURRENCY, DEFAULT_LOCALE)
/** `currency`'s sign (₹ by default); one that ends in a letter (CHF) keeps a space before the amount. */
export const signOf = (currency?: string) => currencySymbol(currency || DEFAULT_CURRENCY).replace(/(\p{L})$/u, '$1 ')
/** A label written with rupee signs ("Price (…)"), with `currency`'s own. */
export const signLabel = (label: string, currency?: string) => label.split(signOf()).join(signOf(currency).trim())
/** `n` after `currency`'s sign (₹ by default), grouped as its amounts are; up to two decimals unless `options` say. */
export const signed = (n: number, currency?: string, options: Intl.NumberFormatOptions = { maximumFractionDigits: 2 }) =>
  `${signOf(currency)}${n.toLocaleString(tagOf(currency), options)}`

export const rs = (n: number, currency?: string) => {
  const amount = Math.round(n).toLocaleString(tagOf(currency))
  return rupees(currency) ? `Rs ${amount}` : `${signOf(currency)}${amount}`
}
export const rsCompact = (n: number, currency?: string) => {
  if (!rupees(currency)) return new Intl.NumberFormat(tagOf(currency), { style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(n)
  const a = Math.abs(n)
  if (a >= 1e7) return `Rs ${(n / 1e7).toFixed(2)} Cr`
  if (a >= 1e5) return `Rs ${(n / 1e5).toFixed(2)} L`
  return rs(n)
}
export const numStr = (n: number, currency?: string) => n.toLocaleString(tagOf(currency))
export const pctStr = (v: number | null, digits = 1) => (v == null ? 'n/a' : `${v.toFixed(digits)}%`)
export const hoursStr = (v: number | null) =>
  v == null ? 'n/a' : v < 1 ? `${Math.max(1, Math.round(v * 60))} min` : v < 48 ? `${v.toFixed(1)} h` : `${(v / 24).toFixed(1)} d`
export const daysStr = (v: number | null) => (v == null ? 'n/a' : v < 1 ? `${Math.max(1, Math.round(v * 24))} h` : `${v.toFixed(1)} d`)
/** Whole-percent change, null when there is no previous value. */
export const delta = (now: number | null, prev: number | null): number | null =>
  now == null || prev == null || prev === 0 ? null : Math.round(((now - prev) / prev) * 100)
