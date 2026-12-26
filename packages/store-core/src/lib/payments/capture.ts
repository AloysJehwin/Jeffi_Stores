import 'server-only'
import type { PoolClient } from 'pg'
import { queryOne, queryMany, query, withTransaction } from '@/lib/shared/db'
import { sendOrderConfirmationEmail, sendNewOrderNotification, sendPaymentStatusUpdate } from '@/lib/email'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { attributeConversion } from '@/lib/shared/marketing'
import { hashCartItems, verifyDraftToken } from '@/lib/orders/order-draft'
import { loadActiveCart, cartItemsForHash, cartSubtotal, cartTaxAmount, validateCouponForUser, commitOrder, type CommitHooks } from '@/lib/orders/order-commit'
import { fromMinorUnits, toMinorUnits } from '@jeffi/i18n'
import { moneyCurrency, moneyText, orderCurrencySql } from '@/lib/orders/store-money'
import { RAZORPAY_CURRENCY } from '@/lib/payments/razorpay-currency'
import { notifyAccessGranted } from '@/lib/shared/notify'
import { createDraftInvoice, generateOrderInvoice } from '@/lib/documents/invoice'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { orderCustomer } from '@/lib/orders/order-customer'
import { afterOrderPlaced, placedOrderStatus } from '@/lib/orders/placement'
import { settleVariantChangePayment } from '@/lib/orders/variant-change'
import { logActivity } from '@/lib/shared/activity'
import { recordImplicitSignalsForProducts } from '@/lib/shared/ai-feedback'
import { recordCapturedPayment } from '@/lib/payments/route-settlement'
import { resolveRazorpayCreds } from '@/lib/integrations/resolve'
import { controlPlanePool } from '@/lib/tenant-registry'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { mayContactBuyer } from '@/lib/marketplace/buyer-contact'
import { isCentralAccount } from '@/lib/payments/account-kind'
import { enqueueOutbox, outboxEnabled } from '@/lib/reliability/outbox'
import { orderEffectEvents } from '@/lib/reliability/order-effects'
import { dispatchOutboxSoon } from '@/lib/reliability/relay'

/**
 * One path for a captured Razorpay payment, used by the webhooks, verify, check-pending and the sweep.
 * Everything here runs in the store the payment belongs to: callers wrap it in runInTenant.
 */

/** The store the payment belongs to; null or the nil id is the flagship. */
export type Store = { tenantId: string; slug?: string | null } | null

/**
 * Books a store's share of a captured payment. The transfer API is not idempotent, so callers only
 * call this when their own UPDATE flipped the order to paid (or their intent claim won).
 */
export async function routeCapturedPayment(opts: {
  store: Store
  paymentId: string
  totalAmountInr: number
  orderId: string
  orderRef: string
  isCod?: boolean
}) {
  const store = opts.store
  if (!store || isCentralAccount(store.tenantId)) return // central account: Jeffi Stores' own sale, no Route transfer

  // The own_razorpay column and the keys that actually collected can drift. Settle on the account that
  // really holds the money: own column but platform keys → the platform must still transfer; platform
  // column but store keys → a transfer would be rejected.
  const row = await controlPlanePool()
    .query(`SELECT own_razorpay FROM tenants WHERE id=$1 AND status='active'`, [store.tenantId])
    .catch(() => null)
  const ownFlag = row?.rows[0]?.own_razorpay === true
  const { isOwn } = await resolveRazorpayCreds(store.tenantId).catch(() => ({ isOwn: ownFlag }))
  if (ownFlag !== isOwn) {
    console.warn('[routeCapturedPayment] own_razorpay/creds mismatch', { tenantId: store.tenantId, orderRef: opts.orderRef, ownFlag, isOwn })
  }

  await recordCapturedPayment({
    tenantId: store.tenantId,
    tenantSlug: store.slug ?? '',
    orderRef: opts.orderRef,
    orderId: opts.orderId,
    paymentId: opts.paymentId,
    grossInr: opts.totalAmountInr,
    collectedOn: ownFlag && isOwn ? 'own' : 'platform',
    isCod: opts.isCod,
  })
}

// Gateways report amounts in the currency's smallest unit: paise, cents, or whole yen.
const minorToMajor = (p: unknown, currency?: string | null) => (p == null || p === '' ? null : fromMinorUnits(Number(p), moneyCurrency(currency)))

/**
 * Fills a payment row with how it was paid, as Razorpay reports it: method, card/bank/wallet/UPI,
 * Razorpay's fee incl. GST, the account it was collected on and when. Never overwrites a value.
 */
export async function recordPaymentDetails(payment: any, opts: { account?: 'platform' | 'own'; capturedAt?: Date | null } = {}) {
  if (!payment?.id) return
  const card = payment.card ?? {}
  await query(
    `UPDATE payments SET
       gateway_account = COALESCE(gateway_account, $2), gateway_method = COALESCE(gateway_method, $3),
       card_network = COALESCE(card_network, $4), card_type = COALESCE(card_type, $5),
       card_last4 = COALESCE(card_last4, $6), card_issuer = COALESCE(card_issuer, $7),
       bank = COALESCE(bank, $8), wallet = COALESCE(wallet, $9), vpa = COALESCE(vpa, $10),
       fee = COALESCE(fee, $11), tax = COALESCE(tax, $12), captured_at = COALESCE(captured_at, $13)
     WHERE transaction_id = $1`,
    [
      payment.id,
      opts.account ?? null,
      payment.method ?? null,
      card.network ?? null,
      card.type ?? null,
      card.last4 ?? null,
      card.issuer ?? null,
      payment.bank ?? null,
      payment.wallet ?? null,
      payment.vpa ?? payment.upi?.vpa ?? null,
      minorToMajor(payment.fee, payment.currency),
      minorToMajor(payment.tax, payment.currency),
      opts.capturedAt ?? null,
    ]
  )
}

/** `user` is null for an order without an account: its mails go to the address on it. */
function sendPaidNotifications(user: any, order: any, items: any[], announced?: boolean) {
  const { email, name } = orderCustomer({ ...order, users: user })
  const to = mayContactBuyer(order.source) ? email : null
  if (!announced) {
    if (to) sendOrderConfirmationEmail(to, order, items).catch(() => {})
    sendNewOrderNotification(order, items, user).catch(() => {})
  }
  if (to) sendPaymentStatusUpdate(to, name, order.order_number, order.id, 'paid', parseFloat(order.total_amount)).catch(() => {})
}

async function notifyOrderPaid(userId: string | null, orderId: string, announced?: boolean) {
  const user = userId ? await queryOne('SELECT * FROM users WHERE id = $1', [userId]) : null
  const order = await queryOne('SELECT * FROM orders WHERE id = $1', [orderId])
  const items = await queryMany('SELECT * FROM order_items WHERE order_id = $1', [orderId])
  if ((userId && !user) || !order) return
  sendPaidNotifications(user, order, items || [], announced)
}

/** A paid order linked to a WhatsApp chat gets its invoice and receipt there (never throws, never awaited). */
const notifyChatPaid = (orderId: string) => void import('@/lib/whatsapp/paid').then(m => m.afterOrderPaid(orderId)).catch(() => {})

/** Money that came in before now (`p`; NULL = now, by order_paid_day()): never before its order. */
const paidAtSql = (p: string) =>
  `paid_at = CASE WHEN ${p}::timestamptz IS NULL THEN paid_at ELSE LEAST(GREATEST(${p}::timestamptz, created_at), NOW()) END`

/** Clears the paid-for cart, as checkout does. */
const CLEAR_CART = 'DELETE FROM cart_items WHERE user_id = $1 AND COALESCE(saved_for_later, FALSE) = FALSE'
const ORDER_CURRENCY = orderCurrencySql('$1')
/** Staff text for an amount in the currency's smallest unit: rupees read exactly as before (₹12.34), yen whole. */
export function minorText(minor: number, currency?: string | null): string {
  const code = moneyCurrency(currency)
  const major = fromMinorUnits(minor, code)
  return moneyText(major, code, major.toFixed(2))
}

/** An order total in the currency's smallest unit. */
export const totalMinor = (total: string | number, currency?: string | null): number => toMinorUnits(Number(total), moneyCurrency(currency))

/**
 * Whether a captured amount pays what was expected, both in the currency's smallest unit. One unit of slack, as before;
 * a currency the gateway names must be the expected one (Razorpay's UPI path names none).
 */
export function capturedMatches(captured: { amount: unknown; currency?: string | null }, expected: { minor: number; currency?: string | null }): boolean {
  if (captured.currency && moneyCurrency(captured.currency) !== moneyCurrency(expected.currency)) return false
  return Math.abs(Number(captured.amount) - expected.minor) <= 1
}

export type CaptureOutcome = 'paid' | 'already_paid' | 'committed' | 'adjustment' | 'variant_change' | 'needs_action' | 'unmatched'

/** Books a store's share of a payment; routeCapturedPayment (Razorpay Route) unless a gateway overrides it. */
export type BookPayment = (p: { store: Store; paymentId: string; totalAmountInr: number; orderId: string; orderRef: string }) => Promise<void>

/** How a captured payment is written and booked. Every field defaults to Razorpay. */
export interface CaptureGateway {
  /** payments.payment_gateway of the row that was waiting for it. */
  gateway?: string
  /** payments.payment_method on a new row. */
  method?: string
  vpa?: string | null
  /** Replaces the razorpay_* gateway_response shape. */
  gatewayResponse?: Record<string, unknown>
  book?: BookPayment
  /** Who took the money, for the manual-action task text. */
  label?: string
}

const bookOf = (gw?: CaptureGateway): BookPayment => gw?.book ?? routeCapturedPayment

export interface PaidOrderRecord {
  order_id: string
  user_id: string | null
  total_amount: string
  order_number: string
  gclid?: string | null
  gbraid?: string | null
  wbraid?: string | null
}

/**
 * Flips an existing order to paid and completes its pending payment row (inserting one when the store
 * never made it). Only the call whose UPDATE flipped the order books the store's share.
 */
export async function markOrderPaid(opts: {
  record: PaidOrderRecord
  paymentId: string
  gatewayResponse: Record<string, unknown>
  store: Store
  gw?: CaptureGateway
  /** Insert a completed row when no pending one exists (the Razorpay webhook never needs this). */
  insertIfMissing?: boolean
  /** Confirmed to the customer when it was placed (bank transfer): only the payment mail, and their cart stays. */
  announced?: boolean
  /** When the money came in, for one that is confirmed later; now without it. */
  paidAt?: Date | null
  /** What staff approved. Without it the row that was waiting keeps its amount, the one its gateway took. */
  amount?: string | number | null
}): Promise<'paid'> {
  const { record, paymentId } = opts
  const gateway = opts.gw?.gateway ?? 'razorpay'
  const orderId = record.order_id
  const session = opts.gatewayResponse.razorpay_order_id ?? opts.gatewayResponse.merchant_order_id ?? null
  // A storefront order starts where Site Controls says (pending, or confirmed and then processing).
  const placed = await placedOrderStatus()
  let flipped = false
  let queued = false
  const booking = { store: opts.store, paymentId, totalAmountInr: parseFloat(record.total_amount), orderId, orderRef: record.order_number }
  await withTransaction(async client => {
    const upd = await client.query(
      `UPDATE orders SET payment_status = 'paid',
        status = CASE WHEN status = 'pending' THEN (CASE WHEN source = 'online' THEN $2 ELSE 'confirmed' END) ELSE status END,
        ${paidAtSql('$3')}, updated_at = NOW()
       WHERE id = $1 AND payment_status != 'paid'`,
      [orderId, placed, opts.paidAt ?? null]
    )
    flipped = (upd.rowCount ?? 0) > 0
    // One row, that of the session that was paid: a payment window opened twice leaves one waiting each time.
    const pu = await client.query(
      `UPDATE payments
       SET transaction_id = $1, status = 'completed', amount = COALESCE($6::numeric, amount),
           gateway_response = $2, vpa = COALESCE($5, vpa), updated_at = NOW()
       WHERE id = (SELECT id FROM payments WHERE order_id = $3 AND payment_gateway = $4 AND status = 'pending'
                    ORDER BY transaction_id = $7::text DESC NULLS LAST, created_at DESC LIMIT 1)`,
      [paymentId, JSON.stringify(opts.gatewayResponse), orderId, gateway, opts.gw?.vpa ?? null, opts.amount ?? null, session]
    )
    if (opts.insertIfMissing && !pu.rowCount) {
      await client.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, vpa, currency)
         VALUES ($1, $2, $3, $4, $5, 'completed', $6, $7, ${ORDER_CURRENCY}) ON CONFLICT (transaction_id) DO NOTHING`,
        [orderId, opts.gw?.method ?? gateway, gateway, paymentId, record.total_amount, JSON.stringify(opts.gatewayResponse), opts.gw?.vpa ?? null]
      )
    }
    if (record.user_id && !opts.announced) await client.query(CLEAR_CART, [record.user_id])
    // With EVENT_OUTBOX on, what follows is committed with the order, so a crash after this loses nothing.
    // A gateway's own booking is a function, which a row can't hold: it stays inline.
    if (flipped && outboxEnabled()) {
      queued = await enqueueOutbox(client, orderEffectEvents({
        orderId, ref: paymentId, userId: record.user_id, mails: opts.announced ? 'payment' : 'paid', attribution: true, advance: true, chat: true,
        settle: opts.gw?.book ? null : booking,
      }))
    }
  })
  await queueAdsConversion(orderId, record)
  // A call that didn't flip the order leaves the effects to the rows of the one that did.
  if (outboxEnabled() && (queued || !flipped)) {
    if (queued) {
      await dispatchOutboxSoon()
      if (opts.gw?.book) opts.gw.book(booking).catch(() => {})
    }
    return 'paid'
  }
  await notifyOrderPaid(record.user_id, orderId, opts.announced)
  if (record.user_id) attributeConversion(record.user_id, orderId).catch(() => {})

  if (flipped) void afterOrderPlaced(orderId)
  if (flipped) notifyChatPaid(orderId)
  if (flipped) bookOf(opts.gw)(booking).catch(() => {})
  return 'paid'
}

/** Applies a captured payment to the store this runs in, `paidAt` when it is found late. 'unmatched': nothing here was waiting for it. */
export async function applyCapturedPayment(payment: any, store: Store, paidAt?: Date | null): Promise<CaptureOutcome> {
  const rzpOrderId = payment.order_id
  const paymentId = payment.id
  const amountPaise = Number(payment.amount) || 0

  const record = await queryOne(
    `SELECT p.id as payment_id, p.order_id, p.status as payment_record_status, p.payment_method,
            o.id as db_order_id, o.status as order_status, o.payment_status, o.order_number, o.total_amount, o.shipping_amount,
            o.customer_email, o.customer_name, o.user_id, o.gclid, o.gbraid, o.wbraid
     FROM payments p
     JOIN orders o ON p.order_id = o.id
     WHERE p.gateway_response->>'razorpay_order_id' = $1
     LIMIT 1`,
    [rzpOrderId]
  )

  // A product-adjustment top-up whose browser never reached verify.
  if (payment?.notes?.purpose === 'order_adjustment' && rzpOrderId) {
    const { settleAdjustmentPayment } = await import('@/lib/orders/adjustments')
    const tenant = store && !isCentralAccount(store.tenantId) ? { tenantId: store.tenantId, slug: store.slug } : null
    await settleAdjustmentPayment({ razorpayOrderId: rzpOrderId, razorpayPaymentId: paymentId, amountPaise, tenant }).catch(e =>
      console.error('[capture] order adjustment settle failed', e)
    )
    return 'adjustment'
  }

  if (!record) {
    const vcr = await queryOne<{ id: string }>(
      `SELECT id FROM variant_change_requests WHERE razorpay_order_id = $1 AND status = 'awaiting_payment'`,
      [rzpOrderId]
    )
    if (vcr) {
      await settleVariantChangePayment({ razorpayOrderId: rzpOrderId, razorpayPaymentId: paymentId, amountPaise }).catch(() => {})
      return 'variant_change'
    }
    const r = await commitDraftFromCapture(rzpOrderId, payment, store)
    return r.status === 'committed' ? 'committed' : r.status === 'not_claimed' ? 'unmatched' : 'needs_action'
  }
  if (record.payment_status === 'paid') return 'already_paid'

  // A bank transfer arrives when the customer sends it: possibly after a cancellation, or for the wrong amount.
  const transfer = payment.method === 'bank_transfer'
  const short = transfer && amountPaise + 1 < totalMinor(record.total_amount, RAZORPAY_CURRENCY)
  if (transfer && (short || record.order_status === 'cancelled')) {
    const why = short ? `${minorText(amountPaise, RAZORPAY_CURRENCY)} of ${moneyText(record.total_amount, RAZORPAY_CURRENCY)} arrived` : 'the order was already cancelled'
    if (record.user_id) createAutoTask({
      userId: record.user_id,
      sourceKind: 'contact_failed_payment',
      sourceRefId: record.order_id,
      title: `Bank transfer for order ${record.order_number} needs action (${paymentId})`,
      description: `Razorpay received a bank transfer but ${why}. Collect the balance or refund it. Payment ID: ${paymentId}`,
      priority: 'high',
      dueInDays: 0,
    }).catch(() => {})
    return 'needs_action'
  }

  return markOrderPaid({
    record,
    paymentId,
    gatewayResponse: { razorpay_order_id: rzpOrderId, razorpay_payment_id: paymentId, ...payment },
    store,
    // Its order was confirmed to the customer when they chose bank transfer.
    announced: transfer || record.payment_method === 'bank_transfer',
    paidAt,
  })
}

/** A payment-link payment: the order the link was made for is paid. */
export async function applyLinkPayment(link: any, payment: any, store: Store, paidAt?: Date | null): Promise<CaptureOutcome> {
  const linkId = link?.id
  if (!linkId) return 'unmatched'
  const order = await queryOne(
    `SELECT id, payment_status, user_id, order_number, total_amount, shipping_amount, customer_email, customer_name,
            gclid, gbraid, wbraid
     FROM orders WHERE payment_link_id = $1`,
    [linkId]
  )
  if (!order) return 'unmatched'
  if (order.payment_status === 'paid') return 'already_paid'
  // The link entity carries no payment list; the event's payment entity does.
  const paymentId = payment?.id || link.payments?.[0]?.payment_id || null
  // What came in is what the link was made for: the order may have changed since.
  const took = minorToMajor(payment?.amount, RAZORPAY_CURRENCY) || parseFloat(order.total_amount)

  const placed = await placedOrderStatus()
  let flipped = false
  let queued = false
  await withTransaction(async client => {
    const upd = await client.query(
      `UPDATE orders SET
        payment_status = 'paid',
        status = CASE WHEN status = 'pending' THEN (CASE WHEN source = 'online' THEN $2 ELSE 'confirmed' END) ELSE status END,
        payment_link_status = 'paid',
        ${paidAtSql('$3')}, updated_at = NOW()
       WHERE id = $1 AND payment_status != 'paid'`,
      [order.id, placed, paidAt ?? null]
    )
    flipped = (upd.rowCount ?? 0) > 0
    await client.query(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, currency)
       VALUES ($1, 'razorpay', 'razorpay_link', $2, $3, 'completed', $4, ${ORDER_CURRENCY})
       ON CONFLICT DO NOTHING`,
      [order.id, paymentId || linkId, took, JSON.stringify({ ...link, razorpay_payment_id: paymentId })]
    )
    if (order.user_id) await client.query(CLEAR_CART, [order.user_id])
    if (flipped && outboxEnabled()) {
      queued = await enqueueOutbox(client, orderEffectEvents({
        orderId: order.id, ref: paymentId || linkId, userId: order.user_id, mails: 'paid', advance: true, chat: true,
        settle: paymentId ? { store, paymentId, totalAmountInr: took, orderId: order.id, orderRef: order.order_number } : null,
      }))
    }
  })
  await queueAdsConversion(order.id, order)
  if (outboxEnabled() && (queued || !flipped)) {
    if (queued) await dispatchOutboxSoon()
    return 'paid'
  }

  await notifyOrderPaid(order.user_id, order.id)

  if (flipped) void afterOrderPlaced(order.id)
  if (flipped) notifyChatPaid(order.id)
  if (flipped && paymentId) {
    routeCapturedPayment({ store, paymentId, totalAmountInr: took, orderId: order.id, orderRef: order.order_number }).catch(() => {})
  }
  return 'paid'
}

/** A UPI QR payment (invoice QR): the order the QR was made for is paid. */
export async function applyQrPayment(qr: any, payment: any, store: Store, paidAt?: Date | null): Promise<CaptureOutcome> {
  const qrId = qr?.id
  if (!qrId) return 'unmatched'
  const order = await queryOne<{
    id: string
    payment_status: string
    total_amount: string
    shipping_amount: string
    order_number: string
    gclid: string | null
    gbraid: string | null
    wbraid: string | null
  }>(
    `SELECT id, payment_status, total_amount, shipping_amount, order_number, gclid, gbraid, wbraid
     FROM orders WHERE razorpay_qr_id = $1`,
    [qrId]
  )
  if (!order) return 'unmatched'
  if (order.payment_status === 'paid') return 'already_paid'

  const upd = await query(`UPDATE orders SET payment_status = 'paid', ${paidAtSql('$2')}, updated_at = NOW() WHERE razorpay_qr_id = $1 AND payment_status != 'paid'`, [qrId, paidAt ?? null])
  const flipped = (upd.rowCount ?? 0) > 0
  // The QR entity has no payment list; the event's payment entity names the payment.
  const paymentId = payment?.id || qr.payments?.[0]?.razorpay_payment_id || null
  const took = minorToMajor(payment?.amount, RAZORPAY_CURRENCY) || parseFloat(order.total_amount)
  await query(
    `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, currency)
     VALUES ($1, 'upi', 'razorpay_qr', $2, $3, 'completed', $4, ${ORDER_CURRENCY})
     ON CONFLICT DO NOTHING`,
    [order.id, paymentId || qrId, took, JSON.stringify({ ...qr, razorpay_payment_id: paymentId })]
  )
  if (flipped) await queueAdsConversion(order.id, order)
  if (flipped) notifyChatPaid(order.id)

  if (flipped && paymentId) {
    routeCapturedPayment({ store, paymentId, totalAmountInr: took, orderId: order.id, orderRef: order.order_number }).catch(() => {})
  }
  return 'paid'
}

export type DraftCommit =
  | { status: 'committed'; order: { id: string; order_number: string; total_amount: string } }
  | { status: 'not_claimed' }
  | { status: 'needs_action'; reason: string }

/**
 * Creates the order for a checkout whose browser never came back to verify. The atomic intent claim
 * elects one winner between this and verify, so the order and its transfer happen once.
 * `gw` names another gateway (UPI); `paid: false` commits the order unpaid (a manual UPI transfer
 * awaiting approval), so no money-captured task or booking is made.
 */
export async function commitDraftFromCapture(
  rzpOrderId: string,
  payment: any,
  store: Store,
  opts: { via?: string; gw?: CaptureGateway; paid?: boolean; inTransaction?: CommitHooks['inTransaction']; ignoreDraftExpiry?: boolean } = {}
): Promise<DraftCommit> {
  const paymentId = payment.id
  const paid = opts.paid !== false
  const label = opts.gw?.label ?? 'Razorpay'
  const intent = await queryOne<{ id: string; draft_token: string; user_id: string; amount_paise: number; currency?: string | null }>(
    `UPDATE pending_payment_intents SET committed = true
     WHERE razorpay_order_id = $1 AND committed = false
     RETURNING id, draft_token, user_id, amount_paise, currency`,
    [rzpOrderId]
  )
  if (!intent) return { status: 'not_claimed' }

  // The payment is captured but no order can be made from it: someone has to create it or refund.
  const manual = (title: string, description: string): DraftCommit => {
    if (!paid) return { status: 'needs_action', reason: title }
    createAutoTask({
      userId: intent.user_id,
      sourceKind: 'contact_failed_payment',
      sourceRefId: intent.id,
      title: `${title} — manual action needed (${paymentId})`,
      description: `${description} Manually create the order or issue a refund. Payment ID: ${paymentId}`,
      priority: 'high',
      dueInDays: 0,
    }).catch(() => {})
    return { status: 'needs_action', reason: title }
  }

  // A bank transfer can arrive long after the checkout's 30 minutes; a gateway whose own session held the checkout open
  // (Stripe) says so with ignoreDraftExpiry. The amount and the cart are still checked below.
  const draft = payment.method === 'bank_transfer' || opts.ignoreDraftExpiry ? await verifyDraftToken(intent.draft_token, { ignoreExpiry: true }) : await verifyDraftToken(intent.draft_token)
  if (!draft) return manual('Payment captured but draft expired', `${label} captured ${minorText(intent.amount_paise, intent.currency)} but the checkout session expired.`)

  const capturedPaise = payment.amount
  if (!capturedMatches(payment, { minor: intent.amount_paise, currency: intent.currency })) {
    const got = payment.currency ? moneyCurrency(payment.currency) : intent.currency
    return manual('Payment amount mismatch', `Expected ${minorText(intent.amount_paise, intent.currency)}, captured ${minorText(capturedPaise, got)}.`)
  }

  const user = await queryOne<any>(`SELECT * FROM users WHERE id = $1`, [intent.user_id])
  if (!user) return manual('Payment captured for a missing customer', 'The customer account no longer exists.')

  let subtotal = 0
  let taxAmount = 0
  let cartItems: Awaited<ReturnType<typeof loadActiveCart>> = []
  let buyNowSnapshot: { product: any; variant: any | null; subVariant: any | null } | null = null
  const { gstEnabled } = await getFeatureFlags()

  if (draft.mode === 'cart') {
    cartItems = await loadActiveCart(intent.user_id)
    if (cartItems.length === 0) return manual('Payment captured but the cart is empty', 'The cart was emptied before the order could be created.')
    // The customer edited the cart after paying: building the order from it would not match what was paid for.
    if (draft.cartHash && draft.cartHash !== hashCartItems(cartItemsForHash(cartItems)))
      return manual('Payment captured but the cart changed', 'The cart was edited after the payment, so the order was not created from it.')
    subtotal = cartSubtotal(cartItems, gstEnabled)
    taxAmount = cartTaxAmount(cartItems, gstEnabled)
  } else if (draft.mode === 'buyNow' && draft.buyNowItem) {
    const product = await queryOne<any>(
      `SELECT id, name, sku, gst_percentage, hsn_code, mrp, extra_delivery_days FROM products WHERE id = $1`,
      [draft.buyNowItem.productId]
    )
    if (!product) return manual('Payment captured but the product is gone', 'The product was removed before the order could be created.')
    const variant = draft.buyNowItem.variantId
      ? await queryOne<any>(`SELECT id, variant_name, sku, mrp FROM product_variants WHERE id = $1`, [draft.buyNowItem.variantId])
      : null
    const subVariant = draft.buyNowItem.subVariantId
      ? await queryOne<any>(`SELECT id, sub_variant_name, sku, mrp FROM product_sub_variants WHERE id = $1`, [draft.buyNowItem.subVariantId])
      : null
    buyNowSnapshot = { product, variant, subVariant }
    subtotal = draft.buyNowItem.price * draft.buyNowItem.qty
    const gstRate = parseFloat(String(product.gst_percentage || '0'))
    taxAmount = gstEnabled ? subtotal - subtotal / (1 + gstRate / 100) : 0
  } else {
    return manual('Payment captured for an unreadable checkout', 'The checkout session could not be read.')
  }

  let appliedDiscount = 0
  if (draft.couponId) {
    const r = await validateCouponForUser({ couponId: draft.couponId, userId: intent.user_id, subtotal })
    if (r.ok) appliedDiscount = r.appliedDiscount
  }

  const paymentRecord = paid
    ? {
        gatewayOrderId: rzpOrderId,
        paymentId,
        signature: '',
        amountPaise: capturedPaise,
        ...(opts.gw?.gateway ? { gateway: opts.gw.gateway } : {}),
        ...(opts.gw?.method ? { method: opts.gw.method } : {}),
        ...(opts.gw?.vpa ? { vpa: opts.gw.vpa } : {}),
        ...(opts.gw?.gatewayResponse ? { gatewayResponse: opts.gw.gatewayResponse } : {}),
      }
    : null
  const common = {
    userId: intent.user_id,
    user,
    addressId: draft.addressId,
    notes: draft.notes,
    couponId: draft.couponId,
    shippingAmount: draft.shippingAmount,
    codFeeAmount: draft.codFeeAmount,
    delivery: draft.delivery ?? null,
    subtotal,
    taxAmount,
    appliedDiscount,
    businessDiscountAmount: draft.businessDiscountAmount,
    paymentRecord,
  }
  let queued = false
  // Moving on to processing is commitOrder's own step, so it isn't one of these.
  const outbox: [CommitHooks?] = outboxEnabled() || opts.inTransaction
    ? [{
        inTransaction: async (client: PoolClient, o) => {
          await opts.inTransaction?.(client, o)
          if (!outboxEnabled()) return
          queued = await enqueueOutbox(client, orderEffectEvents({
            orderId: o.id, ref: paymentId, userId: intent.user_id, mails: paid ? 'paid' : 'placed', attribution: true,
            accessGranted: o.status === 'granted' ? o.order_number : null,
            settle: paid && !opts.gw?.book
              ? { store, paymentId, totalAmountInr: parseFloat(o.total_amount), orderId: o.id, orderRef: o.order_number }
              : null,
          }))
        },
      }]
    : []
  let created: Awaited<ReturnType<typeof commitOrder>>
  try {
    created =
      draft.mode === 'cart'
        ? await commitOrder({ mode: 'cart', ...common, cartItems }, ...outbox)
        : await commitOrder({
            mode: 'buyNow',
            ...common,
            item: draft.buyNowItem!,
            product: buyNowSnapshot!.product,
            variant: buyNowSnapshot!.variant,
            subVariant: buyNowSnapshot!.subVariant,
          }, ...outbox)
  } catch (e: any) {
    return manual('Payment captured but the order failed', `Creating the order failed: ${e?.message || e}.`)
  }

  const orderItems = await queryMany('SELECT * FROM order_items WHERE order_id = $1', [created.id])
  // An all-digital order is fulfilled at payment ('granted'), so number its invoice now.
  const draftInvoice = createDraftInvoice(created.id).catch(() => {})
  if (created.status === 'granted') {
    draftInvoice.then(() => generateOrderInvoice(created.id)).catch(() => {})
    if (!queued) notifyAccessGranted(intent.user_id, created.order_number).catch(() => {})
  }
  const fullOrder = await queryOne('SELECT * FROM orders WHERE id = $1', [created.id])
  if (queued) await dispatchOutboxSoon()
  else if (paid) sendPaidNotifications(user, fullOrder || created, orderItems || [])
  else {
    sendOrderConfirmationEmail(user.email, fullOrder || created, orderItems || []).catch(() => {})
    sendNewOrderNotification(fullOrder || created, orderItems || [], user).catch(() => {})
  }
  logActivity({
    userId: intent.user_id,
    kind: 'order_placed',
    referenceId: created.id,
    referenceType: 'orders',
    summary: `Placed order #${created.order_number} via ${opts.via || 'webhook recovery'}`,
    metadata: { orderNumber: created.order_number, total: created.total_amount },
  }).catch(() => {})
  recordImplicitSignalsForProducts(
    intent.user_id,
    (orderItems || []).map((i: any) => i.product_id),
    'purchased'
  ).catch(() => {})
  if (!queued) attributeConversion(intent.user_id, created.id).catch(() => {})

  // Queued rows carry the Razorpay booking; a gateway's own still runs here.
  if (paid && (!queued || opts.gw?.book)) {
    bookOf(opts.gw)({
      store,
      paymentId,
      totalAmountInr: parseFloat(created.total_amount),
      orderId: created.id,
      orderRef: created.order_number,
    }).catch(() => {})
  }

  return { status: 'committed', order: created }
}
