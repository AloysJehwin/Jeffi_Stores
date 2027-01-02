import { ORDER_STATUS_TRANSITIONS, PAYMENT_ALLOWED_FOR_STATUS, paymentForStatus } from '@/lib/orders/status-flow'
import { isMarketplaceSource } from '@/lib/marketplace/sources'

// What the ticked orders can do together. Each order still goes through the same route as alone, which has the last word.

export type GroupOrder = { id: string; order_number?: string; status: string; payment_status: string; source: string; marketplace_order_id?: string | null; awb_number?: string | null }
/** Why an order is left out: a key of admin.commerce.orders.group.why. */
export type Why = 'market' | 'status' | 'shipped' | 'payment' | 'batch'
export type Split = { take: GroupOrder[]; left: { order: GroupOrder; why: Why }[] }

// A cancellation or a return the customer asked for is answered on the order's page.
const TOGETHER = ['confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']
const SHIPS_FROM = ['confirmed', 'processing']

export const isMarketOrder = (o: GroupOrder) => !!o.marketplace_order_id || isMarketplaceSource(o.source)
export const nextTogether = (status: string) => (status === 'cancel_requested' ? [] : (ORDER_STATUS_TRANSITIONS[status] ?? []).filter(s => TOGETHER.includes(s)))

/** The statuses among the ticked orders that have a next step, the most frequent first. */
export function statusGroups(rows: GroupOrder[]): { status: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const o of rows) if (!isMarketOrder(o) && nextTogether(o.status).length) counts.set(o.status, (counts.get(o.status) ?? 0) + 1)
  return [...counts].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count)
}

export function splitForStatus(rows: GroupOrder[], from: string, to: string): Split {
  const out: Split = { take: [], left: [] }
  for (const order of rows) {
    const why: Why | null = isMarketOrder(order) ? 'market' : order.status !== from ? 'status' : paymentForStatus(order.payment_status, to) === null ? 'payment' : null
    if (why) out.left.push({ order, why })
    else out.take.push(order)
  }
  return out
}

export function splitForShipment(rows: GroupOrder[]): Split {
  const out: Split = { take: [], left: [] }
  for (const order of rows) {
    const why: Why | null = isMarketOrder(order) ? 'market' : order.awb_number ? 'shipped' : !SHIPS_FROM.includes(order.status) ? 'status' : null
    if (why) out.left.push({ order, why })
    else out.take.push(order)
  }
  return out
}

/** What PATCH /api/orders/[id] gets: an unchanged payment isn't sent. */
export function statusBody(order: GroupOrder, to: string) {
  const payment = paymentForStatus(order.payment_status, to)
  return { status: to, ...(payment && payment !== order.payment_status ? { payment_status: payment } : {}) }
}

export const collectsCash = (rows: GroupOrder[], to: string) => to === 'delivered' && rows.some(o => o.payment_status === 'cod_pending' && !PAYMENT_ALLOWED_FOR_STATUS[to].includes('cod_pending'))
