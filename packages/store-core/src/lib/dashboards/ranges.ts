// Date maths for widgets: a range spec to the store's days, the comparison span, and the bucket starts a time
// chart shows (the same steps Postgres date_trunc makes, so rows line up with them).

import { addDays, istToday, parsePeriod, presetRange, previousPeriod, spanDays, type Period } from '@/lib/overview/period'
import type { Compare, Grain, RangePreset, RangeSpec } from './types'

export const RANGE_PRESETS: RangePreset[] = ['today', 'yesterday', '7d', '30d', 'month', 'last_month', '90d', 'quarter', 'fy', '12m']

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** `today` and `fyStartMonth` are the store's (India's when not given). */
export function presetPeriod(p: RangePreset, today = istToday(), fyStartMonth?: number): Period {
  const y = +today.slice(0, 4)
  const m = +today.slice(5, 7)
  if (p === 'quarter') return { from: ymd(y, Math.floor((m - 1) / 3) * 3 + 1, 1), to: today }
  if (p === '12m') return { from: addDays(today, -364), to: today }
  return presetRange(p, today, fyStartMonth)
}

/** The range a widget shows: its own, or the page's when it follows the page. */
export function resolveRange(spec: RangeSpec | undefined, page: Period | null | undefined, today = istToday(), fyStartMonth?: number): Period {
  if (!spec || spec.kind === 'page') return page ? parsePeriod(page.from, page.to, today) : presetPeriod('30d', today)
  if (spec.kind === 'preset') return presetPeriod(spec.preset, today, fyStartMonth)
  return parsePeriod(spec.from, spec.to, today)
}

/** The span a comparison shows: the equal span just before, or the same days a year earlier. */
export function comparePeriod(p: Period, compare: Compare | undefined): Period | null {
  if (!compare || compare === 'none') return null
  if (compare === 'previous') return previousPeriod(p)
  const back = (d: string) => {
    const y = +d.slice(0, 4) - 1
    const m = +d.slice(5, 7)
    const day = Math.min(+d.slice(8, 10), new Date(Date.UTC(y, m, 0)).getUTCDate())
    return ymd(y, m, day)
  }
  return { from: back(p.from), to: back(p.to) }
}

type Step = Exclude<Grain, 'auto' | 'weekday' | 'hour_of_day' | 'weekday_hour'>

/** 'auto' picks the grain the overviews use: daily up to 45 days, weekly up to 200, then monthly. A grain
 * that would make too many buckets moves up a step. */
export function effectiveGrain(g: Grain | undefined, p: Period, maxBuckets = 400): Exclude<Grain, 'auto'> {
  const n = spanDays(p)
  if (!g || g === 'auto') return n <= 2 ? 'hour' : n <= 45 ? 'day' : n <= 200 ? 'week' : 'month'
  if (g === 'weekday' || g === 'hour_of_day' || g === 'weekday_hour') return g
  const order: Step[] = ['hour', 'day', 'week', 'month', 'quarter', 'year']
  const per: Record<Step, number> = { hour: 1 / 24, day: 1, week: 7, month: 30, quarter: 91, year: 365 }
  let i = order.indexOf(g)
  while (i < order.length - 1 && n / per[order[i]] > maxBuckets) i++
  return order[i]
}

const mondayOf = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`)
  const dow = (t.getUTCDay() + 6) % 7
  return addDays(d, -dow)
}

/** Bucket start keys across the range, as the SQL bucket expression prints them. */
export function bucketKeys(p: Period, grain: Exclude<Grain, 'auto'>): string[] {
  if (grain === 'weekday') return ['1', '2', '3', '4', '5', '6', '7']
  if (grain === 'hour_of_day') return Array.from({ length: 24 }, (_, h) => String(h))
  if (grain === 'weekday_hour') return Array.from({ length: 168 }, (_, i) => `${Math.floor(i / 24) + 1}-${i % 24}`)
  const out: string[] = []
  if (grain === 'hour') {
    for (let d = p.from; d <= p.to; d = addDays(d, 1)) for (let h = 0; h < 24; h++) out.push(`${d}T${pad(h)}:00`)
    return out
  }
  if (grain === 'day') {
    for (let d = p.from; d <= p.to; d = addDays(d, 1)) out.push(d)
    return out
  }
  if (grain === 'week') {
    for (let d = mondayOf(p.from); d <= p.to; d = addDays(d, 7)) out.push(d)
    return out
  }
  const months = grain === 'month' ? 1 : grain === 'quarter' ? 3 : 12
  let y = +p.from.slice(0, 4)
  let m = +p.from.slice(5, 7)
  if (grain === 'quarter') m = Math.floor((m - 1) / 3) * 3 + 1
  if (grain === 'year') m = 1
  for (let k = ymd(y, m, 1); k <= p.to; ) {
    out.push(k)
    m += months
    while (m > 12) {
      m -= 12
      y += 1
    }
    k = ymd(y, m, 1)
  }
  return out
}
