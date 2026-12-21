// Formatting shared by the agent's ui blocks and the A2UI builders.

const INR_FORMATTER = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const QTY_FORMATTER = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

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

export function fmtINR(input: unknown, fallback = '—'): string {
  const n = parseNumber(input)
  if (n == null) return fallback
  return `₹${INR_FORMATTER.format(n)}`
}

/** 5, 2.5, 1,200 — no trailing zeros. */
export function fmtQty(input: unknown, fallback = '—'): string {
  const n = parseNumber(input)
  return n == null ? fallback : QTY_FORMATTER.format(n)
}

export const fmtPct = (n: number) => `${QTY_FORMATTER.format(n)}%`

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
  category: id => `/admin/categories/${id}/view`,
  brand: id => `/admin/brands/${id}/view`,
  campaign: kind => `/admin/campaigns/${kind}`,
  task: key => `/admin/tasks/${key}`,
}
