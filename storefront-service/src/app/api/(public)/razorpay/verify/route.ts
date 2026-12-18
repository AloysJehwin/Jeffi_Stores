import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { z } from 'zod'
import { queryOne, queryMany, query, withTransaction, resolveRequestTenant } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { sendOrderConfirmationEmail, sendNewOrderNotification, sendPaymentStatusUpdate } from '@/lib/email'
import { createDraftInvoice, generateOrderInvoice } from '@/lib/documents/invoice'
import { verifyDraftToken, hashCartItems } from '@/lib/orders/order-draft'
import {
  loadActiveCart,
  cartSubtotal,
  cartTaxAmount,
  cartItemsForHash,
  validateCouponForUser,
  commitOrder,
  cartLineAddons,
  buyNowAddons,
} from '@/lib/orders/order-commit'
import { addonsTotal } from '@/lib/catalog/product-addons'
import { logActivity } from '@/lib/shared/activity'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { recordImplicitSignalsForProducts } from '@/lib/shared/ai-feedback'
import { parseBody, zNonEmpty, zUuid } from '@/lib/shared/validate'
import { attributionFromRequest, metaClicksFromRequest, adsConsentFromRequest } from '@/lib/orders/attribution'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import type { Attribution } from '@/lib/shared/attribution'
import { sendOrderConfirmedSMS } from '@/lib/shared/sms'
import { notifyAccessGranted } from '@/lib/shared/notify'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { afterOrderPlaced, placedOrderStatus } from '@/lib/orders/placement'
import { getRazorpayInstanceFor } from '@/lib/payments/razorpay'
import { resolveRazorpayCreds } from '@/lib/integrations/resolve'
import { settleVariantChangePayment } from '@/lib/orders/variant-change'
import { routeCapturedPayment } from '@/lib/payments/capture'
import { translateError } from '@storefront/lib/payment-messages'
import { withApiErrors } from '@storefront/lib/api-messages'

const VerifySchema = z.object({
  razorpay_order_id: zNonEmpty,
  razorpay_payment_id: zNonEmpty,
  razorpay_signature: zNonEmpty,
  orderId: zUuid.nullish(),
  draftToken: z.string().nullish(),
})

async function post(request: NextRequest) {
  return translateError(await handlePost(request))
}

async function handlePost(request: NextRequest) {
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const isBusiness = authUser.isBusiness === true || request.headers.get('x-auth-portal') === 'business'

    const body = await request.json()
    const parsed = parseBody(VerifySchema, body)
    if (!parsed.ok) return parsed.response
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId, draftToken } = parsed.data

    // Resolve the tenant BEFORE the HMAC: an own_razorpay tenant collected on their own account,
    // so the signature must be checked against THEIR key_secret. All three branches below share this
    // request tenant context (x-tenant-slug / ALS), the same one create-order stamped on the order.
    const tenant = await resolveRequestTenant()
    const { key_secret } = await resolveRazorpayCreds(tenant?.tenantId)

    const expectedSignature = crypto
      .createHmac('sha256', key_secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex')

    if (expectedSignature !== razorpay_signature) {
      return NextResponse.json({ error: 'Invalid payment signature' }, { status: 400 })
    }

    if (typeof draftToken === 'string' && draftToken) {
      return await commitDraft({
        token: draftToken,
        userId: authUser.userId,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        attribution: attributionFromRequest(request),
        adsConsent: adsConsentFromRequest(request),
        metaClicks: metaClicksFromRequest(request),
      })
    }

    if (typeof orderId === 'string' && orderId) {
      return await markLegacyOrderPaid({
        userId: authUser.userId,
        orderId,
        isBusiness,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      })
    }

    // Variant-change top-up: no draftToken/orderId, but the razorpay order was
    // created for a pending variant_change request. Signature is already verified
    // above. Apply the swap now that the extra amount is paid.
    const vcr = await queryOne<{ id: string; amountPaise: number | null }>(
      `SELECT id FROM variant_change_requests WHERE razorpay_order_id = $1 AND status = 'awaiting_payment'`,
      [razorpay_order_id]
    )
    if (vcr) {
      let amountPaise = 0
      try {
        const { instance: rzp } = await getRazorpayInstanceFor(tenant?.tenantId)
        const rzpOrder = await (rzp as any).orders.fetch(razorpay_order_id)
        amountPaise = Number(rzpOrder?.amount) || 0
      } catch {
        /* fall back to 0 — settle records the payment regardless */
      }
      const result = await settleVariantChangePayment({
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        amountPaise,
      })
      if (!result.applied && result.reason !== 'already_applied') {
        return NextResponse.json(
          { error: `Payment received but change could not be applied: ${result.reason}. Contact support.` },
          { status: 409 }
        )
      }
      return NextResponse.json({ success: true, settlement: 'variant_change_applied' })
    }

    // Product-adjustment top-up: the extra amount for an approved adjustment.
    let adjRow: { id: string } | null = null
    try {
      adjRow = await queryOne<{ id: string }>(
        `SELECT id FROM order_adjustments WHERE razorpay_order_id = $1 AND status = 'awaiting_payment'`,
        [razorpay_order_id]
      )
    } catch {
      /* a tenant DB without the table has no adjustments */
    }
    if (adjRow) {
      let amountPaise = 0
      try {
        const { instance: rzp } = await getRazorpayInstanceFor(tenant?.tenantId)
        amountPaise = Number((await (rzp as any).orders.fetch(razorpay_order_id))?.amount) || 0
      } catch {
        /* settle falls back to the adjustment's amount */
      }
      const { settleAdjustmentPayment } = await import('@/lib/orders/adjustments')
      const result = await settleAdjustmentPayment({
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        amountPaise,
        tenant,
      })
      if (!result.applied && result.reason !== 'already_applied')
        return NextResponse.json(
          { error: `Payment received but the change could not be applied: ${result.reason}. Contact support.` },
          { status: 409 }
        )
      return NextResponse.json({ success: true, settlement: 'order_adjustment_applied' })
    }

    return NextResponse.json({ error: 'draftToken or orderId is required' }, { status: 400 })
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Payment verification failed' }, { status: 500 })
  }
}

async function commitDraft(args: {
  token: string
  userId: string
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
  attribution: Attribution | null
  adsConsent: boolean | null
  metaClicks: { fbp?: string; fbc?: string } | null
}) {
  const draft = await verifyDraftToken(args.token)
  if (!draft) return NextResponse.json({ error: 'Invalid or expired checkout session' }, { status: 400 })
  if (draft.userId !== args.userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })

  // Idempotency: if payment already committed return existing order
  const existing = await queryOne<{ id: string; order_number: string }>(
    `SELECT o.id, o.order_number FROM payments p
     JOIN orders o ON o.id = p.order_id
     WHERE p.transaction_id = $1 LIMIT 1`,
    [args.razorpay_payment_id]
  )
  if (existing) {
    return NextResponse.json({
      success: true,
      order: { id: existing.id, orderNumber: existing.order_number, paymentStatus: 'paid' },
    })
  }

  const user = await queryOne<any>(`SELECT * FROM users WHERE id = $1`, [args.userId])
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  let subtotal = 0
  let taxAmount = 0
  // commitOrder writes the add-on lines itself; this only checks the captured amount covers them.
  let addonsAmount = 0
  let cartItems: Awaited<ReturnType<typeof loadActiveCart>> = []
  let buyNowSnapshot: { product: any; variant: any | null; subVariant: any | null } | null = null
  const { gstEnabled } = await getFeatureFlags()

  if (draft.mode === 'cart') {
    cartItems = await loadActiveCart(args.userId)
    if (cartItems.length === 0) return NextResponse.json({ error: 'Cart is empty' }, { status: 400 })
    const hash = hashCartItems(cartItemsForHash(cartItems))
    if (draft.cartHash && draft.cartHash !== hash) {
      // Claimed so the webhook doesn't build the order from the changed cart as well.
      await query(
        `UPDATE pending_payment_intents SET committed = true WHERE razorpay_order_id = $1 AND draft_token = $2 AND committed = false`,
        [args.razorpay_order_id, args.token]
      )
      createAutoTask({
        userId: args.userId,
        sourceKind: 'contact_failed_payment',
        sourceRefId: args.razorpay_order_id,
        title: `Payment captured but cart changed — manual order needed (${args.razorpay_payment_id})`,
        description: `Razorpay captured payment but cart hash mismatched at verify time. Manually create the order or refund. Payment ID: ${args.razorpay_payment_id}`,
        priority: 'high',
        dueInDays: 0,
      }).catch(() => {})
      return NextResponse.json(
        {
          error: 'Cart changed during payment. Payment captured — contact support to release.',
        },
        { status: 409 }
      )
    }
    subtotal = cartSubtotal(cartItems, gstEnabled)
    taxAmount = cartTaxAmount(cartItems, gstEnabled)
    addonsAmount = addonsTotal(await cartLineAddons(cartItems, gstEnabled))
  } else if (draft.mode === 'buyNow' && draft.buyNowItem) {
    const product = await queryOne<any>(
      `SELECT id, name, sku, gst_percentage, hsn_code, mrp, extra_delivery_days FROM products WHERE id = $1`,
      [draft.buyNowItem.productId]
    )
    if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    const variant = draft.buyNowItem.variantId
      ? await queryOne<any>(`SELECT id, variant_name, sku, mrp FROM product_variants WHERE id = $1`, [
          draft.buyNowItem.variantId,
        ])
      : null
    const subVariant = draft.buyNowItem.subVariantId
      ? await queryOne<any>(`SELECT id, sub_variant_name, sku, mrp FROM product_sub_variants WHERE id = $1`, [
          draft.buyNowItem.subVariantId,
        ])
      : null
    buyNowSnapshot = { product, variant, subVariant }
    subtotal = draft.buyNowItem.price * draft.buyNowItem.qty
    const gstRate = parseFloat(String(product.gst_percentage || '0'))
    // GST off ⇒ the draft price is already the ex-GST amount ⇒ no tax to strip.
    taxAmount = gstEnabled ? subtotal - subtotal / (1 + gstRate / 100) : 0
    addonsAmount = addonsTotal([await buyNowAddons(draft.buyNowItem, gstEnabled)])
  } else {
    return NextResponse.json({ error: 'Invalid draft' }, { status: 400 })
  }

  let appliedDiscount = 0
  if (draft.couponId) {
    const r = await validateCouponForUser({ couponId: draft.couponId, userId: args.userId, subtotal })
    if (r.ok) appliedDiscount = r.appliedDiscount
  }

  const expectedAmountPaise = Math.round(
    Math.max(0, subtotal - appliedDiscount - draft.businessDiscountAmount + draft.shippingAmount + draft.codFeeAmount + addonsAmount) *
      100
  )

  // The signature proves the payment belongs to razorpay_order_id; the intent proves that order was made for this
  // checkout, at this amount. Claiming it also elects one winner against the webhook (commitDraftFromCapture).
  const intent = await queryOne<{ id: string; amount_paise: number }>(
    `UPDATE pending_payment_intents SET committed = true
     WHERE razorpay_order_id = $1 AND draft_token = $2 AND user_id = $3 AND committed = false
     RETURNING id, amount_paise`,
    [args.razorpay_order_id, args.token, args.userId]
  )
  if (!intent) {
    const claimed = await queryOne<{ draft_token: string }>(`SELECT draft_token FROM pending_payment_intents WHERE razorpay_order_id = $1`, [args.razorpay_order_id])
    if (!claimed || claimed.draft_token !== args.token) return NextResponse.json({ error: 'Payment does not match this checkout' }, { status: 400 })
    // The webhook took it and is creating the order.
    return NextResponse.json({ error: 'Payment received; your order is being created. Check My Orders in a minute.' }, { status: 409 })
  }
  if (Math.abs(intent.amount_paise - expectedAmountPaise) > 1) {
    createAutoTask({
      userId: args.userId,
      sourceKind: 'contact_failed_payment',
      sourceRefId: intent.id,
      title: `Payment captured but the total changed — manual order needed (${args.razorpay_payment_id})`,
      description: `Razorpay captured ₹${(intent.amount_paise / 100).toFixed(2)} but the checkout now totals ₹${(expectedAmountPaise / 100).toFixed(2)}. Manually create the order or refund. Payment ID: ${args.razorpay_payment_id}`,
      priority: 'high',
      dueInDays: 0,
    }).catch(() => {})
    return NextResponse.json({ error: 'The order total changed during payment. Payment captured — contact support to release.' }, { status: 409 })
  }
  // A failed commit hands the payment back to the webhook and the sweep.
  const release = () => query(`UPDATE pending_payment_intents SET committed = false WHERE id = $1`, [intent.id]).catch(() => {})

  let created: Awaited<ReturnType<typeof commitOrder>>
  try {
  created =
    draft.mode === 'cart'
      ? await commitOrder({
          mode: 'cart',
          userId: args.userId,
          user,
          addressId: draft.addressId,
          notes: draft.notes,
          couponId: draft.couponId,
          shippingAmount: draft.shippingAmount,
          codFeeAmount: draft.codFeeAmount,
          delivery: draft.delivery ?? null,
          cartItems,
          subtotal,
          taxAmount,
          appliedDiscount,
          businessDiscountAmount: draft.businessDiscountAmount,
          paymentRecord: {
            gatewayOrderId: args.razorpay_order_id,
            paymentId: args.razorpay_payment_id,
            signature: args.razorpay_signature,
            amountPaise: expectedAmountPaise,
          },
          attribution: args.attribution,
          adsConsent: args.adsConsent,
          metaClicks: args.metaClicks,
        })
      : await commitOrder({
          mode: 'buyNow',
          userId: args.userId,
          user,
          addressId: draft.addressId,
          notes: draft.notes,
          couponId: draft.couponId,
          shippingAmount: draft.shippingAmount,
          codFeeAmount: draft.codFeeAmount,
          delivery: draft.delivery ?? null,
          item: draft.buyNowItem!,
          product: buyNowSnapshot!.product,
          variant: buyNowSnapshot!.variant,
          subVariant: buyNowSnapshot!.subVariant,
          subtotal,
          taxAmount,
          appliedDiscount,
          businessDiscountAmount: draft.businessDiscountAmount,
          paymentRecord: {
            gatewayOrderId: args.razorpay_order_id,
            paymentId: args.razorpay_payment_id,
            signature: args.razorpay_signature,
            amountPaise: expectedAmountPaise,
          },
          attribution: args.attribution,
          adsConsent: args.adsConsent,
          metaClicks: args.metaClicks,
        })
  } catch (e) {
    await release()
    throw e
  }

  const userName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Customer'

  // The store's Route share (fire-and-forget). commitOrder's unique payment id makes this run once.
  routeCapturedPayment({
    store: await resolveRequestTenant(),
    paymentId: args.razorpay_payment_id,
    totalAmountInr: parseFloat(created.total_amount),
    orderId: created.id,
    orderRef: created.order_number,
  }).catch(() => {})

  const orderItems = await queryMany('SELECT * FROM order_items WHERE order_id = $1', [created.id])
  // An all-digital order is fulfilled at payment ('granted'), so number its invoice now.
  const draftInvoice = createDraftInvoice(created.id).catch(() => {})
  if (created.status === 'granted') draftInvoice.then(() => generateOrderInvoice(created.id)).catch(() => {})

  const fullOrder = await queryOne('SELECT * FROM orders WHERE id = $1', [created.id])

  sendOrderConfirmationEmail(user.email, fullOrder, orderItems || []).catch(() => {})
  sendNewOrderNotification(fullOrder, orderItems || [], user).catch(() => {})
  sendPaymentStatusUpdate(
    user.email,
    userName,
    created.order_number,
    created.id,
    'paid',
    parseFloat(created.total_amount)
  ).catch(() => {})
  if (created.status === 'granted') {
    notifyAccessGranted(args.userId, created.order_number).catch(() => {})
  } else if (user.notification_channel === 'sms' && user.phone) {
    sendOrderConfirmedSMS({
      phone: user.phone,
      orderNumber: created.order_number,
      total: parseFloat(created.total_amount),
    }).catch(() => {})
  }

  logActivity({
    userId: args.userId,
    kind: 'order_placed',
    referenceId: created.id,
    referenceType: 'orders',
    summary: `Placed order #${created.order_number} — ₹${Number(created.total_amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
    metadata: { orderNumber: created.order_number, total: created.total_amount, itemCount: orderItems?.length || 0 },
  }).catch(() => {})

  recordImplicitSignalsForProducts(
    args.userId,
    (orderItems || []).map((i: any) => i.product_id),
    'purchased'
  ).catch(() => {})

  if (Number(created.total_amount) >= 50000) {
    createAutoTask({
      userId: args.userId,
      sourceKind: 'review_high_value_order',
      sourceRefId: created.id,
      title: `Review high-value order #${created.order_number} (₹${Number(created.total_amount).toLocaleString('en-IN')})`,
      description: 'Large order — verify stock, address, and payment before fulfilling.',
      priority: 'high',
      dueInDays: 0,
    }).catch(() => {})
  }

  return NextResponse.json({
    success: true,
    order: { id: created.id, orderNumber: created.order_number, paymentStatus: 'paid' },
  })
}

async function markLegacyOrderPaid(args: {
  userId: string
  orderId: string
  isBusiness?: boolean
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}) {
  let order: any
  if (args.isBusiness) {
    const bizUser = await queryOne<{ email: string; phone: string | null }>(
      'SELECT email, phone FROM users WHERE id = $1',
      [args.userId]
    )
    const email = bizUser?.email || ''
    const phone = bizUser?.phone || null
    order = await queryOne<any>(
      `SELECT * FROM orders WHERE id = $1 AND (
        user_id = $2 OR
        (source = 'business' AND (customer_email = $3 OR ($4::text IS NOT NULL AND customer_phone = $4)))
      )`,
      [args.orderId, args.userId, email, phone]
    )
  } else {
    order = await queryOne<any>('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [args.orderId, args.userId])
  }
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  if (order.payment_status === 'paid') {
    return NextResponse.json({
      success: true,
      order: { id: order.id, orderNumber: order.order_number, paymentStatus: 'paid' },
    })
  }
  // create-order records the Razorpay order against this order; a payment for any other one doesn't pay it.
  const pendingRow = await queryOne<{ id: string }>(
    `SELECT id FROM payments WHERE order_id = $1 AND transaction_id = $2 AND payment_gateway = 'razorpay' AND status IN ('pending', 'failed')`,
    [args.orderId, args.razorpay_order_id]
  )
  if (!pendingRow) return NextResponse.json({ error: 'Payment does not match this order' }, { status: 400 })
  if (order.status === 'cancelled') {
    createAutoTask({
      userId: args.userId,
      sourceKind: 'contact_failed_payment',
      sourceRefId: args.orderId,
      title: `Payment captured for cancelled order ${order.order_number} — refund or restore (${args.razorpay_payment_id})`,
      description: `The order was cancelled before the payment arrived. Refund the payment or restore the order. Payment ID: ${args.razorpay_payment_id}`,
      priority: 'high',
      dueInDays: 0,
    }).catch(() => {})
    return NextResponse.json({ error: 'This order was cancelled before the payment arrived. Our team will refund you.' }, { status: 409 })
  }

  // A storefront order starts where Site Controls says (pending, or confirmed and then processing).
  const placed = await placedOrderStatus()
  let flipped = false
  await withTransaction(async client => {
    const upd = await client.query(
      `UPDATE orders SET payment_status = 'paid', status = CASE WHEN source = 'online' THEN $2 ELSE 'confirmed' END, updated_at = NOW()
       WHERE id = $1 AND payment_status != 'paid'`,
      [args.orderId, placed]
    )
    flipped = (upd.rowCount ?? 0) > 0

    const updateResult = await client.query(
      `UPDATE payments
       SET transaction_id = $1, status = 'completed',
           gateway_response = $2, updated_at = NOW()
       WHERE order_id = $3 AND transaction_id = $4 AND payment_gateway = 'razorpay' AND status IN ('pending', 'failed')`,
      [
        args.razorpay_payment_id,
        JSON.stringify({
          razorpay_order_id: args.razorpay_order_id,
          razorpay_payment_id: args.razorpay_payment_id,
          razorpay_signature: args.razorpay_signature,
        }),
        args.orderId,
        args.razorpay_order_id,
      ]
    )

    if (updateResult.rowCount === 0) {
      await client.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response)
         VALUES ($1, 'razorpay', 'razorpay', $2, $3, 'completed', $4)
         ON CONFLICT (transaction_id) DO NOTHING`,
        [
          args.orderId,
          args.razorpay_payment_id,
          order.total_amount,
          JSON.stringify({
            razorpay_order_id: args.razorpay_order_id,
            razorpay_payment_id: args.razorpay_payment_id,
            razorpay_signature: args.razorpay_signature,
          }),
        ]
      )
    }

    await client.query(`DELETE FROM cart_items WHERE user_id = $1 AND COALESCE(saved_for_later, FALSE) = FALSE`, [
      args.userId,
    ])
  })
  await queueAdsConversion(args.orderId, order)
  if (flipped) void afterOrderPlaced(args.orderId)

  const [user, orderItems] = await Promise.all([
    queryOne('SELECT * FROM users WHERE id = $1', [args.userId]),
    queryMany('SELECT * FROM order_items WHERE order_id = $1', [args.orderId]),
  ])

  createDraftInvoice(args.orderId).catch(() => {})

  if (user) {
    const userName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Customer'
    const updatedOrder = await queryOne('SELECT * FROM orders WHERE id = $1', [args.orderId])
    sendOrderConfirmationEmail(user.email, updatedOrder || order, orderItems || []).catch(() => {})
    sendNewOrderNotification(updatedOrder || order, orderItems || [], user).catch(() => {})
    sendPaymentStatusUpdate(
      user.email,
      userName,
      order.order_number,
      args.orderId,
      'paid',
      parseFloat(order.total_amount)
    ).catch(() => {})
    if (user.notification_channel === 'sms' && user.phone) {
      sendOrderConfirmedSMS({
        phone: user.phone,
        orderNumber: order.order_number,
        total: parseFloat(order.total_amount),
      }).catch(() => {})
    }

    recordImplicitSignalsForProducts(
      args.userId,
      (orderItems || []).map((i: any) => i.product_id),
      'purchased'
    ).catch(() => {})

  }

  // Only the call that flipped the order to paid moves money: the webhook may have won the race.
  if (flipped) {
    routeCapturedPayment({
      store: await resolveRequestTenant(),
      paymentId: args.razorpay_payment_id,
      totalAmountInr: parseFloat(order.total_amount),
      orderId: args.orderId,
      orderRef: order.order_number,
    }).catch(() => {})
  }

  return NextResponse.json({
    success: true,
    order: { id: order.id, orderNumber: order.order_number, paymentStatus: 'paid' },
  })
}

export const POST = withApiErrors(post)
