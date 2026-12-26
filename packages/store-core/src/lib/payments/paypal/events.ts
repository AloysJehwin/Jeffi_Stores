// What a store's PayPal webhook does with each event. Approval captures (as the return page does); a completed capture
// makes the order through commitDraftFromCapture, once; a held one that fails, a reversal or a dispute is a staff task.
import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { minorText, type Store } from '@/lib/payments/capture'
import { commitPaypalCapture, settlePaypalOrder } from './capture'
import { paypalCustomId } from './checkout'
import type { PaypalAccount } from './account'
import type { PaypalCapture, PaypalOrder, PaypalRefund } from './client'

export type PaypalOutcome = 'committed' | 'duplicate' | 'needs_action' | 'pending' | 'failed' | 'ignored'

export interface PaypalEvent {
  id: string
  event_type: string
  resource_type?: string
  resource: any
}

const ours = (customId: unknown, store: Store) => typeof customId === 'string' && customId === paypalCustomId(store?.slug ?? '')
/** The capture a refund or reversal belongs to: PayPal links it as "up". */
export const captureIdOf = (r: { links?: { rel: string; href: string }[] } | null | undefined): string | null =>
  r?.links?.find(l => l.rel === 'up' && /\/captures\//.test(l.href))?.href.match(/\/captures\/([^/?#]+)/)?.[1] ?? null

const settled = (k: string): PaypalOutcome => (k === 'committed' ? 'committed' : k === 'needs_action' ? 'needs_action' : k === 'pending' ? 'pending' : k === 'declined' ? 'failed' : k === 'duplicate' ? 'duplicate' : 'ignored')

/** A held capture PayPal then refused: no order was made, so staff may reach out. */
async function heldFailed(cap: PaypalCapture): Promise<PaypalOutcome> {
  const orderId = cap.supplementary_data?.related_ids?.order_id
  if (!orderId) return 'ignored'
  const intent = await queryOne<{ id: string; user_id: string; amount_paise: number; currency: string | null }>(
    `SELECT id, user_id, amount_paise, currency FROM pending_payment_intents WHERE razorpay_order_id = $1 AND committed = false`,
    [orderId]
  )
  if (!intent?.user_id) return 'ignored'
  createAutoTask({
    userId: intent.user_id,
    sourceKind: 'contact_failed_payment',
    sourceRefId: intent.id,
    title: `Reach out about a failed PayPal payment (${orderId})`,
    description: `PayPal held, then refused, the payment of ${minorText(intent.amount_paise, intent.currency)}. No order was made.`,
    priority: 'medium',
    dueInDays: 1,
  }).catch(() => {})
  return 'failed'
}

/** Money PayPal took back (a reversal) or a dispute: someone has to answer it in PayPal. */
async function staffTask(kind: 'reversal' | 'dispute', ref: string, captureId: string | null): Promise<PaypalOutcome> {
  const order = captureId
    ? await queryOne<{ order_id: string; user_id: string | null; order_number: string }>(
        `SELECT p.order_id, o.user_id, o.order_number FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE p.payment_gateway = 'paypal' AND p.transaction_id = $1 ORDER BY p.created_at LIMIT 1`,
        [captureId]
      )
    : null
  createAutoTask({
    userId: order?.user_id ?? null,
    sourceKind: 'respond_dispute',
    sourceRefId: ref,
    orderId: order?.order_id ?? null,
    title:
      kind === 'reversal'
        ? `PayPal took back a payment${order ? ` on #${order.order_number}` : ''} (${ref})`
        : `PayPal dispute opened${order ? ` on #${order.order_number}` : ''} (${ref})`,
    description:
      kind === 'reversal'
        ? 'PayPal reversed this payment (often a chargeback). Check the case in PayPal and hold the order if it has not shipped.'
        : 'A buyer opened a dispute in PayPal. Answer it there before its deadline; the order is unchanged here.',
    priority: 'urgent',
    dueInDays: 0,
  }).catch(() => {})
  return 'needs_action'
}

export async function handlePaypalEvent(event: PaypalEvent, ctx: { store: Store; account: PaypalAccount }): Promise<PaypalOutcome> {
  const r = event.resource
  switch (event.event_type) {
    case 'CHECKOUT.ORDER.APPROVED': {
      const o = r as PaypalOrder
      if (!o?.id || !ours(o.purchase_units?.[0]?.custom_id, ctx.store)) return 'ignored'
      return settled((await settlePaypalOrder(o.id, ctx.store, ctx.account)).kind)
    }
    case 'PAYMENT.CAPTURE.COMPLETED': {
      const cap = r as PaypalCapture
      const orderId = cap?.supplementary_data?.related_ids?.order_id
      if (!cap?.id || !orderId || !ours(cap.custom_id, ctx.store)) return 'ignored'
      return settled((await commitPaypalCapture(orderId, cap, ctx.store, ctx.account)).kind)
    }
    case 'PAYMENT.CAPTURE.DECLINED':
    case 'PAYMENT.CAPTURE.DENIED':
      return ours(r?.custom_id, ctx.store) ? heldFailed(r as PaypalCapture) : 'ignored'
    case 'PAYMENT.CAPTURE.REFUNDED':
    case 'PAYMENT.REFUND.FAILED': {
      const { onPaypalRefund } = await import('./refund')
      const out = await onPaypalRefund(event.event_type, r as PaypalRefund, ctx.store)
      return out === 'recorded' ? 'committed' : out === 'failed' ? 'failed' : out === 'duplicate' ? 'duplicate' : 'ignored'
    }
    case 'PAYMENT.CAPTURE.REVERSED':
      return r?.id ? staffTask('reversal', String(r.id), captureIdOf(r)) : 'ignored'
    case 'CUSTOMER.DISPUTE.CREATED': {
      const ref = String(r?.dispute_id ?? r?.id ?? '')
      // Unconfirmed shape: the disputed capture, when PayPal names it.
      const cap = r?.disputed_transactions?.[0]?.seller_transaction_id ?? null
      return ref ? staffTask('dispute', ref, typeof cap === 'string' ? cap : null) : 'ignored'
    }
    default:
      // PAYMENT.CAPTURE.PENDING waits for COMPLETED; every other type is not ours to act on.
      return 'ignored'
  }
}
