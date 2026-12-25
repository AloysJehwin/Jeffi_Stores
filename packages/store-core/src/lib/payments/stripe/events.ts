// What a store's Stripe webhook does with each event. The order is made here, through commitDraftFromCapture, as for
// every other gateway: the shopper may never come back from Stripe's page.
import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { commitDraftFromCapture, minorText, type CaptureGateway, type Store } from '@/lib/payments/capture'
import { recordCapturedPayment } from '@/lib/payments/route-settlement'
import type { StripeAccount } from './account'
import type { CheckoutSession, StripeRefund } from './client'
import { onStripeRefund } from './refund'

export type StripeOutcome = 'committed' | 'duplicate' | 'needs_action' | 'pending' | 'failed' | 'ignored'

export interface StripeEvent {
  id: string
  type: string
  livemode: boolean
  data: { object: any }
}

/** payments.payment_gateway, and the key the return page looks the order up by. */
export const STRIPE_GATEWAY = 'stripe'
/** tenant_transactions.gateway: the money went straight to the store's own Stripe account. */
export const STRIPE_LEDGER_GATEWAY = 'stripe_own'

const ourSession = (s: any): s is CheckoutSession => typeof s?.id === 'string' && s.metadata?.jeffi_kind === 'order_draft'
const intentOf = (s: CheckoutSession): string | null => (typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent as any)?.id ?? null)

function gatewayFor(session: CheckoutSession): CaptureGateway {
  return {
    gateway: STRIPE_GATEWAY,
    method: 'card',
    label: 'Stripe',
    gatewayResponse: {
      stripe_checkout_session: session.id,
      stripe_payment_intent: intentOf(session),
      livemode: !!session.livemode,
      currency: session.currency,
      amount_total: session.amount_total,
    },
    book: p =>
      recordCapturedPayment({
        tenantId: p.store?.tenantId,
        tenantSlug: p.store?.slug ?? '',
        orderRef: p.orderRef,
        orderId: p.orderId,
        paymentId: p.paymentId,
        grossInr: p.totalAmountInr,
        currency: session.currency?.toUpperCase(),
        collectedOn: 'own',
        gateway: STRIPE_LEDGER_GATEWAY,
      }).then(() => {}),
  }
}

/** A paid session becomes its order. The amount and currency are checked against the intent; a mismatch is a staff task. */
async function settle(session: CheckoutSession, store: Store): Promise<StripeOutcome> {
  if (session.payment_status === 'unpaid') return 'pending'
  const paymentId = intentOf(session) ?? session.id
  const r = await commitDraftFromCapture(
    session.id,
    { id: paymentId, amount: session.amount_total, currency: session.currency?.toUpperCase() ?? null },
    store,
    { via: 'Stripe', gw: gatewayFor(session), ignoreDraftExpiry: true }
  )
  return r.status === 'committed' ? 'committed' : r.status === 'needs_action' ? 'needs_action' : 'duplicate'
}

/** A delayed method (a bank debit) that never paid: nothing was made, so staff may reach out. */
async function failed(session: CheckoutSession): Promise<StripeOutcome> {
  const intent = await queryOne<{ id: string; user_id: string; amount_paise: number; currency: string | null }>(
    `SELECT id, user_id, amount_paise, currency FROM pending_payment_intents WHERE razorpay_order_id = $1 AND committed = false`,
    [session.id]
  )
  if (intent?.user_id) {
    createAutoTask({
      userId: intent.user_id,
      sourceKind: 'contact_failed_payment',
      sourceRefId: intent.id,
      title: `Reach out about a failed Stripe payment (${session.id})`,
      description: `Stripe reported the delayed payment of ${minorText(intent.amount_paise, intent.currency)} failed. No order was made.`,
      priority: 'medium',
      dueInDays: 1,
    }).catch(() => {})
  }
  return 'failed'
}

export async function handleStripeEvent(event: StripeEvent, ctx: { store: Store; account: StripeAccount }): Promise<StripeOutcome> {
  // A test event never touches a live store's orders, nor the other way round.
  if (!!event.livemode !== (ctx.account.mode === 'live')) return 'ignored'
  const obj = event.data?.object
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return ourSession(obj) ? settle(obj, ctx.store) : 'ignored'
    case 'checkout.session.async_payment_failed':
      return ourSession(obj) ? failed(obj) : 'ignored'
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed': {
      const r = await onStripeRefund(event.type, obj as StripeRefund, ctx.store)
      return r === 'recorded' ? 'committed' : r === 'failed' ? 'failed' : r === 'duplicate' ? 'duplicate' : 'ignored'
    }
    default:
      // checkout.session.expired made nothing and took nothing; every other type is not ours to act on.
      return 'ignored'
  }
}
