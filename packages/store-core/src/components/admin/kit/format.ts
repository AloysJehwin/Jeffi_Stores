// Money and number strings shared by the dashboard and the kit charts (plain module, server-safe). A currency, rupees
// too, is written with its sign; called without one, as the platform's own cards do, money reads "Rs" in lakh grouping.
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
  return currency ? `${signOf(currency)}${amount}` : `Rs ${amount}`
}
export const rsCompact = (n: number, currency?: string) => {
  if (!rupees(currency)) return new Intl.NumberFormat(tagOf(currency), { style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(n)
  const a = Math.abs(n)
  const short = a >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : ''
  if (!short) return rs(n, currency)
  return currency ? `${signOf(currency)}${short}` : `Rs ${short}`
}
export const numStr = (n: number, currency?: string) => n.toLocaleString(tagOf(currency))
export const pctStr = (v: number | null, digits = 1) => (v == null ? 'n/a' : `${v.toFixed(digits)}%`)
export const hoursStr = (v: number | null) =>
  v == null ? 'n/a' : v < 1 ? `${Math.max(1, Math.round(v * 60))} min` : v < 48 ? `${v.toFixed(1)} h` : `${(v / 24).toFixed(1)} d`
export const daysStr = (v: number | null) => (v == null ? 'n/a' : v < 1 ? `${Math.max(1, Math.round(v * 24))} h` : `${v.toFixed(1)} d`)
/** A change in percent, "12.5%". From 1,000 on it only says that it is more: the period before was nearly empty. */
export const changeStr = (percent: number, { digits = 1, plus = false } = {}) => {
  const p = percent.toFixed(digits)
  return Math.abs(+p) < 1000 ? `${plus && percent > 0 ? '+' : ''}${p}%` : +p > 0 ? '>999%' : '<-999%'
}
/** Whole-percent change, null when there is no previous value. */
export const delta = (now: number | null, prev: number | null): number | null =>
  now == null || prev == null || prev === 0 ? null : Math.round(((now - prev) / prev) * 100)
