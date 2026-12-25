// Refunds of card payments taken on a store's own Stripe account: the app's own, asked for inside refundAcrossPayments,
// and those made in Stripe's dashboard, which arrive by webhook and are recorded as external refunds.
import 'server-only'
import { createHash } from 'crypto'
import { fromMinorUnits } from '@jeffi/i18n'
import { query, queryOne } from '@/lib/shared/db'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { moneyCurrency, roundStoreCents } from '@/lib/orders/store-money'
import type { Store } from '@/lib/payments/capture'
import { stripeAccountFor } from './account'
import { createRefund, type StripeRefund } from './client'

const parseGw = (g: unknown): Record<string, any> => (typeof g === 'string' ? JSON.parse(g) : (g as any) || {})
/** payment_refunds.status for a Stripe refund status. */
export const refundStatusOf = (s: StripeRefund['status'] | undefined): 'processed' | 'failed' | 'pending' =>
  s === 'succeeded' ? 'processed' : s === 'failed' || s === 'canceled' ? 'failed' : 'pending'

/**
 * A Stripe refund, shaped like a Razorpay refund entity so the same records apply. The idempotency key repeats for a
 * retry of the same refund (same payment, same count of earlier refunds, same amount and purpose) and nothing else.
 */
export async function refundStripePayment(
  p: { id: string; transaction_id: string | null; gateway_response: unknown },
  minor: number,
  opts: { purpose: string; tenantId?: string | null }
) {
  const account = await stripeAccountFor(opts.tenantId ?? (await credentialOwnerId()))
  if (!account) throw new Error('Stripe is not connected for this store now. Refund this card payment in the Stripe dashboard; it is recorded here when Stripe reports it.')
  const gw = parseGw(p.gateway_response)
  const pi = String(gw.stripe_payment_intent ?? p.transaction_id ?? '')
  if (!pi.startsWith('pi_')) throw new Error('This card payment has no Stripe payment to refund against')
  const earlier = Array.isArray(gw.partial_refunds) ? gw.partial_refunds.length : 0
  const key = `jeffi-rf-${createHash('sha256').update(`${p.id}:${earlier}:${minor}:${opts.purpose}`).digest('hex').slice(0, 40)}`
  const r = await createRefund(account.key, { paymentIntent: pi, amountMinor: minor, metadata: { jeffi_purpose: opts.purpose } }, key)
  return { id: r.id, payment_id: p.transaction_id!, amount: minor, status: refundStatusOf(r.status), notes: { purpose: opts.purpose } }
}

/** refund.created / refund.updated / refund.failed from a store's Stripe webhook. */
export async function onStripeRefund(type: string, r: StripeRefund, store: Store): Promise<'recorded' | 'updated' | 'failed' | 'duplicate' | 'ignored'> {
  if (!r?.id || !r.payment_intent) return 'ignored'
  const status = type === 'refund.failed' ? 'failed' : refundStatusOf(r.status)

  // The app's own refund was recorded when it was asked for: only its status moves on.
  if (r.metadata?.jeffi_purpose) {
    const row = await queryOne<{ order_id: string | null; prev: string }>(
      `UPDATE payment_refunds pr SET status = $2, updated_at = NOW(),
              processed_at = CASE WHEN $2 = 'processed' THEN COALESCE(pr.processed_at, NOW()) ELSE pr.processed_at END,
              failed_at = CASE WHEN $2 = 'failed' THEN COALESCE(pr.failed_at, NOW()) ELSE pr.failed_at END,
              failure_reason = COALESCE($3, pr.failure_reason)
        FROM (SELECT status AS prev FROM payment_refunds WHERE razorpay_refund_id = $1) old
        WHERE pr.razorpay_refund_id = $1
        RETURNING pr.order_id, old.prev`,
      [r.id, status, r.failure_reason ?? null]
    )
    if (status === 'failed' && row?.order_id && row.prev !== 'failed') {
      const order = await queryOne<{ user_id: string | null; order_number: string }>(`SELECT user_id, order_number FROM orders WHERE id = $1`, [row.order_id])
      if (order?.user_id) {
        createAutoTask({
          userId: order.user_id,
          sourceKind: 'retry_failed_refund',
          sourceRefId: row.order_id,
          title: `Stripe refund failed on #${order.order_number} (${r.id})`,
          description: `Stripe could not refund this card payment${r.failure_reason ? ` (${r.failure_reason})` : ''}. Refund it another way and record it as an external refund.`,
          priority: 'high',
          dueInDays: 0,
        }).catch(() => {})
      }
      return 'failed'
    }
    return row ? 'updated' : 'ignored'
  }

  // Made in Stripe's dashboard: record it once, as an external refund, when it has not failed.
  if (status === 'failed') return 'ignored'
  const pay = await queryOne<{ id: string; order_id: string; amount: string; gateway_response: unknown; currency: string | null; order_number: string }>(
    `SELECT p.id, p.order_id, p.amount, p.gateway_response, p.currency, o.order_number
       FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.payment_gateway = 'stripe' AND p.transaction_id = $1
      ORDER BY p.created_at LIMIT 1`,
    [r.payment_intent]
  )
  if (!pay) return 'ignored'
  if (JSON.stringify(parseGw(pay.gateway_response)).includes(r.id)) return 'duplicate'

  const { recordExternalRefund, refundCapacity } = await import('@/lib/payments/refund')
  const { applyRouteRefund } = await import('@/lib/payments/route-settlement')
  const currency = moneyCurrency(r.currency ?? pay.currency)
  const amount = roundStoreCents(fromMinorUnits(r.amount, currency), currency)
  const full = amount >= refundCapacity(pay)
  await recordExternalRefund({
    orderId: pay.order_id,
    amount,
    full,
    refund: { method: 'stripe_dashboard', reference: r.id, note: null },
    purpose: 'stripe_dashboard',
    orderRef: pay.order_number,
    tenantId: store?.tenantId ?? null,
    transactionId: r.payment_intent,
  })
  // The store's own ledger row; its reader takes a hundredth of what it is given, whatever the currency.
  await applyRouteRefund({ tenantId: store?.tenantId, paymentId: r.payment_intent, refundId: r.id, refundPaise: Math.round(amount * 100), orderRef: pay.order_number }).catch(() => {})
  if (full) {
    await query(`UPDATE orders SET payment_status = 'refunded', updated_at = NOW() WHERE id = $1`, [pay.order_id])
    const { queueAdsConversion } = await import('@/lib/google-ads/conversions/queue')
    await queueAdsConversion(pay.order_id).catch(() => {})
  }
  return 'recorded'
}
