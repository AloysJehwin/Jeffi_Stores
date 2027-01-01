// Types and time-series helpers for the product analytics page.
import { createFormatters } from '@jeffi/i18n'
import type { ProductAnalytics } from '@/lib/shared/admin-product-analytics'
import { moneyText } from '@/lib/orders/store-money'
import { money, rsCompact } from '@/components/admin/kit'

export type AnalyticsData = ProductAnalytics
export type Granularity = 'daily' | 'weekly' | 'monthly'
export type TrafficRow = AnalyticsData['timeSeries'][number]
export type Referrer = AnalyticsData['referrers'][number]
export type Buyer = AnalyticsData['recentBuyers'][number]

export const RANGES = [7, 14, 30, 60, 90, 180, 365]
/** What fits beside Export on a phone. */
export const PHONE_RANGES = [7, 30, 90, 180, 365]
export const PREVIEW = 5
export const GRANULARITIES: Granularity[] = ['daily', 'weekly', 'monthly']
/** The traffic list starts with about 5 to 14 rows, whatever the period. */
export const granularityFor = (days: number): Granularity => (days <= 14 ? 'daily' : days <= 100 ? 'weekly' : 'monthly')

/** Days, weeks or months something happened in. */
export const busy = (rows: TrafficRow[]) => rows.filter(r => r.views + r.carts + r.orders > 0)

/** A whole amount in `currency`: India's rupee figure as before, other currencies in their own sign. */
export const wholeMoney = (n: number, currency?: string) => moneyText(Math.round(n), currency, { maximumFractionDigits: 0 })

/** A price: its cents only when it has some. */
export const price = (n: number | null | undefined, currency?: string) => money(n, n != null && Math.abs(n - Math.round(n)) >= 0.005 ? 2 : 0, currency)

/** A price beside a chart: short from ten thousand up. */
export const axisPrice = (n: number, currency?: string) => (n >= 10_000 ? rsCompact(n, currency) : price(n, currency))

/** Daily rows summed into weeks (Monday start) or months. */
export function aggregate(series: TrafficRow[], mode: Granularity): TrafficRow[] {
  if (mode === 'daily') return series

  const buckets = new Map<string, TrafficRow>()

  for (const r of series) {
    const d = new Date(r.date)
    let key: string

    if (mode === 'monthly') {
      key = r.date.slice(0, 7)
    } else {
      const day = (d.getUTCDay() + 6) % 7
      const mon = new Date(d)
      mon.setUTCDate(d.getUTCDate() - day)
      key = mon.toISOString().slice(0, 10)
    }

    const existing = buckets.get(key)
    if (existing) {
      existing.views += r.views
      existing.carts += r.carts
      existing.orders += r.orders
    } else {
      buckets.set(key, { date: key, views: r.views, carts: r.carts, orders: r.orders })
    }
  }

  return Array.from(buckets.values())
}

export function fmtLabel(date: string, mode: Granularity, locale = 'en'): string {
  // Day keys at UTC midnight: read in UTC, they keep their day in any store.
  const formatters = createFormatters(locale, { timeZone: 'UTC' })
  const d = new Date(date)
  if (mode === 'monthly') {
    return formatters.date(d, { month: 'short', year: 'numeric' })
  }
  const fmt = (dt: Date) => formatters.date(dt, { day: '2-digit', month: 'short' })
  if (mode === 'weekly') {
    const sun = new Date(d)
    sun.setUTCDate(d.getUTCDate() + 6)
    return `${fmt(d)} – ${fmt(sun)}`
  }
  return fmt(d)
}
