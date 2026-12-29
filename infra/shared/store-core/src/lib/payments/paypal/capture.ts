// Taking the money of an approved PayPal order. Approval is not payment: the return page and the webhook
// (CHECKOUT.ORDER.APPROVED) both capture, with the same PayPal-Request-Id, so PayPal answers both alike, and the
// intent claim in commitDraftFromCapture makes the order once. A held (PENDING) capture makes nothing until
// PAYMENT.CAPTURE.COMPLETED; a wrong amount or currency is a staff task and marks nothing paid.
import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { commitDraftFromCapture, type CaptureGateway, type Store } from '@/lib/payments/capture'
import { recordCapturedPayment } from '@/lib/payments/route-settlement'
import { PaypalError, captureOf, capturePaypalOrder, getPaypalOrder, type PaypalCapture } from './client'
import { minorFromPaypal } from './mode'
import type { PaypalAccount } from './account'

/** payments.payment_gateway and payment_method for a PayPal payment. */
export const PAYPAL_GATEWAY = 'paypal'
/** tenant_transactions.gateway: the money went straight to the store's own PayPal account. */
export const PAYPAL_LEDGER_GATEWAY = 'paypal_own'

export type PaypalSettle =
  | { kind: 'committed'; orderId: string }
  | { kind: 'duplicate' }
  | { kind: 'needs_action' }
  | { kind: 'pending' }
  | { kind: 'declined' }
  | { kind: 'ignored' }

export const captureRequestId = (paypalOrderId: string): string => `jeffi-cap-${paypalOrderId}`.slice(0, 108)

function gatewayFor(orderId: string, cap: PaypalCapture, account: PaypalAccount): CaptureGateway {
  const currency = cap.amount?.currency_code
  return {
    gateway: PAYPAL_GATEWAY,
    method: 'paypal',
    label: 'PayPal',
    gatewayResponse: {
      paypal_order_id: orderId,
      paypal_capture_id: cap.id,
      mode: account.mode,
      currency,
      value: cap.amount?.value,
    },
    book: p =>
      recordCapturedPayment({
        tenantId: p.store?.tenantId,
        tenantSlug: p.store?.slug ?? '',
        orderRef: p.orderRef,
        orderId: p.orderId,
        paymentId: p.paymentId,
        grossInr: p.totalAmountInr,
        currency,
        collectedOn: 'own',
        gateway: PAYPAL_LEDGER_GATEWAY,
      }).then(() => {}),
  }
}

/** A completed capture becomes its order, once. */
export async function commitPaypalCapture(orderId: string, cap: PaypalCapture, store: Store, account: PaypalAccount): Promise<PaypalSettle> {
  if (cap.status === 'PENDING') return { kind: 'pending' }
  if (cap.status === 'DECLINED' || cap.status === 'FAILED') return { kind: 'declined' }
  // REFUNDED: the money went back before an order was made of it.
  if (cap.status !== 'COMPLETED' && cap.status !== 'PARTIALLY_REFUNDED') return { kind: 'ignored' }
  const currency = cap.amount?.currency_code ?? null
  const r = await commitDraftFromCapture(
    orderId,
    { id: cap.id, amount: currency ? minorFromPaypal(cap.amount!.value, currency) : NaN, currency },
    store,
    { via: 'PayPal', gw: gatewayFor(orderId, cap, account), ignoreDraftExpiry: true }
  )
  if (r.status === 'committed') return { kind: 'committed', orderId: r.order.id }
  return r.status === 'needs_action' ? { kind: 'needs_action' } : { kind: 'duplicate' }
}

/** Captures an approved PayPal order this store made, then makes its order. */
export async function settlePaypalOrder(orderId: string, store: Store, account: PaypalAccount): Promise<PaypalSettle> {
  // Only an order this store opened: an intent row exists for it (made or not yet).
  const intent = await queryOne<{ committed: boolean }>(`SELECT committed FROM pending_payment_intents WHERE razorpay_order_id = $1`, [orderId])
  if (!intent) return { kind: 'ignored' }
  if (intent.committed) return { kind: 'duplicate' }
  let order
  try {
    order = await capturePaypalOrder(account.creds, orderId, captureRequestId(orderId))
  } catch (e) {
    if (!(e instanceof PaypalError)) throw e
    // The other path captured first: read what PayPal holds.
    if (e.issue === 'ORDER_ALREADY_CAPTURED' || e.status === 409) order = await getPaypalOrder(account.creds, orderId)
    else if (e.issue === 'INSTRUMENT_DECLINED' || e.issue === 'PAYER_CANNOT_PAY' || e.issue === 'TRANSACTION_REFUSED' || e.issue === 'PAYER_ACTION_REQUIRED')
      return { kind: 'declined' }
    else if (e.issue === 'ORDER_NOT_APPROVED') return { kind: 'ignored' }
    else throw e
  }
  const cap = captureOf(order)
  if (!cap) return order?.status === 'COMPLETED' ? { kind: 'duplicate' } : { kind: 'ignored' }
  return commitPaypalCapture(orderId, cap, store, account)
}

/** The order a capture made, for the return page when the webhook got there first. */
export const orderOfPaypal = (paypalOrderId: string) =>
  queryOne<{ order_id: string }>(
    `SELECT order_id FROM payments WHERE payment_gateway = 'paypal' AND gateway_response->>'paypal_order_id' = $1 LIMIT 1`,
    [paypalOrderId]
  )
