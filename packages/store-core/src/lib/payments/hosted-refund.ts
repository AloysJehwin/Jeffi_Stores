// Refund plumbing every company paid on its own page shares (Stripe, PayPal): the app's own refund moving on to its
// final status, and a refund made on the company's own pages, recorded once as an external refund.
import 'server-only'
import { fromMinorUnits } from '@jeffi/i18n'
import { query, queryOne } from '@/lib/shared/db'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { moneyCurrency, roundStoreCents } from '@/lib/orders/store-money'
import type { Store } from '@/lib/payments/capture'
import type { ExternalRefundMethod } from '@/lib/payments/external-refund'

export const parseGw = (g: unknown): Record<string, any> => (typeof g === 'string' ? JSON.parse(g) : (g as any) || {})

/** The app's own refund was recorded when it was asked for: only its status moves on; a failure is a staff task. */
export async function updateOwnRefund(r: { id: string; status: 'processed' | 'failed' | 'pending'; failureReason?: string | null }, label: string): Promise<'updated' | 'failed' | 'ignored'> {
  const row = await queryOne<{ order_id: string | null; prev: string }>(
    `UPDATE payment_refunds pr SET status = $2, updated_at = NOW(),
            processed_at = CASE WHEN $2 = 'processed' THEN COALESCE(pr.processed_at, NOW()) ELSE pr.processed_at END,
            failed_at = CASE WHEN $2 = 'failed' THEN COALESCE(pr.failed_at, NOW()) ELSE pr.failed_at END,
            failure_reason = COALESCE($3, pr.failure_reason)
      FROM (SELECT status AS prev FROM payment_refunds WHERE razorpay_refund_id = $1) old
      WHERE pr.razorpay_refund_id = $1
      RETURNING pr.order_id, old.prev`,
    [r.id, r.status, r.failureReason ?? null]
  )
  if (r.status === 'failed' && row?.order_id && row.prev !== 'failed') {
    const order = await queryOne<{ user_id: string | null; order_number: string }>(`SELECT user_id, order_number FROM orders WHERE id = $1`, [row.order_id])
    if (order?.user_id) {
      createAutoTask({
        userId: order.user_id,
        sourceKind: 'retry_failed_refund',
        sourceRefId: row.order_id,
        title: `${label} refund failed on #${order.order_number} (${r.id})`,
        description: `${label} could not refund this payment${r.failureReason ? ` (${r.failureReason})` : ''}. Refund it another way and record it as an external refund.`,
        priority: 'high',
        dueInDays: 0,
      }).catch(() => {})
    }
    return 'failed'
  }
  return row ? 'updated' : 'ignored'
}

/** A refund made on the company's own pages: recorded once, as an external refund; a full one marks the order refunded. */
export async function recordCompanyRefund(o: {
  gateway: 'stripe' | 'paypal'
  method: ExternalRefundMethod
  transactionId: string
  refundId: string
  /** In the refund's own currency's minor units. */
  amountMinor: number
  currency: string | null
  store: Store
}): Promise<'recorded' | 'duplicate' | 'ignored'> {
  const pay = await queryOne<{ id: string; order_id: string; amount: string; gateway_response: unknown; currency: string | null; order_number: string }>(
    `SELECT p.id, p.order_id, p.amount, p.gateway_response, p.currency, o.order_number
       FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.payment_gateway = $2 AND p.transaction_id = $1
      ORDER BY p.created_at LIMIT 1`,
    [o.transactionId, o.gateway]
  )
  if (!pay) return 'ignored'
  if (JSON.stringify(parseGw(pay.gateway_response)).includes(o.refundId)) return 'duplicate'

  const { recordExternalRefund, refundCapacity } = await import('@/lib/payments/refund')
  const { applyRouteRefund } = await import('@/lib/payments/route-settlement')
  const currency = moneyCurrency(o.currency ?? pay.currency)
  const amount = roundStoreCents(fromMinorUnits(o.amountMinor, currency), currency)
  const full = amount >= refundCapacity(pay)
  await recordExternalRefund({
    orderId: pay.order_id,
    amount,
    full,
    refund: { method: o.method, reference: o.refundId, note: null },
    purpose: o.method,
    orderRef: pay.order_number,
    tenantId: o.store?.tenantId ?? null,
    transactionId: o.transactionId,
  })
  // The store's own ledger row; its reader takes a hundredth of what it is given, whatever the currency.
  await applyRouteRefund({ tenantId: o.store?.tenantId, paymentId: o.transactionId, refundId: o.refundId, refundPaise: Math.round(amount * 100), orderRef: pay.order_number }).catch(() => {})
  if (full) {
    await query(`UPDATE orders SET payment_status = 'refunded', updated_at = NOW() WHERE id = $1`, [pay.order_id])
    const { queueAdsConversion } = await import('@/lib/google-ads/conversions/queue')
    await queueAdsConversion(pay.order_id).catch(() => {})
  }
  return 'recorded'
}
