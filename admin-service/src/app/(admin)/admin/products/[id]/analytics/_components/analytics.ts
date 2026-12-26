// Types and time-series helpers for the product analytics page.
import { createFormatters } from '@jeffi/i18n'
import { moneyText } from '@/lib/orders/store-money'

export interface AnalyticsData {
  product: {
    id: string
    name: string
    sku: string
    slug: string
    brandName: string | null
    stock: number
    basePrice: number
  }
  days: number
  totals: {
    views: number
    uniqueViewers: number
    cartAdds: number
    orders: number
    revenue: number
    quantitySold: number
    conversionRate: number
    cartConversionRate: number
    revenuePerView: number
    activeCarts: number
  }
  timeSeries: TrafficRow[]
  referrers: Referrer[]
  recentBuyers: Buyer[]
  variantBreakdown: VariantSales[]
}

export type Granularity = 'daily' | 'weekly' | 'monthly'
export type TrafficRow = { date: string; views: number; carts: number; orders: number }
export type Referrer = { referrer: string; sessions: number }
export type Buyer = { orderNumber: string; createdAt: string; quantity: number; total: number; customerName: string }
export type VariantSales = { variantName: string | null; orders: number; quantity: number; revenue: number }

export const RANGES = [7, 14, 30, 60, 90]
export const PREVIEW = 5
export const GRANULARITIES: Granularity[] = ['daily', 'weekly', 'monthly']

/** A whole amount in `currency`: India's rupee figure as before, other currencies in their own sign. */
export const wholeMoney = (n: number, currency?: string) => moneyText(Math.round(n), currency, { maximumFractionDigits: 0 })

/** Daily rows summed into weeks (Monday start) or months. */
export function aggregate(series: TrafficRow[], mode: Granularity): TrafficRow[] {
  if (mode === 'daily') return series

  const buckets = new Map<string, TrafficRow>()

  for (const r of series) {
    const d = new Date(r.date)
    let key: string

    if (mode === 'monthly') {
      key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    } else {
      const day = d.getDay() === 0 ? 6 : d.getDay() - 1
      const mon = new Date(d)
      mon.setDate(d.getDate() - day)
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
    sun.setDate(d.getDate() + 6)
    return `${fmt(d)} – ${fmt(sun)}`
  }
  return fmt(d)
}
