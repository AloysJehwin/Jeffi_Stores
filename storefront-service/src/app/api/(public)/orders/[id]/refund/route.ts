import { NextRequest, NextResponse } from 'next/server'
import { queryOne, queryMany, query, withTransaction, resolveRequestTenant } from '@/lib/shared/db'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getRazorpayForPayment, isRazorpayEnabled } from '@/lib/payments/razorpay'
import { applyRouteRefund } from '@/lib/payments/route-settlement'
import { sendPaymentStatusUpdate } from '@/lib/email'
import { logActivity } from '@/lib/shared/activity'
import { getReturnRequest } from '@/lib/queries'
import { computeRefundableAmount, externalRefundCeiling, recordExternalRefund, refundAcrossPayments, refundCapacity } from '@/lib/payments/refund'
import { stripeRefundsOn } from '@/lib/payments/stripe/account'
import { paypalRefundsOn } from '@/lib/payments/paypal/account'
import { RAZORPAY_ONLY_METHODS, externalRefundLabel, parseExternalRefund } from '@/lib/payments/external-refund'
import { recordRefund } from '@/lib/payments/refund-records'
import { revokeOrderEntitlements } from '@/lib/orders/entitlements'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { signedAmount } from '@/components/visitor/prices'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await requireAdminScope(request, 'orders:write')
    if (admin instanceof NextResponse) return admin

    const orderId = id
    const mpRefusal = await marketplaceRefusalFor(orderId, 'refund')
    if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })

    const order = await queryOne(
      `
      SELECT o.id, o.order_number, o.status, o.payment_status, o.total_amount, o.currency,
        o.customer_name, o.customer_email, o.user_id, o.original_order_id, o.gclid, o.gbraid, o.wbraid,
        json_build_object('email', u.email, 'first_name', u.first_name, 'last_name', u.last_name) AS users
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      WHERE o.id = $1
    `,
      [orderId]
    )

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))
    // Why the refund was made; kept in the admin audit log (the admin agent always sends one).
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : ''
    if (body?.external) return await refundExternally(order, body, admin.adminId, reason)

    if (order.status !== 'cancelled' && order.status !== 'returned') {
      return NextResponse.json(
        { error: 'Refund can only be initiated for cancelled or returned orders.' },
        { status: 400 }
      )
    }

    if (order.payment_status !== 'paid') {
      return NextResponse.json({ error: 'Order has not been paid or has already been refunded.' }, { status: 400 })
    }

    // A card on the store's own Stripe account refunds through its API (refundAcrossPayments), not Razorpay.
    if (await stripeRefundsOn()) {
      const card = await queryOne(
        `SELECT id FROM payments WHERE order_id = $1 AND payment_gateway = 'stripe' AND status = 'completed' AND transaction_id IS NOT NULL LIMIT 1`,
        [order.original_order_id || orderId]
      )
      if (card) return await refundByStripe(order, admin.adminId, reason)
    }
    // A payment on the store's own PayPal account, the same way through PayPal.
    if (await paypalRefundsOn()) {
      const pp = await queryOne(
        `SELECT id FROM payments WHERE order_id = $1 AND payment_gateway = 'paypal' AND status = 'completed' AND transaction_id IS NOT NULL LIMIT 1`,
        [order.original_order_id || orderId]
      )
      if (pp) return await refundByStripe(order, admin.adminId, reason, 'paypal')
    }

    if (!(await isRazorpayEnabled())) {
      return NextResponse.json({ error: 'Payment gateway is not configured.' }, { status: 400 })
    }

    const paymentOrderId = order.original_order_id || orderId

    // Refund EVERY completed Razorpay payment on the order — the initial charge
    // AND any later top-ups (e.g. a variant-change collection). A single LIMIT 1
    // refund would leave top-ups un-refunded.
    const paymentRecords = await queryMany<any>(
      `SELECT id, transaction_id, amount, gateway_response, gateway_account FROM payments
       WHERE order_id = $1 AND payment_gateway = 'razorpay' AND status = 'completed'`,
      [paymentOrderId]
    )

    const refundable = (paymentRecords || []).filter((p: any) => p.transaction_id)
    if (refundable.length === 0) {
      return NextResponse.json({ error: 'No Razorpay payment record found for this order.' }, { status: 400 })
    }

    const returnRequest = order.status === 'returned' ? await getReturnRequest(orderId).catch(() => null) : null
    const capturedTotal = refundable.reduce((s: number, p: any) => s + refundCapacity(p), 0)
    const targetRefund = Math.min(capturedTotal, await computeRefundableAmount(order, returnRequest))

    if (!(targetRefund > 0)) {
      return NextResponse.json({ error: 'Nothing to refund after the return standard charge.' }, { status: 400 })
    }

    // Refund from the SAME account that collected each payment (payments.gateway_account, else the ledger's
    // gateway), not the store's current mode: a refund on the wrong account would fail.
    // applyRouteRefund decides own-vs-platform ledger effects itself.
    const tenant = await resolveRequestTenant()
    const refundIds: string[] = []
    let totalRefunded = 0
    let remaining = targetRefund
    for (const paymentRecord of refundable) {
      if (remaining <= 0) break
      const captured = refundCapacity(paymentRecord)
      const thisRefund = Math.min(captured, remaining)
      if (!(thisRefund > 0)) continue
      const amountInPaise = Math.round(thisRefund * 100)
      const razorpay = await getRazorpayForPayment({ tenantId: tenant?.tenantId, paymentId: paymentRecord.transaction_id, account: paymentRecord.gateway_account })
      const refund = await razorpay.payments.refund(paymentRecord.transaction_id, { amount: amountInPaise })
      refundIds.push(refund.id)
      recordRefund({ refund, paymentRowId: paymentRecord.id, orderId: paymentOrderId, purpose: 'refund' }).catch(() => {})
      totalRefunded += thisRefund
      remaining = Math.round((remaining - thisRefund) * 100) / 100

      // Account for the refund in the control-plane ledger. For platform-keys tenants this also
      // claws back the tenant's share of the Route transfer proportionally (commission + fee) and
      // records any unrecovered amount as tenant debt for retry-reversals to top up later. For
      // own-account tenants the platform never held the money, so only refunded_amount/status move.
      // Never throws and never blocks the buyer's refund; the refund id makes it idempotent.
      let transferReversal: unknown = null
      const outcome = await applyRouteRefund({
        tenantId: tenant?.tenantId,
        paymentId: paymentRecord.transaction_id,
        refundId: refund.id,
        refundPaise: amountInPaise,
        orderRef: order.order_number,
      })
      if (outcome.reversedPaise > 0 || outcome.unrecoveredPaise > 0) {
        transferReversal = outcome
      }
      if (outcome.unrecoveredPaise > 0) {
        console.error(
          `[refund] transfer reversal INCOMPLETE order=${orderId} payment=${paymentRecord.transaction_id} ` +
            `unrecoveredPaise=${outcome.unrecoveredPaise}`
        )
      }

      const existingResponse =
        typeof paymentRecord.gateway_response === 'string'
          ? JSON.parse(paymentRecord.gateway_response)
          : paymentRecord.gateway_response || {}

      await query(`UPDATE payments SET status = 'refunded', gateway_response = $1, updated_at = NOW() WHERE id = $2`, [
        JSON.stringify({ ...existingResponse, refund, ...(transferReversal ? { transferReversal } : {}) }),
        paymentRecord.id,
      ])
    }

    await markOrderRefunded(order, {
      amount: totalRefunded,
      revoke: order.status === 'cancelled',
      notify: true,
      actorId: admin.adminId,
      summary: `Refund issued for #${order.order_number} (${signedAmount(totalRefunded, order.currency)}${refundIds.length > 1 ? `, ${refundIds.length} payments` : ''})`,
      metadata: { refundIds },
      reason,
    })

    return NextResponse.json({ success: true, refundIds, totalRefunded })
  } catch (err: any) {
    const { id } = await params
    // Razorpay refusing (low balance, already refunded, amount too high) is its 4xx with a reason the admin can act on.
    const rzp = err?.error?.description ? { status: Number(err.statusCode) || 0, code: err.error.code, reason: err.error.reason } : null
    // "Access is forbidden" (403) on the refunds API: Razorpay hasn't enabled refunds by API on this account; the
    // same key still reads payments, and the dashboard can refund.
    const apiRefundsOff = rzp && /access (is )?(forbidden|denied)/i.test(err.error.description)
    const message = apiRefundsOff
      ? 'Razorpay hasn’t enabled refunds through the API on this account yet. Refund from the Razorpay dashboard and mark it refunded here, and ask Razorpay support to enable API refunds.'
      : rzp
        ? `Razorpay refused the refund: ${err.error.description}`
        : err?.message || 'Failed to initiate refund'
    console.error('[refund] failed', { orderId: id, ...rzp, message })
    return NextResponse.json({ error: message, ...(rzp?.code ? { code: rzp.code } : {}) }, { status: rzp && rzp.status >= 400 && rzp.status < 500 ? 400 : 500 })
  }
}

// The whole refundable amount back to the card (or PayPal), across the order's payments there; a refusal is the caller's catch.
async function refundByStripe(order: any, adminId: string, reason: string, gateway: 'stripe' | 'paypal' = 'stripe') {
  const paymentOrderId = order.original_order_id || order.id
  const returnRequest = order.status === 'returned' ? await getReturnRequest(order.id).catch(() => null) : null
  const ceiling = (await externalRefundCeiling(paymentOrderId)) ?? 0
  const target = Math.min(ceiling, await computeRefundableAmount(order, returnRequest))
  if (!(target > 0)) return NextResponse.json({ error: 'Nothing to refund after the return standard charge.' }, { status: 400 })
  const tenant = await resolveRequestTenant()
  const { refunded, refunds } = await refundAcrossPayments({ orderId: paymentOrderId, amount: target, orderRef: order.order_number, purpose: 'refund', tenantId: tenant?.tenantId })
  const refundIds = refunds.map(r => r.id)
  await query(
    `UPDATE payments SET status = 'refunded', updated_at = NOW() WHERE order_id = $1 AND payment_gateway = '${gateway}' AND transaction_id = ANY($2::text[])`,
    [paymentOrderId, refunds.map(r => r.paymentId)]
  )
  await markOrderRefunded(order, {
    amount: refunded,
    revoke: order.status === 'cancelled',
    notify: true,
    actorId: adminId,
    summary: `Refund issued for #${order.order_number} (${signedAmount(refunded, order.currency)}${refundIds.length > 1 ? `, ${refundIds.length} payments` : ''})`,
    metadata: { refundIds },
    reason,
  })
  return NextResponse.json({ success: true, refundIds, totalRefunded: refunded })
}

// The refund already reached the customer another way (a Razorpay dispute or dashboard refund, bank
// transfer, cash…): record it and settle the order without calling Razorpay. Any paid order qualifies,
// so a chargeback on a delivered order can be recorded too.
async function refundExternally(order: any, body: any, adminId: string, reason: string) {
  const refund = parseExternalRefund(body.external)
  if (typeof refund === 'string') return NextResponse.json({ error: refund }, { status: 400 })
  if (order.payment_status !== 'paid' && order.payment_status !== 'cod_collected') {
    return NextResponse.json({ error: 'Only a paid order can be marked refunded.' }, { status: 400 })
  }

  const paymentOrderId = order.original_order_id || order.id
  const paid = await externalRefundCeiling(paymentOrderId)
  if (paid === null && RAZORPAY_ONLY_METHODS.includes(refund.method)) {
    return NextResponse.json({ error: 'This order has no Razorpay payment to refund.' }, { status: 400 })
  }
  const ceiling = paid ?? Number(order.total_amount)
  const isReturnOrCancel = order.status === 'returned' || order.status === 'cancelled'
  const returnRequest = order.status === 'returned' ? await getReturnRequest(order.id).catch(() => null) : null
  const suggested = isReturnOrCancel ? await computeRefundableAmount(order, returnRequest) : Number(order.total_amount)
  const amount = Math.round(Number(body.amount ?? Math.min(ceiling, suggested)) * 100) / 100
  if (!(amount > 0)) return NextResponse.json({ error: 'Enter the amount that was refunded.' }, { status: 400 })
  if (amount > ceiling + 0.01) {
    return NextResponse.json({ error: `At most ${signedAmount(ceiling, order.currency, 2)} was paid on this order.` }, { status: 400 })
  }

  // Claim first so a double click can't record it twice; a failed write releases the claim.
  const claimed = await queryOne(
    `UPDATE orders SET payment_status = 'refunded', updated_at = NOW() WHERE id = $1 AND payment_status = $2 RETURNING id`,
    [order.id, order.payment_status]
  )
  if (!claimed) return NextResponse.json({ error: 'This order was already marked refunded.' }, { status: 409 })
  const tenant = await resolveRequestTenant()
  try {
    // Part of what was paid is booked as a partial refund, at its amount. The order's payments still close, as they
    // always did, so the rest is no more refundable than before and a gateway's notice of this refund changes nothing.
    await recordExternalRefund({
      orderId: paymentOrderId,
      amount,
      full: amount >= ceiling - 0.01,
      refund,
      purpose: 'order_refund',
      orderRef: order.order_number,
      actorId: adminId,
      tenantId: tenant?.tenantId,
    })
    await query(`UPDATE payments SET status = 'refunded', updated_at = NOW() WHERE order_id = $1 AND status = 'completed'`, [paymentOrderId])
  } catch (e) {
    await query(`UPDATE orders SET payment_status = $2 WHERE id = $1`, [order.id, order.payment_status])
    throw e
  }

  const how = externalRefundLabel(refund.method)
  await markOrderRefunded(order, {
    amount,
    // A returned order only refunds its returned lines; anything else refunded in full loses vault access.
    revoke: order.status === 'cancelled' || (order.status !== 'returned' && amount >= Number(order.total_amount) - 0.01),
    notify: body.notify !== false,
    actorId: adminId,
    summary: `Refund of ${signedAmount(amount, order.currency)} recorded for #${order.order_number} (${how}${refund.reference ? ` · ${refund.reference}` : ''})`,
    metadata: { external: refund },
    reason,
  })

  return NextResponse.json({ success: true, totalRefunded: amount, external: refund })
}

async function markOrderRefunded(
  order: any,
  opts: {
    amount: number
    revoke: boolean
    notify: boolean
    actorId: string
    summary: string
    metadata: Record<string, unknown>
    reason?: string
  }
) {
  const orderId = order.id
  // A cancelled order is refunded in full, so every digital line loses vault access. A returned
  // order only refunds its returned lines, and digital lines are never returnable.
  await withTransaction(async client => {
    await client.query(`UPDATE orders SET payment_status = 'refunded', updated_at = NOW() WHERE id = $1`, [orderId])
    if (opts.revoke) await revokeOrderEntitlements(client, { orderId, reason: 'refund' })
  })
  await queueAdsConversion(orderId, order)
  await logAdminAudit({
    adminId: opts.actorId,
    action: 'update',
    entityType: 'order',
    entityId: orderId,
    summary: opts.summary,
    diff: { payment_status: { from: order.payment_status, to: 'refunded' } },
    metadata: { amount: opts.amount, ...opts.metadata, ...(opts.reason ? { reason: opts.reason } : {}) },
  }).catch(() => {})

  const user = order.users
  const userEmail = user?.email || order.customer_email
  const userName = user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : order.customer_name

  if (opts.notify && userEmail && userName) {
    sendPaymentStatusUpdate(userEmail, userName, order.order_number, orderId, 'refunded', opts.amount).catch(() => {})
  }

  if (order.user_id) {
    logActivity({
      userId: order.user_id,
      actorId: opts.actorId,
      kind: 'payment_status',
      referenceId: orderId,
      referenceType: 'orders',
      summary: opts.summary,
      metadata: { payment_status: 'refunded', amount: opts.amount, ...opts.metadata },
    }).catch(() => {})
  }
}
