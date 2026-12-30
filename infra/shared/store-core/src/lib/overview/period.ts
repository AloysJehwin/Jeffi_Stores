// Shared period maths for every admin overview. Dates are the store's business days as YYYY-MM-DD (India's
// when no zone is passed); the comparison period is the equal-length span that ends the day before the current one starts.
import { TIME_ZONE, zonedToday } from '@jeffi/i18n'
import { INDIA_REGION } from '@/lib/region/store-region'

export type PeriodPreset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'last_month' | '90d' | 'fy'

export interface Period {
  from: string
  to: string
}

export const PERIOD_PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: '90d', label: '90 days' },
  { id: 'fy', label: 'This FY' },
]

const DAY = 86_400_000
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const MAX_SPAN_DAYS = 400

const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
const fmt = (t: number) => new Date(t).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => fmt(toUtc(d) + n * DAY)
export const spanDays = (p: Period) => Math.round((toUtc(p.to) - toUtc(p.from)) / DAY) + 1

/** Today in the store's zone (India's when none is given), as YYYY-MM-DD. */
export const istToday = (now = new Date(), timeZone: string = TIME_ZONE) => zonedToday(timeZone, now)

export function isDate(v: string | null | undefined): v is string {
  return !!v && DATE_RE.test(v) && fmt(toUtc(v)) === v
}

/** `fyStartMonth` is the store's financial year (April, India's, when not given). */
export function presetRange(id: PeriodPreset, today = istToday(), fyStartMonth = INDIA_REGION.fyStartMonth): Period {
  const y = +today.slice(0, 4)
  const m = +today.slice(5, 7)
  switch (id) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday': {
      const d = addDays(today, -1)
      return { from: d, to: d }
    }
    case '7d':
      return { from: addDays(today, -6), to: today }
    case '90d':
      return { from: addDays(today, -89), to: today }
    case 'month':
      return { from: today.slice(0, 8) + '01', to: today }
    case 'last_month':
      return { from: fmt(Date.UTC(y, m - 2, 1)), to: fmt(Date.UTC(y, m - 1, 0)) }
    case 'fy':
      return { from: `${m >= fyStartMonth ? y : y - 1}-${String(fyStartMonth).padStart(2, '0')}-01`, to: today }
    default:
      return { from: addDays(today, -29), to: today }
  }
}

/** The financial year `day` falls in, to its last day. */
export function financialYear(day = istToday(), fyStartMonth = INDIA_REGION.fyStartMonth): Period {
  const { from } = presetRange('fy', day, fyStartMonth)
  return { from, to: fmt(Date.UTC(+from.slice(0, 4) + 1, fyStartMonth - 1, 0)) }
}

export function matchPreset(p: Period, today = istToday(), fyStartMonth?: number): PeriodPreset | null {
  return PERIOD_PRESETS.find(x => {
    const r = presetRange(x.id, today, fyStartMonth)
    return r.from === p.from && r.to === p.to
  })?.id ?? null
}

export function previousPeriod(p: Period): Period {
  const n = spanDays(p)
  return { from: addDays(p.from, -n), to: addDays(p.from, -1) }
}

/** Valid ?from&to, else the default preset. `to` is clamped to today and the span to MAX_SPAN_DAYS. */
export function parsePeriod(from: string | null | undefined, to: string | null | undefined, today = istToday(), fallback: PeriodPreset = '30d', fyStartMonth?: number): Period {
  if (!isDate(from) || !isDate(to) || from > to) return presetRange(fallback, today, fyStartMonth)
  const end = to > today ? today : to
  if (from > end) return presetRange(fallback, today, fyStartMonth)
  const p = { from, to: end }
  return spanDays(p) > MAX_SPAN_DAYS ? { from: addDays(end, -(MAX_SPAN_DAYS - 1)), to: end } : p
}

export type Bucket = 'day' | 'week' | 'month'

/** Chart granularity: daily up to 45 days, weekly up to 200, then monthly. */
export function bucketFor(p: Period): Bucket {
  const n = spanDays(p)
  return n <= 45 ? 'day' : n <= 200 ? 'week' : 'month'
}

/** SQL for a timestamptz column inside the period as the store's days: `${col} >= $a AND ${col} < $b`,
 * with the bound values. Use the returned params at positions start..start+1. `zone` is a SQL expression. */
export function storeRangeSql(col: string, p: Period, start: number, zone = '(SELECT public.store_tz())'): { sql: string; params: string[] } {
  return {
    sql: `${col} >= ($${start}::date)::timestamp AT TIME ZONE ${zone} AND ${col} < ($${start + 1}::date + 1)::timestamp AT TIME ZONE ${zone}`,
    params: [p.from, p.to],
  }
}

/** The same in India's days, for the controller's outreach KPIs (the platform keeps India's clock). */
export const istRangeSql = (col: string, p: Period, start: number) => storeRangeSql(col, p, start, `'${TIME_ZONE}'`)

/** Relative change, null when the base is zero. */
export const delta = (cur: number | null | undefined, prev: number | null | undefined) =>
  cur == null || prev == null || !prev ? null : (cur - prev) / Math.abs(prev)

/** Safe ratio, null when the denominator is zero. */
export const ratio = (a: number | null | undefined, b: number | null | undefined) => (a == null || !b ? null : a / b)
