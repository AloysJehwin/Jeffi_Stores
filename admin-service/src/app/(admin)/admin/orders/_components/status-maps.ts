import { ORDER_STATUS, PAYMENT_STATUS, type StatusMap } from '@/components/admin/kit/status'
import type { Tone } from '@/components/admin/kit/tones'
import { MARKETPLACE_LABELS, MARKETPLACE_SOURCES } from '@/lib/marketplace/sources'

// Order statuses the kit map does not carry (return flow, cancel review, payment rows).
export const ORDER_STATUS_FULL: StatusMap = {
  ...ORDER_STATUS,
  cancel_requested: { label: 'Cancellation requested', tone: 'amber' },
  cancel_rejected: { label: 'Cancellation rejected', tone: 'muted' },
  return_requested: { label: 'Return requested', tone: 'amber' },
  return_approved: { label: 'Return approved', tone: 'blue' },
  return_received: { label: 'Return received', tone: 'blue' },
  return_rejected: { label: 'Return rejected', tone: 'red' },
  returned: { label: 'Returned', tone: 'muted' },
}

export const PAYMENT_STATUS_FULL: StatusMap = {
  ...PAYMENT_STATUS,
  completed: { label: 'Completed', tone: 'green' },
}

// A next-intl translator scoped to admin.commerce.
export type Translator = {
  (key: string, values?: Record<string, string | number>): string
  has(key: string): boolean
}

const SOURCE_BRAND: Record<string, string> = MARKETPLACE_LABELS
export const SOURCE_TONE: Record<string, Tone> = { online: 'blue', business: 'green', ...Object.fromEntries(MARKETPLACE_SOURCES.map(s => [s, 'amber' as Tone])) }
export function sourceLabel(s: string, t: Translator) {
  if (SOURCE_BRAND[s]) return SOURCE_BRAND[s]
  if (s === 'online') return t('orders.source.online')
  if (s === 'business') return t('orders.source.business')
  if (s === 'cash_sale') return t('orders.source.cashSale')
  return t('orders.source.offline')
}
export const sourceTone = (s: string): Tone => SOURCE_TONE[s] ?? 'muted'

export const inr = (v: unknown) =>
  `Rs. ${Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Marketplace order stock state (marketplace_orders.stock_state).
export const STOCK_STATE: StatusMap = {
  none: { label: 'No stock taken', tone: 'muted' },
  deducted: { label: 'Stock deducted', tone: 'green' },
  restored: { label: 'Stock restored', tone: 'blue' },
  short: { label: 'Short on stock', tone: 'red' },
  unmatched: { label: 'SKU not matched', tone: 'amber' },
}

// Statuses are snake_case in the DB, catalog keys camelCase.
function translated(map: StatusMap, prefix: string, t: Translator): StatusMap {
  return Object.fromEntries(
    Object.entries(map).map(([status, v]) => {
      const key = `${prefix}.${status.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}`
      return [status, { ...v, label: t.has(key) ? t(key) : v.label }]
    }),
  )
}

// i18n-keys: admin.commerce.orders.status.*
export const orderStatusMap = (t: Translator) => translated(ORDER_STATUS_FULL, 'orders.status', t)
// i18n-keys: admin.commerce.orders.paymentStatus.*
export const paymentStatusMap = (t: Translator) => translated(PAYMENT_STATUS_FULL, 'orders.paymentStatus', t)
// i18n-keys: admin.commerce.orders.stockState.*
export const stockStateMap = (t: Translator) => translated(STOCK_STATE, 'orders.stockState', t)
