import { intlTag, TIME_ZONE } from '@jeffi/i18n'
import { currentLocale, getTranslations } from '../i18n'

// Money and numbers read the same in every language (Indian grouping, Latin digits); dates follow the app's language.
// Same output as createFormatters(locale), with the Intl formatters cached.
// toLocaleString builds a new Intl formatter on every call (slow on Hermes); list rows share these.
const formatter = <T>(make: () => T): T | null => {
  try {
    return typeof Intl === 'undefined' ? null : make()
  } catch {
    return null
  }
}
const INR = formatter(() => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const NUM = formatter(() => new Intl.NumberFormat('en-IN'))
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

/** "1,504.50" — the web's toLocaleString('en-IN', 2 decimals). */
export function inr(n: number | string | null | undefined): string {
  const v = Number(n ?? 0)
  return INR ? INR.format(v) : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** "1,504.5" — toLocaleString('en-IN') with its defaults. */
export function num(n: number | string | null | undefined): string {
  const v = Number(n ?? 0)
  return NUM ? NUM.format(v) : v.toLocaleString('en-IN')
}

/** A moment in time, in the app's language and Indian time (unless `options.timeZone` says otherwise). */
export function dateFormat(options: Intl.DateTimeFormatOptions): (d: Date) => string {
  return d => dated(d, { timeZone: TIME_ZONE, ...options })
}

/** `dateFormat` for one value; empty for a value that is not a date. */
export function fmtDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }): string {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? '' : dateFormat(options)(d)
}

/** A calendar day built from local year, month and day (date pickers): no time zone shift. */
export const calendarDate = (d: Date, options: Intl.DateTimeFormatOptions) => dated(d, options)

/** A cached Intl.NumberFormat('en-IN', options). */
export function numberFormat(options: Intl.NumberFormatOptions): (n: number) => string {
  const f = formatter(() => new Intl.NumberFormat('en-IN', options))
  return n => (f ? f.format(n) : n.toLocaleString('en-IN', options))
}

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
