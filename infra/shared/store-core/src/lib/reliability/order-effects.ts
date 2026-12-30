import { queryMany, queryOne } from '@/lib/shared/db'
import { mayContactBuyer } from '@/lib/marketplace/buyer-contact'
import { orderCustomer } from '@/lib/orders/order-customer'
import type { OutboxEvent, OutboxHandler, OutboxHandlers, OutboxMeta } from './outbox'

// What follows a paid order, one outbox row per effect so a retry repeats only what failed. Delivery is at least
// once, so each effect checks what it already did.

export interface Settlement {
  store: { tenantId: string; slug?: string | null } | null
  paymentId: string
  totalAmountInr: number
  orderId: string
  orderRef: string
}

export interface OrderEffects {
  orderId: string
  /** The payment this is for: part of the dedupe key, so a later payment of the same order runs again. */
  ref: string
  userId?: string | null
  /** paid: confirmation, admin notice and payment mails; placed: the first two; payment: the last one. */
  mails?: 'paid' | 'placed' | 'payment' | null
  attribution?: boolean
  /** Move on to processing when that is the store's default. */
  advance?: boolean
  chat?: boolean
  /** Order number of an all-digital order whose access was granted. */
  accessGranted?: string | null
  settle?: Settlement | null
}

export function orderEffectEvents(e: OrderEffects): OutboxEvent[] {
  const event = (effect: string, payload: Record<string, unknown> = {}): OutboxEvent => ({
    topic: `order.${effect}`,
    aggregateId: e.orderId,
    dedupeKey: `order:${e.orderId}:${e.ref}:${effect}`,
    payload: { orderId: e.orderId, ...payload },
  })
  const user = e.userId ? { userId: e.userId } : null
  return [
    ...(e.mails && e.mails !== 'payment' ? [event('mail.confirmation', user ?? {}), event('mail.admin', user ?? {})] : []),
    ...(e.mails === 'paid' || e.mails === 'payment' ? [event('mail.payment', user ?? {})] : []),
    ...(user && e.attribution ? [event('attribution', user)] : []),
    ...(user && e.accessGranted ? [event('access', { ...user, orderNumber: e.accessGranted })] : []),
    ...(e.advance ? [event('advance')] : []),
    ...(e.chat ? [event('chat')] : []),
    // A flagship sale has no store share to book.
    ...(e.settle?.store ? [event('settle', { settle: e.settle })] : []),
  ]
}

/** `to` is null where nobody may be written to; without an account it is the address on the order. */
type Mail = (o: { user: any; to: string | null; name: string; order: any; items: any[] }) => Promise<{ success: boolean; error?: unknown }>

/** Sends one order mail unless email_logs shows it went out since the event was written. */
function mail(template: string, send: Mail): OutboxHandler {
  return async ({ orderId, userId }: { orderId: string; userId?: string }, meta: OutboxMeta) => {
    const sent = await queryOne(
      `SELECT 1 FROM email_logs WHERE entity_type = 'orders' AND entity_id = $1 AND template_name = $2
          AND status <> 'failed' AND sent_at >= $3 LIMIT 1`,
      [orderId, template, meta.createdAt]
    )
    if (sent) return
    const user = userId ? await queryOne<any>('SELECT * FROM users WHERE id = $1', [userId]) : null
    const order = await queryOne<any>('SELECT * FROM orders WHERE id = $1', [orderId])
    if ((userId && !user) || !order) return
    const { email, name } = orderCustomer({ ...order, users: user })
    const items = (await queryMany<any>('SELECT * FROM order_items WHERE order_id = $1', [orderId])) ?? []
    const r = await send({ user, to: mayContactBuyer(order.source) ? email : null, name, order, items })
    if (!r.success) throw r.error instanceof Error ? r.error : new Error(`${template} mail failed`)
  }
}

const mails = () => import('@/lib/email')
const NO_ADDRESS = { success: true }

export const orderEffectHandlers: OutboxHandlers = {
  'order.mail.confirmation': mail('order_confirmation', async ({ to, order, items }) =>
    to ? (await mails()).sendOrderConfirmationEmail(to, order, items) : NO_ADDRESS),
  'order.mail.admin': mail('new_order_admin', async ({ user, order, items }) => (await mails()).sendNewOrderNotification(order, items, user)),
  'order.mail.payment': mail('payment_status', async ({ to, name, order }) =>
    to
      ? (await mails()).sendPaymentStatusUpdate(to, name, order.order_number, order.id, 'paid', parseFloat(order.total_amount))
      : NO_ADDRESS),
  'order.attribution': async ({ orderId, userId }) => {
    // Each call credits one more click, so an order already credited is left alone.
    if (await queryOne('SELECT 1 FROM email_campaigns_sent WHERE conversion_order_id = $1 LIMIT 1', [orderId])) return
    await (await import('@/lib/shared/marketing')).attributeConversion(userId, orderId)
  },
  'order.access': async ({ userId, orderNumber }) => {
    await (await import('@/lib/shared/notify')).notifyAccessGranted(userId, orderNumber)
  },
  'order.advance': async ({ orderId }) => (await import('@/lib/orders/placement')).afterOrderPlaced(orderId),
  'order.chat': async ({ orderId }) => (await import('@/lib/whatsapp/paid')).afterOrderPaid(orderId),
  // Safe to repeat: the settlement ledger row is inserted before any transfer, once per payment.
  'order.settle': async ({ settle }) => (await import('@/lib/payments/capture')).routeCapturedPayment(settle),
}
