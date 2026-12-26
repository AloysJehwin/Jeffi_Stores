import { ownOrderSql } from '@jeffi/api-contracts'
import { queryOne, queryMany, query } from '@/lib/shared/db'
import { sendOrderAutoCancelledEmail, sendOrderAutoCancelledAdminNotification, sendOrderStatusUpdate } from '@/lib/email'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { logActivity } from '@/lib/shared/activity'
import { upiPaymentOpen } from '@/lib/payments/upi/intents'
import { mayContactBuyer } from '@/lib/marketplace/buyer-contact'
import { cartItemKey, fitToCart, type CartFit } from '@/lib/orders/cart-limit'
import { orderCustomer } from '@/lib/orders/order-customer'
import { moneyText } from '@/lib/orders/store-money'

export const CANCELLABLE_STATUSES = ['pending', 'confirmed', 'processing']

export type CancelReason = 'user_request' | 'auto_cancel_unpaid'

export type CancelResult =
  | { success: true; directCancel: boolean; restoredToCart: boolean; cancelRequested?: boolean; cartFit?: CartFit }
  | { success: false; error: string; status: number }

interface CancelOptions {
  reason: CancelReason
  restoreToCart?: boolean
  /** The customer asking: only an order of theirs (ownOrderSql), with `portal` as the business portal lists them. */
  expectedUserId?: string
  portal?: boolean
}

export async function cancelOrder(orderId: string, opts: CancelOptions): Promise<CancelResult> {
  const order = await queryOne<any>(
    `
    SELECT o.id, o.order_number, o.status, o.payment_status, o.user_id, o.order_type, o.source,
      o.customer_name, o.customer_email, o.total_amount, o.currency, ${ownOrderSql('o', '$2', opts.portal === true)} AS mine,
      json_build_object('email', u.email, 'first_name', u.first_name, 'last_name', u.last_name) AS users
    FROM orders o
    LEFT JOIN users u ON o.user_id = u.id
    WHERE o.id = $1
  `,
    [orderId, opts.expectedUserId ?? null]
  )

  if (!order) {
    return { success: false, error: 'Order not found', status: 404 }
  }

  if (opts.expectedUserId && order.user_id !== opts.expectedUserId && !order.mine) {
    return { success: false, error: 'Order not found', status: 404 }
  }
  const customerId = opts.expectedUserId ?? order.user_id

  if (!CANCELLABLE_STATUSES.includes(order.status)) {
    return {
      success: false,
      error: `Cancellation cannot be requested — current status is "${order.status}"`,
      status: 400,
    }
  }

  const isUnpaidPending =
    order.status === 'pending' && (order.payment_status === 'unpaid' || order.payment_status === 'failed')

  // Only storefront orders time out unpaid; invoices, quotations and admin-made orders wait for payment.
  if (opts.reason === 'auto_cancel_unpaid' && order.source !== 'online') {
    return { success: false, error: 'Only storefront orders are cancelled automatically', status: 409 }
  }
  // Cancelling while a UPI payment is in flight (or its UTR is with staff) would leave money on a cancelled order.
  if (isUnpaidPending && (await upiPaymentOpen(orderId).catch(() => false))) {
    return {
      success: false,
      error: 'A UPI payment for this order is still being confirmed. Please wait a few minutes, or contact the store to cancel.',
      status: 409,
    }
  }

  if (isUnpaidPending) {
    const restoreToCart = opts.restoreToCart === true && order.order_type !== 'direct'

    const orderItems = await queryMany<any>(
      `SELECT oi.product_id, oi.variant_id, oi.sub_variant_id, oi.quantity, oi.unit_price, oi.buy_mode, oi.buy_unit FROM order_items oi
         JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = $1 AND COALESCE(p.is_digital, FALSE) = FALSE`,
      [orderId]
    )

    let cartFit: CartFit | undefined
    if (restoreToCart) {
      cartFit = await fitToCart(customerId, orderItems)
      for (const item of orderItems) {
        if (cartFit.skip.has(cartItemKey(item))) continue
        const existingCartItem = await queryOne<any>(
          `SELECT * FROM cart_items WHERE user_id = $1 AND product_id = $2 AND variant_id IS NOT DISTINCT FROM $3
              AND sub_variant_id IS NOT DISTINCT FROM $4 AND buy_mode = $5`,
          [customerId, item.product_id, item.variant_id || null, item.sub_variant_id || null, item.buy_mode || 'unit']
        )
        if (existingCartItem) {
          await query('UPDATE cart_items SET quantity = cart_items.quantity + $1, updated_at = NOW() WHERE id = $2', [
            item.quantity,
            existingCartItem.id,
          ])
        } else {
          await query(
            `INSERT INTO cart_items (user_id, product_id, variant_id, sub_variant_id, quantity, price_at_addition, buy_mode, buy_unit)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              customerId,
              item.product_id,
              item.variant_id || null,
              item.sub_variant_id || null,
              item.quantity,
              item.unit_price,
              item.buy_mode || 'unit',
              item.buy_unit || null,
            ]
          )
        }
      }
    }

    await query(
      `UPDATE orders SET status = 'cancelled', payment_status = 'cancelled', updated_at = NOW() WHERE id = $1`,
      [orderId]
    )

    if (opts.reason === 'auto_cancel_unpaid') {
      const { email: userEmail, name: userName } = orderCustomer(order)

      let redirectPath = '/products'
      if (order.order_type === 'direct') {
        const firstItem = await queryOne<{ slug: string | null }>(
          `SELECT p.slug FROM order_items oi
           JOIN products p ON p.id = oi.product_id
           WHERE oi.order_id = $1 LIMIT 1`,
          [orderId]
        )
        redirectPath = firstItem?.slug ? `/products/${firstItem.slug}` : '/products'
      } else {
        redirectPath = '/cart'
      }

      if (userEmail && mayContactBuyer(order.source)) {
        sendOrderAutoCancelledEmail(
          userEmail,
          userName,
          order.order_number,
          orderId,
          order.order_type || 'cart',
          parseFloat(order.total_amount),
          redirectPath
        ).catch(() => {})
      }

      sendOrderAutoCancelledAdminNotification(order, redirectPath).catch(() => {})

      if (order.user_id) {
        createAutoTask({
          userId: order.user_id,
          sourceKind: 'abandoned_checkout',
          sourceRefId: orderId,
          title: `Reach out about abandoned checkout #${order.order_number}`,
          description: `Order auto-cancelled (10-min payment window). Total ${moneyText(order.total_amount, order.currency)}. Worth a follow-up.`,
          priority: 'medium',
          dueInDays: 1,
        }).catch(() => {})
      }
    }

    if (customerId) {
      logActivity({
        userId: customerId,
        kind: 'order_status',
        referenceId: orderId,
        referenceType: 'orders',
        summary:
          opts.reason === 'auto_cancel_unpaid'
            ? `Order #${order.order_number} auto-cancelled (payment timeout)`
            : `Cancelled order #${order.order_number}`,
        metadata: { order_status: 'cancelled', reason: opts.reason },
      }).catch(() => {})
    }

    return { success: true, directCancel: true, restoredToCart: restoreToCart, ...(cartFit?.skip.size ? { cartFit } : {}) }
  }

  await query(`UPDATE orders SET status = 'cancel_requested', updated_at = NOW() WHERE id = $1`, [orderId])

  if (customerId) {
    logActivity({
      userId: customerId,
      kind: 'order_status',
      referenceId: orderId,
      referenceType: 'orders',
      summary: `Requested cancellation for #${order.order_number}`,
      metadata: { order_status: 'cancel_requested' },
    }).catch(() => {})
  }

  const { email: userEmail, name: userName } = orderCustomer(order)

  if (userEmail && mayContactBuyer(order.source)) {
    sendOrderStatusUpdate(userEmail, userName, order.order_number, orderId, 'cancel_requested', order.status).catch(
      () => {}
    )
  }

  return { success: true, directCancel: false, restoredToCart: false, cancelRequested: true }
}
