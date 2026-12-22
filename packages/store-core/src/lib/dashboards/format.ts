import type { Format, ResultSeries } from './types'

// Number formats of widget values, the same strings the kit's money/count/pct helpers print.

const inr = (digits: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: digits, minimumFractionDigits: digits })

export function formatValue(v: number | null | undefined, format: Format): string {
  if (v == null || !Number.isFinite(v)) return '-'
  switch (format) {
    case 'money':
      return inr(0).format(v)
    case 'pct':
      return `${(v * 100).toFixed(1)}%`
    case 'count':
      return Math.round(v).toLocaleString('en-IN')
    case 'rating':
      return v.toFixed(1)
    case 'days':
    case 'hours':
      return v.toFixed(1)
    default:
      return v.toLocaleString('en-IN', { maximumFractionDigits: 2 })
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
