import { intlTag, numberTagFor } from '@jeffi/i18n'
import { currentLocale, getTranslations } from '../i18n'
import { currentRegion } from '../stores/regionStore'
import { bandLabel, formatAmount, moneySignOf, numberFormatFor, type MoneyStyle } from './money'
import { ltr } from '../i18n/bidi'

// Money and numbers follow the store: rupees and Indian grouping in an Indian store, the currency's own form elsewhere,
// Latin digits in every language. Dates follow the app's language and the store's time zone.
// toLocaleString builds a new Intl formatter on every call (slow on Hermes); list rows share these cached ones.
const formatter = <T>(make: () => T): T | null => {
  try {
    return typeof Intl === 'undefined' ? null : make()
  } catch {
    return null
  }
}
const dates = new Map<string, Intl.DateTimeFormat | null>()

function dated(d: Date, options: Intl.DateTimeFormatOptions): string {
  const tag = intlTag(currentLocale())
  const key = `${tag}|${JSON.stringify(options)}`
  let f = dates.get(key)
  if (f === undefined) {
    f = formatter(() => new Intl.DateTimeFormat(tag, options))
    dates.set(key, f)
  }
  return f ? f.format(d) : d.toLocaleString(tag, options)
}

/** The Intl tag the store's amounts and counts are written in. */
const numberTag = () => numberTagFor(currentRegion().currency, currentLocale())

function plain(v: number, options: Intl.NumberFormatOptions): string {
  const tag = numberTag()
  const f = numberFormatFor(tag, options)
  return f ? f.format(v) : v.toLocaleString(tag, options)
}

/** "₹1,504.50" in an Indian store, "€1,504.50" in a German one; `style` as lib/money describes. Kept left to right
 *  inside Arabic text (i18n/bidi). */
export function money(n: number | string | null | undefined, style?: MoneyStyle): string {
  return ltr(formatAmount(n, currentRegion().currency, currentLocale(), style))
}

/** An amount in a given currency (an order's own), else in the store's. */
export function moneyIn(n: number | string | null | undefined, currency?: string | null, style?: MoneyStyle): string {
  return ltr(formatAmount(n, currency || currentRegion().currency, currentLocale(), style))
}

/** The store currency's sign, for the box in front of a price field: "₹", "€", or the code. */
export const moneySign = (): string => moneySignOf(currentRegion().currency, currentLocale())

/** A price filter's chip in the store's currency; `words` write "Under {price}" and "From {price}". */
export const priceBand = (min: number, max: number, words: Parameters<typeof bandLabel>[4]): string =>
  bandLabel(min, max, currentRegion().currency, currentLocale(), words, ltr)

/** "1,504.50": two decimals in the store's number style, no sign. */
export function inr(n: number | string | null | undefined): string {
  return plain(Number(n ?? 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** "1,504.5": the store's number style with Intl's defaults, or up to `digits` decimals. */
export function num(n: number | string | null | undefined, digits?: number): string {
  return plain(Number(n ?? 0), digits == null ? {} : { maximumFractionDigits: digits })
}

/** A moment in time, in the app's language and the store's time zone (unless `options.timeZone` says otherwise). */
export function dateFormat(options: Intl.DateTimeFormatOptions): (d: Date) => string {
  return d => dated(d, { timeZone: currentRegion().timeZone, ...options })
}

/** `dateFormat` for one value; empty for a value that is not a date. */
export function fmtDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }): string {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? '' : dateFormat(options)(d)
}

/** A calendar day built from local year, month and day (date pickers): no time zone shift. */
export const calendarDate = (d: Date, options: Intl.DateTimeFormatOptions) => dated(d, options)

/** "29 Oct" from a YYYY-MM-DD date. */
export function shortDate(ymd: string): string {
  const d = new Date(ymd + 'T00:00:00')
  return `${d.getDate()} ${calendarDate(d, { month: 'short' })}`
}

/** "Just now", "5m", "3h", "Yesterday", "4d", then "12 Oct" (with the year if it isn't this one). */
export function timeAgo(iso: string, now = Date.now()): string {
  const t = getTranslations('mobile.time')
  const d = new Date(iso)
  const s = Math.max(0, Math.round((now - d.getTime()) / 1000))
  if (s < 60) return t('justNow')
  if (s < 3600) return t('minutes', { count: Math.floor(s / 60) })
  if (s < 86400) return t('hours', { count: Math.floor(s / 3600) })
  const days = Math.floor(s / 86400)
  if (days === 1) return t('yesterday')
  if (days < 7) return t('days', { count: days })
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return fmtDate(d, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}
