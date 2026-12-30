// Formatting shared by the agent's ui blocks and the A2UI builders.
import { formatMoney, INDIA_REGION, numberTagFor, type StoreRegion } from '@jeffi/i18n'

const INR_FORMATTER = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const QTY_FORMATTER = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

export type DrawRegion = Pick<StoreRegion, 'isIndia' | 'currency' | 'timeZone'>

// The store a server turn draws blocks for. Unset is India: the browser only redraws chats kept before
// surfaces, all from Indian stores.
let drawing: { currency: string; timeZone: string; qty: Intl.NumberFormat } | null = null

/** Runs `draw` (synchronous) with amounts, quantities and dates in the region's currency and zone. */
export function drawnIn<T>(region: DrawRegion | null | undefined, draw: () => T): T {
  const before = drawing
  drawing =
    region && !region.isIndia
      ? { currency: region.currency, timeZone: region.timeZone, qty: new Intl.NumberFormat(numberTagFor(region.currency, 'en'), { maximumFractionDigits: 3 }) }
      : null
  try {
    return draw()
  } finally {
    drawing = before
  }
}

/** Whether the blocks being drawn are for a store outside India. */
export const drawnAbroad = (): boolean => drawing !== null

/** The zone and English the dates being drawn read in. */
export const drawnDates = (): { timeZone: string; tag: string } =>
  drawing ? { timeZone: drawing.timeZone, tag: 'en-GB' } : { timeZone: INDIA_REGION.timeZone, tag: numberTagFor(INDIA_REGION.currency, 'en') }

const pad2 = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0')

/** The instant on the drawn store's wall clock with its offset ('2026-11-02T16:00:00+05:30'), for formatDate to read as local. */
export function drawnClock(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: drawnDates().timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d)
  const p = Object.fromEntries(parts.map(x => [x.type, Number(x.value)]))
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second)
  const offset = Math.round((wall - Math.floor(d.getTime() / 1000) * 1000) / 60000)
  return `${new Date(wall).toISOString().slice(0, 19)}${offset < 0 ? '-' : '+'}${pad2(offset / 60)}:${pad2(offset % 60)}`
}

export function parseNumber(input: unknown): number | null {
  if (input == null) return null
  if (typeof input === 'number') return isFinite(input) ? input : null
  const cleaned = String(input)
    .replace(/[₹,\s]/g, '')
    .trim()
  if (!cleaned) return null
  const n = Number(cleaned)
  return isFinite(n) ? n : null
}

/** An amount in the currency being drawn: rupees unless drawnIn names another. */
export function fmtMoney(input: unknown, fallback = '—'): string {
  const n = parseNumber(input)
  if (n == null) return fallback
  return drawing ? formatMoney(n, { currency: drawing.currency, locale: 'en' }) : `₹${INR_FORMATTER.format(n)}`
}

/** 5, 2.5, 1,200 — no trailing zeros. */
export function fmtQty(input: unknown, fallback = '—'): string {
  const n = parseNumber(input)
  return n == null ? fallback : (drawing?.qty ?? QTY_FORMATTER).format(n)
}

export const fmtPct = (n: number) => `${(drawing?.qty ?? QTY_FORMATTER).format(n)}%`

export const humanizeKind = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '')

export const arr = <T,>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : [])

export const ENTITY_ROUTES: Record<string, (id: string) => string> = {
  product: id => `/admin/products/${id}`,
  order: id => `/admin/orders/${id}/view`,
  customer: id => `/admin/customers/${id}/view`,
  invoice: id => `/admin/invoices/${id}/view`,
  quotation: id => `/admin/quotations/${id}/view`,
  coupon: id => `/admin/coupons/${id}/view`,
  supplier: id => `/admin/suppliers/${id}/view`,
  rfq: id => `/admin/business/rfqs/${id}/view`,
  enquiry: id => `/admin/enquiries/${id}/view`,
  category: id => `/admin/categories/${id}/view`,
  brand: id => `/admin/brands/${id}/view`,
  campaign: kind => `/admin/campaigns/${kind}`,
  task: key => `/admin/tasks/${key}`,
}
