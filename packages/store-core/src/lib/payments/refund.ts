import { randomUUID } from 'crypto'
import { RAZORPAY_ONLY_METHODS, paidDirectly, type ExternalRefund, type ExternalRefundEntry } from '@/lib/payments/external-refund'
import { moneyCurrency, moneyText, orderCurrencySql, roundStoreCents } from '@/lib/orders/store-money'
import { ORDER_CHANGE, moneyBack } from '@/lib/finance/money-back'
import { returnChargeFor } from '@/lib/orders/return-charge'
import { DEFAULT_CURRENCY, toMinorUnits } from '@jeffi/i18n'

interface RefundOrderLike {
  /** With it, the amount is held to what the order's completed payments still hold. */
  id?: string
  original_order_id?: string | null
  status: string
  total_amount: number | string
  currency?: string | null
}

interface ReturnRequestLike {
  id?: string | null
  type?: string | null
  items?: Array<{ refund_amount: number | string }> | null
  created_at?: string | Date | null
}

/** What is still owed on a returned or cancelled order (what already went back for it comes off), else its total. */
export async function computeRefundableAmount(
  order: RefundOrderLike,
  returnRequest: ReturnRequestLike | null
): Promise<number> {
  const asked = Math.max(0, roundStoreCents((await askedRefund(order, returnRequest)) - (await refundedFor(order, returnRequest)), order.currency))
  // A return stored before its discount was counted asks for more than was paid: never more than the payments hold.
  const ceiling = order.id ? await externalRefundCeiling(order.original_order_id || order.id) : null
  return ceiling == null ? asked : Math.min(asked, ceiling)
}

/** What already went back for this return (since it was asked for) or this cancellation, order changes left out. */
export async function refundedFor(order: RefundOrderLike, returnRequest: ReturnRequestLike | null): Promise<number> {
  if (!order.id || (order.status !== 'returned' && order.status !== 'cancelled')) return 0
  const { queryMany } = await import('@/lib/shared/db')
  const since = order.status === 'returned' && returnRequest?.created_at ? new Date(returnRequest.created_at).toISOString() : null
  const rows = await queryMany<{ back: string | null }>(
    `SELECT SUM(mb.amount) AS back FROM (${moneyBack('$1')}) mb WHERE mb.purpose NOT IN ${ORDER_CHANGE} AND ($2::timestamptz IS NULL OR mb.at >= $2::timestamptz)`,
    [order.original_order_id || order.id, since]
  )
  return Number(rows?.[0]?.back) || 0
}

/** Said when another refund of the order is under way. */
export const REFUND_BUSY = 'Another refund of this order is being sent right now. Wait a minute, reload the page and look at what went back before trying again.'

/**
 * Claims the order a refund is paid from (`payingOrderId`) before the first gateway call, so two clicks never send it
 * twice: taken when free or older than five minutes. Null: another refund holds it. Else the state `orderId` is in now,
 * to look at again before anything is sent. releaseRefund lets it go, at the end and on every error.
 */
export async function claimRefund(payingOrderId: string, orderId = payingOrderId): Promise<{ status: string; payment_status: string } | null> {
  const { queryOne } = await import('@/lib/shared/db')
  const claimed = await queryOne(
    `UPDATE orders SET refund_started_at = NOW() WHERE id = $1 AND (refund_started_at IS NULL OR refund_started_at < NOW() - INTERVAL '5 minutes') RETURNING id`,
    [payingOrderId]
  )
  if (!claimed) return null
  return (await queryOne<{ status: string; payment_status: string }>(`SELECT status, payment_status FROM orders WHERE id = $1`, [orderId])) ?? { status: '', payment_status: '' }
}

export async function releaseRefund(orderId: string): Promise<void> {
  const { query } = await import('@/lib/shared/db')
  await query(`UPDATE orders SET refund_started_at = NULL WHERE id = $1`, [orderId]).catch(() => {})
}

/**
 * A withdrawal from the whole order in a store in Europe (§ 357 (1), (2) BGB): a withdrawal on record and every line back,
 * by this refund request with the refund returns completed before it (`request` null: every line is coming back now).
 * Then everything paid goes back, the delivery included, less what went back before. Null otherwise, and for a
 * replacement, whose money sits on the order it replaced. `delivery`: the delivery costs in that sum.
 */
export async function wholeWithdrawal(
  order: { id?: string | null; original_order_id?: string | null; total_amount: number | string; currency?: string | null },
  request: { id?: string | null; created_at?: string | Date | null } | null,
  // The withdrawal comes with this request (the return form's in the 14 days): none on record yet.
  declared = false
): Promise<{ amount: number; delivery: number } | null> {
  if (!order.id || order.original_order_id) return null
  const { getStoreRegion } = await import('@/lib/region/store-region-server')
  const { isEuropeanStore } = await import('@/lib/legals/europe')
  if (!isEuropeanStore((await getStoreRegion()).country)) return null
  const { queryOne } = await import('@/lib/shared/db')
  const row = await queryOne<{ back: string | null; delivery: string | null }>(
    `SELECT (SELECT SUM(mb.amount) FROM (${moneyBack('o.id')}) mb
              WHERE mb.purpose NOT IN ${ORDER_CHANGE} AND ($3::timestamptz IS NULL OR mb.at < $3::timestamptz)) AS back,
            o.shipping_amount AS delivery
       FROM orders o
      WHERE o.id = $1
        AND ($4::boolean OR EXISTS (SELECT 1 FROM withdrawal_requests w WHERE w.order_id = o.id))
        AND ($2::uuid IS NULL OR NOT EXISTS (
          SELECT 1 FROM order_items oi
           WHERE oi.order_id = o.id
             AND COALESCE((SELECT SUM(ri.quantity) FROM return_request_items ri JOIN return_requests rr ON rr.id = ri.return_request_id
                            WHERE ri.order_item_id = oi.id AND rr.type = 'refund' AND (rr.id = $2 OR rr.status = 'completed')), 0) < oi.quantity - 0.0001))`,
    [order.id, request?.id ?? null, request?.created_at ? new Date(request.created_at).toISOString() : null, declared]
  )
  if (!row) return null
  const total = parseFloat(String(order.total_amount)) || 0
  return { amount: Math.max(0, roundStoreCents(total - (Number(row.back) || 0), order.currency)), delivery: Number(row.delivery) || 0 }
}

/**
 * What a refund return gives back once processed: its lines' refund (never more than the order cost; the whole order for a
 * request without lines) less the return charge, which takes no more than that. After a withdrawal from the whole order
 * (wholeWithdrawal, given the request) everything paid, the delivery included, less what went back before.
 */
export async function returnRefundSums(
  order: { id?: string | null; original_order_id?: string | null; total_amount: number | string; currency?: string | null },
  items: Array<{ refund_amount: number | string }> | null | undefined,
  request: { id?: string | null; created_at?: string | Date | null } | null = null
): Promise<{ gross: number; charge: number; net: number; delivery: number }> {
  const whole = request ? await wholeWithdrawal(order, request) : null
  if (whole) return { gross: whole.amount, charge: 0, net: whole.amount, delivery: whole.delivery }
  const cost = parseFloat(String(order.total_amount))
  const gross = items?.length
    ? Math.min(items.reduce((sum, i) => sum + (parseFloat(String(i.refund_amount)) || 0), 0), Number.isFinite(cost) ? cost : Infinity)
    : cost || 0
  const charge = await returnChargeFor(order.id)
  return { gross, charge: Math.min(charge, gross), net: Math.max(0, roundStoreCents(gross - charge, order.currency)), delivery: 0 }
}

async function askedRefund(order: RefundOrderLike, returnRequest: ReturnRequestLike | null): Promise<number> {
  const total = parseFloat(String(order.total_amount)) || 0
  const isReturn = order.status === 'returned'

  if (!isReturn) {
    return Math.max(0, roundStoreCents(total, order.currency))
  }
  const whole = returnRequest?.id ? await wholeWithdrawal(order, returnRequest) : null
  if (whole) return whole.amount

  const charge = await returnChargeFor(order.id)
  const items = Array.isArray(returnRequest?.items) ? returnRequest!.items! : []
  // Never more than the order cost, as on the request's approval: a request stored before its discount counted asks more.
  const cost = parseFloat(String(order.total_amount))
  const returnedValue =
    items.length > 0 ? Math.min(items.reduce((sum, i) => sum + (parseFloat(String(i.refund_amount)) || 0), 0), Number.isFinite(cost) ? cost : Infinity) : total

  return Math.max(0, roundStoreCents(returnedValue - charge, order.currency))
}

const parseGw = (g: unknown): Record<string, any> => (typeof g === 'string' ? JSON.parse(g) : (g as any) || {})

/** What a captured payment can still refund: its amount minus earlier partial refunds, in the payment's currency. */
export function refundCapacity(p: { amount: number | string; gateway_response: unknown; currency?: string | null }): number {
  const gw = parseGw(p.gateway_response)
  const partial = (Array.isArray(gw.partial_refunds) ? gw.partial_refunds : []).reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0)
  const legacy = gw.variantChangeRefund?.amount ? Number(gw.variantChangeRefund.amount) / 100 : 0
  return Math.max(0, roundStoreCents((Number(p.amount) || 0) - partial - legacy, p.currency))
}

/**
 * Partially refund `amount` across the order's completed gateway payments (the original charge and any
 * top-ups). Razorpay: on the account that collected each payment, with the Route clawback
 * per refund. PhonePe (UPI): its refund API on the account that collected. A manual UPI transfer has no
 * gateway to refund through: it is left for an external refund and the error says so. Stripe: its refund API on
 * the store's own account, the amount in the payment's currency.
 * Payments stay 'completed'; each refund is appended to gateway_response.partial_refunds.
 */
export async function refundAcrossPayments(opts: {
  orderId: string
  amount: number
  orderRef: string
  purpose: string
  tenantId?: string | null
}): Promise<{ refunded: number; refunds: Array<{ id: string; amount: number; paymentId: string }> }> {
  const { queryMany, query } = await import('@/lib/shared/db')
  const { getRazorpayForPayment } = await import('@/lib/payments/razorpay')
  const { applyRouteRefund } = await import('@/lib/payments/route-settlement')
  const payments = await queryMany<{ id: string; transaction_id: string | null; amount: string; gateway_response: unknown; payment_gateway?: string | null; gateway_account?: string | null; currency?: string | null }>(
    `SELECT id, transaction_id, amount, gateway_response, payment_gateway, gateway_account, currency FROM payments
      WHERE order_id = $1 AND payment_gateway IN ('razorpay', 'phonepe', 'upi_upg', 'upi_manual', 'bank_transfer', 'manual_method', 'stripe', 'paypal') AND status = 'completed' AND transaction_id IS NOT NULL
      ORDER BY created_at`,
    [opts.orderId]
  )
  const isRzp = (p: { payment_gateway?: string | null }) => !p.payment_gateway || p.payment_gateway === 'razorpay'
  // Each payment refunds on the account that collected it; a UPI-only store may have no Razorpay keys at all.
  const refunds: Array<{ id: string; amount: number; paymentId: string }> = []
  // An order's payments share its currency.
  const currency = payments[0]?.currency
  let remaining = roundStoreCents(opts.amount, currency)
  let manualLeft = 0
  let byBank = false
  let byManual = false
  for (const p of payments) {
    if (remaining <= 0) break
    // Paid straight to the store's UPI ID, bank account or manual method (PayPal, Wise…): no gateway to refund through.
    if (paidDirectly(p.payment_gateway)) {
      manualLeft += refundCapacity(p)
      byBank ||= p.payment_gateway === 'bank_transfer'
      byManual ||= p.payment_gateway === 'manual_method'
      continue
    }
    const take = Math.min(refundCapacity(p), remaining)
    if (!(take > 0)) continue
    // The gateway refunds in the payment's own currency, at its minor unit.
    const paise = toMinorUnits(take, moneyCurrency(p.currency))
    const stripe = p.payment_gateway === 'stripe'
    const paypal = p.payment_gateway === 'paypal'
    // Paid on the company's page (Stripe, PayPal): recorded in the payment's own currency.
    const hosted = stripe || paypal
    const refund = isRzp(p)
      ? await (await getRazorpayForPayment({ tenantId: opts.tenantId, paymentId: p.transaction_id, account: p.gateway_account })).payments.refund(p.transaction_id!, { amount: paise, notes: { purpose: opts.purpose } })
      : stripe
        ? await (await import('@/lib/payments/stripe/refund')).refundStripePayment(p, paise, { purpose: opts.purpose, tenantId: opts.tenantId })
        : paypal
          ? await (await import('@/lib/payments/paypal/refund')).refundPaypalPayment(p, paise, { purpose: opts.purpose, tenantId: opts.tenantId })
          : await refundPhonePePayment(p, paise, opts.purpose)
    await import('@/lib/payments/refund-records')
      .then(m => m.recordRefund({ refund, paymentRowId: p.id, orderId: opts.orderId, purpose: opts.purpose, ...(hosted ? { amount: take } : {}) }))
      .catch(() => {})
    // The ledger reads a hundredth of refundPaise; a Stripe or PayPal payment may be in yen, so it is given the amount ×100.
    const outcome = await applyRouteRefund({ tenantId: opts.tenantId ?? undefined, paymentId: p.transaction_id!, refundId: refund.id, refundPaise: hosted ? Math.round(take * 100) : paise, orderRef: opts.orderRef })
    if (outcome.unrecoveredPaise > 0) console.error(`[refund] transfer reversal INCOMPLETE order=${opts.orderId} payment=${p.transaction_id} unrecoveredPaise=${outcome.unrecoveredPaise}`)
    const gw = parseGw(p.gateway_response)
    await query(`UPDATE payments SET gateway_response = $1, updated_at = NOW() WHERE id = $2`, [
      JSON.stringify({ ...gw, partial_refunds: [...(gw.partial_refunds ?? []), { id: refund.id, amount: take, purpose: opts.purpose, at: new Date().toISOString() }] }),
      p.id,
    ])
    refunds.push({ id: refund.id, amount: take, paymentId: p.transaction_id! })
    remaining = roundStoreCents(remaining - take, currency)
  }
  // The order's total already reflects the change; keep the Google Ads conversion value in step.
  const { queueAdsConversion } = await import('@/lib/google-ads/conversions/queue')
  await queueAdsConversion(opts.orderId)
  if (remaining > 0.01 && manualLeft > 0) {
    const leftAmount = Math.min(remaining, manualLeft)
    const left = leftAmount.toFixed(2)
    throw Object.assign(
      new Error(
        byManual
          ? `${moneyCurrency(currency) === DEFAULT_CURRENCY ? left : moneyText(leftAmount, currency)} was paid with a manual payment method straight to the store — send it back the same way and record it as an external refund`
          : `${moneyText(leftAmount, currency, left)} was paid by ${byBank ? "bank transfer to the store's account — send it back from your bank" : "UPI transfer to the store's UPI ID — send it back from your UPI app"} and record it as an external refund`
      ),
      { refunds, manualUpi: true }
    )
  }
  if (remaining > 0.01) {
    const done = opts.amount - remaining
    throw Object.assign(new Error(`Only ${moneyText(done, currency, done.toFixed(2))} of ${moneyText(opts.amount, currency, opts.amount.toFixed(2))} could be refunded — no payment has enough left`), { refunds })
  }
  return { refunded: roundStoreCents(opts.amount - remaining, currency), refunds }
}

/** A PhonePe refund, shaped like a Razorpay refund entity so the same records and ledger apply. */
async function refundPhonePePayment(p: { transaction_id: string | null; gateway_response: unknown }, paise: number, purpose: string) {
  const gw = parseGw(p.gateway_response)
  const moid = String(gw.merchant_order_id ?? '')
  if (!moid) throw new Error('This UPI payment has no PhonePe order to refund against')
  const { refund: phonePeRefund } = await import('@/lib/payments/upi/phonepe')
  const { credsForMerchantOrder } = await import('@/lib/payments/upi/settle')
  const merchantRefundId = `RF${randomUUID().replace(/-/g, '')}`
  const r = await phonePeRefund(await credsForMerchantOrder(moid), { merchantRefundId, originalMerchantOrderId: moid, amountPaise: paise })
  return {
    id: merchantRefundId,
    payment_id: p.transaction_id!,
    amount: paise,
    status: r.state === 'COMPLETED' ? 'processed' : r.state === 'FAILED' ? 'failed' : 'pending',
    acquirer_data: { phonepe_refund_id: r.refundId },
    notes: { purpose },
  }
}

/**
 * Record a refund that reached the customer outside the in-app Razorpay call (a dispute, the Razorpay
 * dashboard, bank transfer, cash…). `full` marks the completed payments refunded; otherwise `amount` is
 * booked as a partial refund against what they can still cover. With no payment row (COD, cash, marked
 * paid by hand) a 'manual' row carries it. Disputes and dashboard refunds also settle the Route share, and money paid
 * straight to the store is marked refunded on the owner's row.
 */
export async function recordExternalRefund(opts: {
  orderId: string
  amount: number
  full: boolean
  refund: ExternalRefund
  purpose: string
  orderRef: string
  actorId?: string | null
  tenantId?: string | null
  /** Only this Razorpay payment (a dispute names one); default every completed payment. */
  transactionId?: string
}): Promise<void> {
  const { queryMany, query } = await import('@/lib/shared/db')
  const settlement = await import('@/lib/payments/route-settlement')
  const id = `ext_${randomUUID().slice(0, 8)}`
  const entry = (take: number): ExternalRefundEntry => ({
    ...opts.refund,
    amount: take,
    purpose: opts.purpose,
    at: new Date().toISOString(),
    by: opts.actorId ?? null,
  })
  const payments = await queryMany<{ id: string; transaction_id: string | null; payment_gateway: string | null; amount: string; gateway_response: unknown; currency?: string | null }>(
    `SELECT id, transaction_id, payment_gateway, amount, gateway_response, currency FROM payments
      WHERE order_id = $1 AND status = 'completed' AND ($2::text IS NULL OR transaction_id = $2)
      ORDER BY created_at`,
    [opts.orderId, opts.transactionId ?? null]
  )
  const amount = roundStoreCents(opts.amount, payments[0]?.currency)
  if (!payments.length) {
    await query(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, amount, status, gateway_response, currency)
       VALUES ($1, $2, 'manual', $3, 'refunded', $4, ${orderCurrencySql('$1')})`,
      [opts.orderId, opts.refund.method, amount.toFixed(2), JSON.stringify({ purpose: 'external_refund', external_refund: entry(amount) })]
    )
    return
  }
  const settlesRoute = RAZORPAY_ONLY_METHODS.includes(opts.refund.method)
  const ref = opts.refund.reference
  let remaining = amount
  for (const p of payments) {
    const take = Math.min(refundCapacity(p), remaining)
    remaining = roundStoreCents(remaining - take, p.currency)
    if (!opts.full && !(take > 0)) continue
    const gw = parseGw(p.gateway_response)
    const next = opts.full
      ? { ...gw, ...(take > 0 ? { external_refund: entry(take) } : {}) }
      : { ...gw, partial_refunds: [...(gw.partial_refunds ?? []), { id, ...entry(take) }] }
    await query(`UPDATE payments SET ${opts.full ? "status = 'refunded', " : ''}gateway_response = $1, updated_at = NOW() WHERE id = $2`, [
      JSON.stringify(next),
      p.id,
    ])
    if (take > 0 && p.transaction_id && paidDirectly(p.payment_gateway)) {
      // A part has its own id; a payment closes only once.
      await settlement.applyDirectRefund({ tenantId: opts.tenantId, paymentId: p.transaction_id, refundId: opts.full ? p.id : id, amount: take, orderRef: opts.orderRef })
    }
    if (settlesRoute && take > 0 && p.payment_gateway === 'razorpay' && p.transaction_id) {
      await settlement.applyRouteRefund({
        tenantId: opts.tenantId ?? undefined,
        paymentId: p.transaction_id,
        refundId: ref && /^(rfnd|disp)_/.test(ref) ? ref : id,
        refundPaise: toMinorUnits(take, moneyCurrency(p.currency)),
        orderRef: opts.orderRef,
      })
    }
  }
}

/** What the order's completed payments can still refund; null when it has none (COD, cash, marked paid by hand). */
export async function externalRefundCeiling(orderId: string): Promise<number | null> {
  const { queryMany } = await import('@/lib/shared/db')
  const rows = await queryMany<{ amount: string; gateway_response: unknown; currency?: string | null }>(
    `SELECT amount, gateway_response, currency FROM payments WHERE order_id = $1 AND status = 'completed'`,
    [orderId]
  )
  if (!rows.length) return null
  return roundStoreCents(rows.reduce((s, p) => s + refundCapacity(p), 0), rows[0].currency)
}
