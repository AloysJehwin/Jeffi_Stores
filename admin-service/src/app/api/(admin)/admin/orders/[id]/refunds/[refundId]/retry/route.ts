import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveRequestTenant, withTransaction } from '@/lib/shared/db'
import { getRazorpayForPayment } from '@/lib/payments/razorpay'
import { applyRouteRefund, applyRouteRefundFailed } from '@/lib/payments/route-settlement'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { toMinorUnits } from '@jeffi/i18n'
import { moneyCurrency, orderCurrencySql } from '@/lib/orders/store-money'

export const dynamic = 'force-dynamic'

/** On the store's own Stripe or PayPal account. The purpose names the failed refund and how often it was retried: both
 *  repeat their answer to a request they know, so every retry has to be a new one. */
async function refundHosted(failed: any, minor: number, retries: number, tenantId?: string | null) {
  const payment = { id: failed.payment_id, transaction_id: failed.transaction_id, gateway_response: failed.gateway_response, currency: failed.payment_currency }
  const opts = { purpose: `${failed.purpose || 'refund'}:retry:${failed.razorpay_refund_id}:${retries + 1}`, tenantId }
  return failed.payment_gateway === 'stripe'
    ? (await import('@/lib/payments/stripe/refund')).refundStripePayment(payment, minor, opts)
    : (await import('@/lib/payments/paypal/refund')).refundPaypalPayment(payment, minor, opts)
}

// POST — refund again what a failed refund could not return. The failed row is locked while Razorpay is
// asked, so a double click can't refund twice.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; refundId: string }> }) {
  const { id: orderId, refundId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const mpRefusal = await marketplaceRefusalFor(orderId, 'refund')
  if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })

  try {
    const tenant = await resolveRequestTenant()
    const out = await withTransaction(async client => {
      const failed = (
        await client.query(
          `SELECT r.id, r.razorpay_refund_id, r.razorpay_payment_id, r.payment_id, r.amount, r.purpose, o.order_number, o.currency,
                  p.payment_gateway, p.transaction_id, p.gateway_response, p.currency AS payment_currency
             FROM payment_refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN payments p ON p.id = r.payment_id
            WHERE r.id = $1 AND r.order_id = $2 AND r.status = 'failed'
            FOR UPDATE OF r`,
          [refundId, orderId]
        )
      ).rows[0]
      if (!failed) return { error: 'Only a failed refund can be retried.', status: 404 }
      const retries: { status: string }[] = (await client.query(`SELECT status FROM payment_refunds WHERE retry_of = $1`, [failed.id])).rows
      if (retries.some(r => r.status !== 'failed')) return { error: 'This refund was already retried.', status: 409 }

      // Through the gateway that took the payment: Stripe or PayPal abroad, else Razorpay.
      const hosted = failed.payment_gateway === 'stripe' || failed.payment_gateway === 'paypal'
      // At the minor unit of the order's own currency (whole yen for JPY).
      const paise = toMinorUnits(Number(failed.amount), moneyCurrency(hosted ? failed.payment_currency : failed.currency))
      const refund: any = hosted
        ? await refundHosted(failed, paise, retries.length, tenant?.tenantId)
        : await (await getRazorpayForPayment({ tenantId: tenant?.tenantId, paymentId: failed.razorpay_payment_id })).payments.refund(failed.razorpay_payment_id, {
            amount: paise,
            notes: { purpose: failed.purpose || 'refund', retry_of: failed.razorpay_refund_id },
          })
      await client.query(
        `INSERT INTO payment_refunds (razorpay_refund_id, razorpay_payment_id, payment_id, order_id, amount, status, speed_requested, purpose, initiated_by, retry_of, currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'retry', $9, ${orderCurrencySql('$4')})
         ON CONFLICT (razorpay_refund_id) DO NOTHING`,
        [refund.id, failed.razorpay_payment_id, failed.payment_id, orderId, Number(failed.amount), hosted || refund.status === 'processed' ? refund.status : 'pending', refund.speed_requested ?? null, failed.purpose, failed.id]
      )
      return { refund, paise, failed, hosted }
    })
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status })
    if (out.hosted && out.refund.status === 'failed') {
      return NextResponse.json({ error: 'The refund failed again. Pay the customer another way and record it as a refund made outside the app.' }, { status: 502 })
    }

    const booking = {
      tenantId: tenant?.tenantId,
      paymentId: out.failed.razorpay_payment_id,
      // The ledger reads a hundredth of this; Stripe and PayPal also take yen.
      refundPaise: out.hosted ? Math.round(Number(out.failed.amount) * 100) : out.paise,
      orderRef: out.failed.order_number,
    }
    // The failed refund's booking was undone; this one books against the reversal already made. A failed Stripe or
    // PayPal refund is still booked, so it is undone here.
    if (out.hosted) await applyRouteRefundFailed({ ...booking, refundId: out.failed.razorpay_refund_id }).catch(() => {})
    await applyRouteRefund({ ...booking, refundId: out.refund.id }).catch(() => {})
    return NextResponse.json({ success: true, refundId: out.refund.id, status: out.refund.status })
  } catch (err: any) {
    return NextResponse.json({ error: err?.error?.description || err?.message || 'Refund failed' }, { status: 500 })
  }
}
