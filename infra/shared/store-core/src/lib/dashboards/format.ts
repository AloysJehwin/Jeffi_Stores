import { DEFAULT_CURRENCY, currencySymbol, formatMoney, numberTagFor } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { Format, NumberLook, ResultSeries } from './types'

// Number formats of widget values, the same strings the kit's money/count/pct helpers print.

/** 48.1K, 1.2L and 3.4Cr with India's grouping, 48.1K and 1.2M elsewhere; `money` puts the currency's sign before it. */
function shorten(v: number, currency: string, money: boolean, digits: number): string {
  const tag = numberTagFor(currency, 'en')
  if (currency !== DEFAULT_CURRENCY) {
    return new Intl.NumberFormat(tag, { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: digits, ...(money && { style: 'currency', currency }) }).format(v)
  }
  const a = Math.abs(v)
  const [unit, by] = a >= 1e7 ? ['Cr', 1e7] : a >= 1e5 ? ['L', 1e5] : ['K', 1e3]
  return `${v < 0 ? '-' : ''}${money ? currencySymbol(currency) : ''}${(a / by).toLocaleString(tag, { maximumFractionDigits: digits })}${unit}`
}

/** Money in whole units of the store's currency (India's when none is given); counts group like its amounts. `look`: a card's own way. */
export function formatValue(v: number | null | undefined, format: Format, currency: string = DEFAULT_CURRENCY, look?: NumberLook): string {
  if (v == null || !Number.isFinite(v)) return '-'
  const tag = numberTagFor(currency, 'en')
  const digits = look?.decimals
  if (look?.short && Math.abs(v) >= 1000 && (format === 'money' || format === 'charge' || format === 'count' || format === 'number')) {
    return shorten(v, format === 'charge' ? DEFAULT_CURRENCY : currency, format === 'money' || format === 'charge', digits ?? 1)
  }
  switch (format) {
    case 'money':
      return formatMoney(v, { currency, fractionDigits: digits ?? 0 })
    case 'charge':
      return formatPlatformMoney(v, { fractionDigits: digits ?? 0 })
    case 'pct':
      return `${(v * 100).toFixed(digits ?? 1)}%`
    case 'count':
      return Math.round(v).toLocaleString(tag)
    case 'rating':
    case 'days':
    case 'hours':
      return v.toFixed(digits ?? 1)
    default:
      return v.toLocaleString(tag, { maximumFractionDigits: digits ?? 2 })
  }
}

/** Relative change against the comparison, as the overviews show it; null when there is nothing to compare. */
export function seriesDelta(s: Pick<ResultSeries, 'total' | 'compareTotal'>): number | null {
  if (s.total == null || s.compareTotal == null || s.compareTotal === 0) return null
  return (s.total - s.compareTotal) / Math.abs(s.compareTotal)
}

/** Chart value: percentages plot as points (0-100). */
export const chartValue = (v: number | null | undefined, format: Format) => (v == null ? 0 : format === 'pct' ? v * 100 : v)

/** Chart palette; a widget may pick one by name or give its own #rrggbb. */
export const PALETTE: Record<string, string> = {
  emerald: 'rgb(16 185 129)',
  orange: 'rgb(224 123 63)',
  blue: 'rgb(59 130 246)',
  violet: 'rgb(168 85 247)',
  amber: 'rgb(234 179 8)',
  pink: 'rgb(236 72 153)',
  teal: 'rgb(20 184 166)',
  slate: 'rgb(100 116 139)',
  red: 'rgb(239 68 68)',
  indigo: 'rgb(99 102 241)',
}
export const PALETTE_KEYS = Object.keys(PALETTE)

export const colorOf = (c: string | undefined, i: number) => (c ? (PALETTE[c] ?? c) : PALETTE[PALETTE_KEYS[i % PALETTE_KEYS.length]])

/** Several values on one chart, in an order told apart also by those who see colours differently, light and dark (checked
 * with the dataviz palette check); a value's own colour wins. */
export const SERIES_COLORS = ['#2563eb', '#ea580c', '#059669', '#9333ea', '#ca8a04', '#db2777']
export const seriesColor = (own: string | undefined, i: number) => (own ? colorOf(own, i) : SERIES_COLORS[i % SERIES_COLORS.length])
