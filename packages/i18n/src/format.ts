// Money, numbers, dates and lists on Intl. Never format these by hand or inside a message.
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, TIME_ZONE, intlTag } from './config'

// Money and numbers read the same in every language: Indian grouping, Latin digits.
const NUMBER_TAG = 'en-IN'

export type DateInput = Date | string | number

export type FormatterDefaults = { timeZone?: string; currency?: string }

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

export function formatMoney(amount: number, options: { currency?: string; fractionDigits?: number } = {}): string {
  return new Intl.NumberFormat(NUMBER_TAG, {
    style: 'currency',
    currency: options.currency || DEFAULT_CURRENCY,
    maximumFractionDigits: options.fractionDigits ?? 2,
  }).format(amount)
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(NUMBER_TAG, options).format(value)
}

/** 0.18 reads as 18%. */
export function formatPercent(ratio: number, maximumFractionDigits = 2): string {
  return formatNumber(ratio, { style: 'percent', maximumFractionDigits })
}

/** Empty string for a value that is not a date. */
export function formatDate(
  value: DateInput,
  locale: string = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = DATE_FORMAT,
  timeZone: string = TIME_ZONE,
): string {
  const date = toDate(value)
  return date ? new Intl.DateTimeFormat(intlTag(locale), { timeZone, ...options }).format(date) : ''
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

/** The formatters bound to one language, time zone and currency. */
export function createFormatters(locale: string, defaults: FormatterDefaults = {}) {
  const timeZone = defaults.timeZone || TIME_ZONE
  return {
    money: (amount: number, options?: { currency?: string; fractionDigits?: number }) =>
      formatMoney(amount, { currency: defaults.currency, ...options }),
    number: formatNumber,
    percent: formatPercent,
    date: (value: DateInput, options?: Intl.DateTimeFormatOptions) => formatDate(value, locale, options, timeZone),
    time: (value: DateInput) => formatDate(value, locale, TIME_FORMAT, timeZone),
    dateTime: (value: DateInput) => formatDate(value, locale, { ...DATE_FORMAT, ...TIME_FORMAT }, timeZone),
    relativeTime: (value: DateInput, now?: DateInput) => formatRelativeTime(value, locale, now),
    list: (items: readonly string[], type?: 'conjunction' | 'disjunction' | 'unit') => formatList(items, locale, type),
    plural: (count: number) => pluralCategory(count, locale),
  }
}

export type Formatters = ReturnType<typeof createFormatters>
