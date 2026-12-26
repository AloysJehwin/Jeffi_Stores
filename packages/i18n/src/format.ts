// Money, numbers, dates and lists on Intl. Never format these by hand or inside a message.
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, TIME_ZONE, intlTag } from './config'
import { currencyDigits, numberTagFor } from './currency'

// Plain numbers read the same in every language: Indian grouping, Latin digits. Money, and formatters bound to a
// currency, take their tag from numberTagFor instead.
const NUMBER_TAG = 'en-IN'

export type DateInput = Date | string | number

export type FormatterDefaults = { timeZone?: string; currency?: string; country?: string }

export const DATE_FORMAT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }
export const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number, number][] = [
  // unit, seconds in one, use it below this many seconds
  ['second', 1, 60],
  ['minute', 60, 3600],
  ['hour', 3600, 86400],
  ['day', 86400, 30 * 86400],
  ['month', 30 * 86400, 365 * 86400],
  ['year', 365 * 86400, Infinity],
]

function toDate(value: DateInput): Date | null {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function numberIn(tag: string, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(tag, options).format(value)
}

/** Decimals follow the currency (none for JPY, two for INR); `fractionDigits` caps them, as before. */
export function formatMoney(amount: number, options: { currency?: string; fractionDigits?: number; locale?: string } = {}): string {
  const currency = options.currency || DEFAULT_CURRENCY
  const digits = currencyDigits(currency)
  const maximumFractionDigits = options.fractionDigits ?? digits
  return numberIn(numberTagFor(currency, options.locale || DEFAULT_LOCALE), amount, {
    style: 'currency',
    currency,
    minimumFractionDigits: Math.min(digits, maximumFractionDigits),
    maximumFractionDigits,
  })
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return numberIn(NUMBER_TAG, value, options)
}

/** 0.18 reads as 18%. */
export function formatPercent(ratio: number, maximumFractionDigits = 2): string {
  return formatNumber(ratio, { style: 'percent', maximumFractionDigits })
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const showsTime = (o: Intl.DateTimeFormatOptions) =>
  !!(o.hour || o.minute || o.second || o.fractionalSecondDigits || o.dayPeriod || o.timeStyle || o.timeZoneName)

const twoDigits = new Map<string, boolean>()

/** Whether a 24-hour clock writes its hour with two digits: "07:06" in German, "7:06" in Spanish. Never with am and pm. */
function wideHour(tag: string): boolean {
  let wide = twoDigits.get(tag)
  if (wide === undefined) {
    const time = new Intl.DateTimeFormat(tag, { timeStyle: 'short', timeZone: 'UTC' })
    wide = !time.resolvedOptions().hour12 && time.formatToParts(7 * 3600_000).find(p => p.type === 'hour')?.value.length === 2
    twoDigits.set(tag, wide)
  }
  return wide
}

/** Empty string for a value that is not a date. A calendar day ('2026-12-28') is no moment: it reads the same in every zone.
 *  English is India's; with the store's `country` it is that country's. */
export function formatDate(
  value: DateInput,
  locale: string = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = DATE_FORMAT,
  timeZone: string = TIME_ZONE,
  country?: string | null,
): string {
  const date = toDate(value)
  if (!date) return ''
  const zone = typeof value === 'string' && DAY.test(value) && !showsTime(options) ? 'UTC' : timeZone
  const tag = intlTag(locale, country)
  const hour = options.hour === 'numeric' && options.minute && !options.hour12 && wideHour(tag) ? '2-digit' : options.hour
  return new Intl.DateTimeFormat(tag, { timeZone: zone, ...options, hour }).format(date)
}

/** The date format an empty field shows, in the reader's letters and order: "TT.MM.JJJJ" in German, "jj/mm/aaaa" in French.
 *  "dd/mm/yyyy" in English and where a language isn't written in Latin letters. */
export function dateHint(locale: string = DEFAULT_LOCALE): string {
  try {
    const names = new Intl.DisplayNames(intlTag(locale), { type: 'dateTimeField' })
    const hint = new Intl.DateTimeFormat(intlTag(locale), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
      .formatToParts(0)
      .map(p => (p.type === 'literal' ? p.value : names.of(p.type)![0].repeat(p.value.length)))
      .join('')
    if (/^[\x20-\u024f]+$/.test(hint)) return hint
  } catch {
    // An older browser without the names.
  }
  return 'dd/mm/yyyy'
}

export function formatRelativeTime(value: DateInput, locale: string = DEFAULT_LOCALE, now: DateInput = Date.now()): string {
  const date = toDate(value)
  const from = toDate(now)
  if (!date || !from) return ''
  const seconds = (date.getTime() - from.getTime()) / 1000
  const [unit, size] = RELATIVE_UNITS.find(([, , below]) => Math.abs(seconds) < below)!
  return new Intl.RelativeTimeFormat(intlTag(locale), { numeric: 'auto' }).format(Math.round(seconds / size), unit)
}

export function formatList(
  items: readonly string[],
  locale: string = DEFAULT_LOCALE,
  type: 'conjunction' | 'disjunction' | 'unit' = 'conjunction',
): string {
  return new Intl.ListFormat(intlTag(locale), { type }).format(items)
}

/** Only for code that must branch; text with counts uses ICU `plural` in the message. */
export function pluralCategory(count: number, locale: string = DEFAULT_LOCALE): Intl.LDMLPluralRule {
  return new Intl.PluralRules(intlTag(locale)).select(count)
}

/** The formatters bound to one language, time zone and currency, and the country whose English they write (India's without
 *  one). Numbers group like the currency's amounts. */
export function createFormatters(locale: string, defaults: FormatterDefaults = {}) {
  const { country } = defaults
  const timeZone = defaults.timeZone || TIME_ZONE
  const currency = defaults.currency || DEFAULT_CURRENCY
  const tag = numberTagFor(currency, locale)
  return {
    money: (amount: number, options?: { currency?: string; fractionDigits?: number }) =>
      formatMoney(amount, { ...options, currency: options?.currency || currency, locale }),
    number: (value: number, options?: Intl.NumberFormatOptions) => numberIn(tag, value, options),
    percent: (ratio: number, maximumFractionDigits = 2) => numberIn(tag, ratio, { style: 'percent', maximumFractionDigits }),
    date: (value: DateInput, options?: Intl.DateTimeFormatOptions) => formatDate(value, locale, options, timeZone, country),
    time: (value: DateInput) => formatDate(value, locale, TIME_FORMAT, timeZone, country),
    dateTime: (value: DateInput) => formatDate(value, locale, { ...DATE_FORMAT, ...TIME_FORMAT }, timeZone, country),
    relativeTime: (value: DateInput, now?: DateInput) => formatRelativeTime(value, locale, now),
    list: (items: readonly string[], type?: 'conjunction' | 'disjunction' | 'unit') => formatList(items, locale, type),
    plural: (count: number) => pluralCategory(count, locale),
  }
}

export type Formatters = ReturnType<typeof createFormatters>

/** A tax line's name with its rate as the reader's language writes it: "VAT 19%". */
export const taxLineName = (line: { name: string; rate: number }, locale = 'en'): string =>
  `${line.name} ${new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 3 }).format(line.rate / 100)}`

/** The IBAN a value holds, without spaces and in capitals; null when it holds none (shape, then mod 97 = 1). */
export function ibanIn(value: string | null | undefined): string | null {
  const s = (value ?? '').replace(/\s/g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return null
  let r = 0
  for (const ch of s.slice(4) + s.slice(0, 4)) for (const d of ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch) r = (r * 10 + Number(d)) % 97
  return r === 1 ? s : null
}

/** An account as the payer reads it: an IBAN in capitals in groups of four, anything else as it was typed. */
export const shownAccount = (value: string): string => ibanIn(value)?.replace(/(.{4})(?=.)/g, '$1 ') ?? value
