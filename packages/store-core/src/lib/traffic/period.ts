import { addDays, parsePeriod, previousPeriod, spanDays, type Period } from '@/lib/overview/period'
import { istDate } from '@/lib/channels/report-store'
import { INDIA_REGION } from '@/lib/region/store-region'
import type { PeriodInfo } from './types'

// Traffic report periods: days in the store's time zone (shared overview maths) plus the trend bucket and query bounds.

export type { Period }
export { previousPeriod, spanDays }

export type TrendBucket = 'day' | 'week'

/** ?from&to on the zone's days (India's unless given), defaulting to the last 30 days. */
export function trafficPeriod(from: string | null, to: string | null, now = new Date(), timeZone: string = INDIA_REGION.timeZone): Period {
  return parsePeriod(from, to, istDate(now, 0, timeZone), '30d')
}

/** Daily trend up to 60 days, weekly beyond. */
export const trendBucket = (p: Period): TrendBucket => (spanDays(p) > 60 ? 'week' : 'day')

/** The period, its comparison period and trend bucket, as every report returns them. */
export function periodInfo(p: Period): PeriodInfo {
  const prev = previousPeriod(p)
  return { from: p.from, to: p.to, prevFrom: prev.from, prevTo: prev.to, bucket: trendBucket(p) }
}

/** A zone's UTC offset at an instant ('+05:30'), from Intl's long offset ('GMT+05:30'; plain 'GMT' is UTC). */
function offsetAt(t: number, timeZone: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(new Date(t)).find(x => x.type === 'timeZoneName')?.value ?? ''
  const m = /([+-])(\d{2}):(\d{2})/.exec(name)
  return m ? `${m[1]}${m[2]}:${m[3]}` : '+00:00'
}
const offsetMinutes = (o: string) => (o[0] === '-' ? -1 : 1) * (Number(o.slice(1, 3)) * 60 + Number(o.slice(4, 6)))

/** The instant a day starts in a time zone, as a timestamptz string. */
export function dayStart(d: string, timeZone: string): string {
  const utcMidnight = Date.parse(`${d}T00:00:00Z`)
  const guess = offsetAt(utcMidnight, timeZone)
  // On a clock-change day the offset at the zone's own midnight can differ from the one at UTC midnight.
  return `${d}T00:00:00${offsetAt(utcMidnight - offsetMinutes(guess) * 60_000, timeZone)}`
}

/** Timestamptz bounds [start, end) for the period's days in a time zone. */
export function dayBounds(p: Period, timeZone: string): [string, string] {
  return [dayStart(p.from, timeZone), dayStart(addDays(p.to, 1), timeZone)]
}

/** The same on India's days, for the platform's own traffic and Showcase, which keep India's clock. */
export const istBounds = (p: Period): [string, string] => dayBounds(p, INDIA_REGION.timeZone)

/** Monday of the week containing an IST date (matches Postgres date_trunc('week')). */
export function weekStart(d: string): string {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay()
  return addDays(d, -((dow + 6) % 7))
}

/** Every bucket key in the period, oldest first. */
export function bucketKeys(p: Period, bucket: TrendBucket): string[] {
  const out: string[] = []
  const step = bucket === 'week' ? 7 : 1
  for (let d = bucket === 'week' ? weekStart(p.from) : p.from; d <= p.to; d = addDays(d, step)) out.push(d)
  return out
}

/** Rows keyed by bucket, filled with zeros for missing buckets. */
export function fillSeries<T extends { bucket: string }>(keys: string[], rows: T[], blank: (bucket: string) => T): T[] {
  const by = new Map(rows.map(r => [r.bucket, r]))
  return keys.map(k => by.get(k) ?? blank(k))
}
