import { NextRequest, NextResponse } from 'next/server'
import { orderAddressSql } from '@jeffi/gst'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { localizeOrderLines } from '@/lib/i18n/content/entities/catalog-read'
import { pendingUpiConfirmation } from '@/lib/payments/upi/intents'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { productLabel } from '@/lib/catalog/product-label'
import { loadOrderAddons } from '@/lib/catalog/product-addons'
import { resolveReturnPolicy } from '@/lib/catalog/return-policy-rules'
import { minReturnDays } from '@/lib/legals/europe'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { z } from 'zod'
import { query, queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser, requireAdminScope } from '@/lib/auth/jwt'
import { listSharedNotesForOrder } from '@/lib/shared/customer-notes'
import { addressChangeBlockReason, hasPendingAddressChange } from '@/lib/orders/address-change'
import { afterPaidByHand } from '@/lib/orders/awaits-payment'
import { paidByHand } from '@/lib/finance/paid-by-hand'
import { sendOrderStatusUpdate, sendPaymentStatusUpdate } from '@/lib/email'
import { generateOrderInvoice, assignInvoiceNumber } from '@/lib/documents/invoice'
import { cancelOrderAwb } from '@/lib/shipping/cancel-awb'
import { logActivity } from '@/lib/shared/activity'
import { deductOrderStock } from '@/lib/orders/inventory-deduct'
import { orderCustomer } from '@/lib/orders/order-customer'
import { orderItemPiecesSql } from '@/lib/orders/unit-conversion'
import { soldUnitPriceSql } from '@/lib/orders/unit-price'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { createAutoTask, completeAutoTask } from '@/lib/shared/auto-tasks'
import { attributeConversion } from '@/lib/shared/marketing'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { parseBody } from '@/lib/shared/validate'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { askAboutOrder } from '@/lib/replies/ask'
import { ORDER_STATUSES, orderLockedError, orderTransitionError, paymentStatusError } from '@/lib/orders/status-flow'
import { marketplaceRefusal } from '@/lib/marketplace/order-guard'
import { afterProcessing } from '@/lib/orders/placement'
import { isPaid } from '@/lib/orders/unpaid'
import {
  notifyOrderConfirmed,
  notifyOrderShipped,
  notifyOrderDelivered,
  notifyAccessGranted,
  notifyOrderCancelled,
  notifyOutForDelivery,
  notifyPaymentFailed,
} from '@/lib/shared/notify'
import { mayContactBuyer } from '@/lib/marketplace/buyer-contact'
import { getTranslations } from 'next-intl/server'
import { withApiErrors } from '@storefront/lib/api-messages'
import { cartItemKey, fitToCart } from '@/lib/orders/cart-limit'
import { cartFitNotice } from '@storefront/lib/cart-fit-notice'
import { withSign } from '@/components/visitor/prices'
import { calendarDay } from '@jeffi/i18n'

const OrderPatchSchema = z.object({
  status: z.string().nullish(),
  payment_status: z.string().nullish(),
  // With "paid": how and on which day the money came in (lib/finance/paid-by-hand).
  payment_mode: z.string().nullish(),
  paid_on: z.string().nullish(),
  batch_assignments: z
    .array(
      z.object({
        order_item_id: z.string().uuid(),
        batch_id: z.string().uuid(),
        qty: z.number().positive(),
      })
    )
    .nullish(),
  serial_assignments: z
    .array(
      z.object({
        order_item_id: z.string().uuid(),
        serial_number: z.string().min(1),
      })
    )
    .nullish(),
  override: z.boolean().nullish(),
  override_reason: z.string().trim().min(10).max(500).nullish(),
})

// An order made from a quotation once kept its subtotal without GST: GST inside its prices, nothing added or taken off,
// and subtotal and GST making up the total. Its goods with GST are its total.
function shownSubtotal(o: any): number {
  const n = (v: unknown) => Number(v) || 0
  const extras = n(o.discount_amount) + n(o.business_discount_amount) + n(o.shipping_amount) + n(o.cod_fee_amount) + n(o.addons_amount)
  const withoutGst = (o.source === 'business' || o.source === 'offline') && o.prices_include_tax !== false && !o.tax_lines &&
    n(o.tax_amount) > 0 && extras === 0 && Math.abs(n(o.subtotal) + n(o.tax_amount) - n(o.total_amount)) < 0.015
  return withoutGst ? n(o.total_amount) : parseFloat(o.subtotal || o.total_amount)
}

async function handleGet(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const t = await getTranslations('account')
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
    }

    const orderId = id
    const isBusiness = authUser.isBusiness === true || request.headers.get('x-auth-portal') === 'business'

    // Plan gate: Basic plan has no returns module — hide return/replacement UI.
    const { currentTenantPlanGate } = await import('@/lib/auth/plan-gate')
    const returnsEnabled = (await currentTenantPlanGate('returns:read')).allowed

    let order: any
    if (isBusiness) {
      const bizUser = await queryOne<{ email: string; phone: string | null }>(
        'SELECT email, phone FROM users WHERE id = $1',
        [authUser.userId]
      )
      const email = bizUser?.email || ''
      const phone = bizUser?.phone || null
      order = await queryOne(
        `
        SELECT o.*,
          ${orderAddressSql('o')} AS shipping_address,
          orig.order_number AS original_order_number
        FROM orders o
        LEFT JOIN orders orig ON orig.id = o.original_order_id
        WHERE o.id = $1 AND o.status != 'draft' AND (
          o.user_id = $2 OR
          (o.source = 'business' AND (o.customer_email = $3 OR ($4::text IS NOT NULL AND o.customer_phone = $4)))
        )
      `,
        [orderId, authUser.userId, email, phone]
      )
    } else {
      order = await queryOne(
        `
        SELECT o.*,
          ${orderAddressSql('o')} AS shipping_address,
          orig.order_number AS original_order_number
        FROM orders o
        LEFT JOIN orders orig ON orig.id = o.original_order_id
        WHERE o.id = $1 AND o.status != 'draft' AND o.user_id = $2
      `,
        [orderId, authUser.userId]
      )
    }

    if (!order) {
      return NextResponse.json({ error: t('errors.orders.notFound') }, { status: 404 })
    }

    const rawItems = await queryMany(
      `
      SELECT oi.id, oi.product_id, oi.product_name, oi.product_sku, oi.variant_name, oi.quantity, ${soldUnitPriceSql()} AS unit_price, oi.total_price, oi.buy_mode, oi.buy_unit,
        oi.is_digital, oi.granted_at, oi.access_revoked_at,
        (SELECT ve.status FROM vault_entitlements ve WHERE ve.order_item_id = oi.id) AS entitlement_status,
        psv.sub_variant_name, psv.sku AS sub_variant_sku,
        json_build_object('slug', p.slug, 'extra_delivery_days', p.extra_delivery_days,
          'fragile', p.fragile, 'hazardous', p.hazardous, 'flammable', p.flammable,
          'product_images',
          COALESCE(
            (SELECT json_agg(pi ORDER BY pi.display_order)
             FROM product_images pi WHERE pi.product_id = p.id),
            '[]'::json
          )
        ) AS products,
        p.return_window_days AS product_return_window_days,
        json_build_object('return_allowed', b.return_allowed, 'return_window_days', b.return_window_days,
          'replacement_allowed', b.replacement_allowed, 'replacement_window_days', b.replacement_window_days) AS brand_policy,
        json_build_object('return_allowed', c.return_allowed, 'return_window_days', c.return_window_days,
          'replacement_allowed', c.replacement_allowed, 'replacement_window_days', c.replacement_window_days) AS category_policy,
        json_build_object('return_allowed', pc.return_allowed, 'return_window_days', pc.return_window_days,
          'replacement_allowed', pc.replacement_allowed, 'replacement_window_days', pc.replacement_window_days) AS parent_policy
      FROM order_items oi
      LEFT JOIN products p ON oi.product_id = p.id
      LEFT JOIN product_sub_variants psv ON oi.sub_variant_id = psv.id
      LEFT JOIN brands b ON p.brand_id = b.id
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN categories pc ON c.parent_category_id = pc.id
      WHERE oi.order_id = $1
      ORDER BY oi.created_at, oi.id
    `,
      [orderId]
    )
    const orderItems = await localizeOrderLines(rawItems, await contentLocaleForRequest(new URL(request.url).searchParams.get('locale')))

    // Pending variant-change request (admin-proposed swap awaiting this customer).
    const pendingVcr = await queryOne<any>(
      `SELECT vcr.id, vcr.order_item_id, vcr.old_unit_price, vcr.new_unit_price, vcr.qty,
              vcr.price_diff, vcr.settlement_type, vcr.status,
              oi.product_name, vcr.old_variant_name, vcr.new_variant_name
       FROM variant_change_requests vcr
       JOIN order_items oi ON oi.id = vcr.order_item_id
       WHERE vcr.order_id = $1 AND vcr.status IN ('pending_customer','awaiting_payment')
       ORDER BY vcr.created_at DESC LIMIT 1`,
      [orderId]
    )

    // Product adjustment waiting for the customer (a tenant DB without the table just hides it).
    let pendingAdjustment: any = null
    try {
      pendingAdjustment = await queryOne<any>(
      `SELECT a.id, a.status, a.settlement_type, a.net_diff, a.old_total, a.new_total, a.razorpay_order_id,
              (SELECT json_agg(json_build_object('action', l.action, 'old', l.old_snapshot, 'new', l.new_line) ORDER BY l.created_at)
                 FROM order_adjustment_lines l WHERE l.adjustment_id = a.id) AS lines
         FROM order_adjustments a
        WHERE a.order_id = $1 AND a.status IN ('pending_customer','awaiting_payment')
        ORDER BY a.created_at DESC LIMIT 1`,
        [orderId]
      )
      // Not paid yet: the card says what they pay instead, never a refund.
      if (pendingAdjustment) pendingAdjustment.unpaid = !isPaid(order.payment_status)
    } catch {
      pendingAdjustment = null
    }

    // A tenant database the schema fan-out has not reached yet must not break the order page,
    // so a failed lookup just hides the address-change feature.
    let addressChange: any = null
    let addressChangeAvailable = true
    try {
      addressChange = await queryOne<any>(
        `SELECT id, status, new_address_snapshot, admin_notes, created_at, reviewed_at
           FROM address_change_requests WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [orderId]
      )
    } catch {
      addressChangeAvailable = false
    }

    const hasDigital = orderItems.some((i: any) => i.is_digital)
    const isAllDigital = orderItems.length > 0 && orderItems.every((i: any) => i.is_digital)
    let vaultUrl: string | null = null
    const itemVaultUrls = new Map<string, string>()
    if (hasDigital) {
      const { vaultLibraryUrl, vaultItemUrl } = await import('@/lib/vault/links')
      vaultUrl = await vaultLibraryUrl()
      for (const i of orderItems as any[]) {
        if (i.is_digital && i.product_id) itemVaultUrls.set(i.id, await vaultItemUrl(i.product_id))
      }
    }

    const addonsByItem = new Map<string, any[]>()
    for (const a of await loadOrderAddons(orderId).catch(() => [])) {
      addonsByItem.set(String(a.order_item_id), [...(addonsByItem.get(String(a.order_item_id)) ?? []), {
        id: a.id, kind: a.kind, name: a.name, description: a.description, durationMonths: a.duration_months,
        coverType: a.cover_type, quantity: Number(a.quantity), unitPrice: Number(a.unit_price), totalPrice: Number(a.total_price),
      }])
    }
    // The shopper's least number of days to return in this store's country; a business buyer has the store's own.
    const minDays = isBusiness ? 0 : minReturnDays((await getStoreRegion()).country)
    const orderDetails = {
      id: order.id,
      orderNumber: order.order_number,
      invoiceNumber: order.invoice_number || null,
      viewToken: order.view_token || null,
      totalAmount: parseFloat(order.total_amount),
      subtotal: shownSubtotal(order),
      taxAmount: parseFloat(order.tax_amount || '0'),
      // The tax a store abroad charged, line by line; null for an Indian order, whose tax is GST.
      taxLines: order.tax_lines ?? null,
      pricesIncludeTax: order.prices_include_tax !== false,
      discountAmount: parseFloat(order.discount_amount || '0'),
      businessDiscountAmount: parseFloat(order.business_discount_amount || '0'),
      shippingAmount: parseFloat(order.shipping_amount || '0'),
      codFeeAmount: parseFloat(order.cod_fee_amount || '0'),
      addonsAmount: parseFloat(order.addons_amount || '0'),
      status: order.status,
      paymentStatus: order.payment_status,
      paymentMode: order.payment_mode || null,
      source: order.source || null,
      // A UTR the customer submitted, waiting for the store to approve it.
      upiConfirmation:
        order.payment_status === 'unpaid' || order.payment_status === 'failed'
          ? await pendingUpiConfirmation(orderId)
              .then(p => (p ? { utr: p.utr, submittedAt: p.submittedAt } : null))
              .catch(() => null)
          : null,
      razorpayQrImageUrl: order.razorpay_qr_image_url || null,
      createdAt: order.created_at,
      updatedAt: order.updated_at,
      deliveredAt: order.delivered_at || null,
      notes: order.notes,
      trackingUrl: order.tracking_url || null,
      awbNumber: order.awb_number || null,
      estimatedDeliveryDate: order.estimated_delivery_date ? calendarDay(order.estimated_delivery_date) : null,
      deliverySpeed: order.delivery_speed || 'standard',
      deliveryPromiseAt: order.delivery_promise_at ? new Date(order.delivery_promise_at).toISOString() : null,
      courierEdd: order.courier_edd ? calendarDay(order.courier_edd) : null,
      originalOrderId: order.original_order_id || null,
      originalOrderNumber: order.original_order_number || null,
      orderType: order.order_type || 'cart',
      shippingAddress: order.shipping_address,
      grantedAt: order.granted_at || null,
      isAllDigital,
      hasDigital,
      vaultUrl,
      items: orderItems.map((item: any) => {
        const policy = resolveReturnPolicy({
          productReturnWindowDays: item.product_return_window_days,
          brand: item.brand_policy,
          category: item.category_policy,
          parent: item.parent_policy,
          minReturnDays: minDays,
        })
        return {
        id: item.id,
        productId: item.product_id,
        productName: item.product_name,
        productSku: item.product_sku || null,
        variantName: item.variant_name || null,
        subVariantName: item.sub_variant_name || null,
        subVariantSku: item.sub_variant_sku || null,
        quantity: item.quantity,
        unitPrice: parseFloat(item.unit_price),
        totalPrice: parseFloat(item.total_price),
        buyMode: item.buy_mode || 'unit',
        buyUnit: item.buy_unit || null,
        addons: addonsByItem.get(String(item.id)) ?? [],
        products: item.products,
        isDigital: !!item.is_digital,
        accessGranted: !!item.is_digital && item.entitlement_status === 'active' && !item.access_revoked_at,
        accessRevoked: !!item.is_digital && (!!item.access_revoked_at || item.entitlement_status === 'revoked'),
        vaultUrl: itemVaultUrls.get(item.id) || null,
        // Returns/replacements are only available on Growth plan and above.
        // Basic plan tenants don't have the returns module — force false so the
        // UI never shows Return/Replace buttons regardless of product settings.
        // Digital lines are never returnable.
        // Same rule as order-time returns (lib/catalog/return-policy-rules.ts).
        returnAllowed: returnsEnabled && !item.is_digital ? policy.return_allowed : false,
        returnWindowDays: policy.return_window_days,
        replacementAllowed: returnsEnabled && !item.is_digital ? policy.replacement_allowed : false,
        replacementWindowDays: policy.replacement_window_days,
        }
      }),
      pendingAdjustment,
      pendingVariantChange: pendingVcr
        ? {
            id: pendingVcr.id,
            productName: orderItems.find((i: any) => i.id === pendingVcr.order_item_id)?.product_name ?? pendingVcr.product_name,
            oldVariantName: pendingVcr.old_variant_name,
            newVariantName: pendingVcr.new_variant_name,
            oldUnitPrice: parseFloat(pendingVcr.old_unit_price),
            newUnitPrice: parseFloat(pendingVcr.new_unit_price),
            qty: parseFloat(pendingVcr.qty),
            priceDiff: parseFloat(pendingVcr.price_diff),
            settlementType: pendingVcr.settlement_type,
            status: pendingVcr.status,
          }
        : null,
      sharedNotes: order.user_id ? await listSharedNotesForOrder(order.user_id, orderId).catch(() => []) : [],
      canChangeAddress: addressChangeAvailable && addressChangeBlockReason(order) === null,
      addressChange: addressChange
        ? {
            id: addressChange.id,
            status: addressChange.status,
            newAddress: addressChange.new_address_snapshot,
            adminNotes: addressChange.admin_notes || null,
            createdAt: addressChange.created_at,
            reviewedAt: addressChange.reviewed_at || null,
          }
        : null,
    }

    return NextResponse.json({ order: orderDetails })
  } catch (error) {
    return NextResponse.json({ error: t('errors.orders.fetchFailed') }, { status: 500 })
  }
}

async function patch(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const admin = await requireAdminScope(request, null)
    if (admin instanceof NextResponse) return admin

    const orderId = id
    const body = await request.json()
    const parsed = parseBody(OrderPatchSchema, body)
    if (!parsed.ok) return parsed.response
    const { status, payment_status, batch_assignments, serial_assignments } = parsed.data
    // gate: orders:write; the packing station moves an order to processing or shipped with packing:write
    const packerMove =
      (status === 'processing' || status === 'shipped') &&
      !payment_status &&
      parsed.data.override !== true &&
      hasScope(admin.role, admin.scopes, 'packing:write')
    if (!hasScope(admin.role, admin.scopes, 'orders:write') && !packerMove) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }
    const wantsOverride = parsed.data.override === true
    const overrideReason = parsed.data.override_reason?.trim() || ''

    if (wantsOverride) {
      if (!isPlatformOwner(admin.role)) {
        return NextResponse.json({ error: 'Only the store owner can override the order status' }, { status: 403 })
      }
      if (!overrideReason) {
        return NextResponse.json(
          { error: 'override_reason is required when overriding (10-500 characters)' },
          { status: 400 }
        )
      }
      if (status && !ORDER_STATUSES.includes(status)) {
        return NextResponse.json({ error: `Unknown order status: ${status}` }, { status: 400 })
      }
    }

    const currentOrder = await queryOne(
      `
      SELECT
        o.order_number, o.status, o.payment_status, o.payment_mode, o.total_amount, o.currency, o.source,
        o.user_id, o.customer_name, o.customer_email, o.gclid, o.gbraid, o.wbraid,
        json_build_object('email', u.email, 'first_name', u.first_name, 'last_name', u.last_name) AS users
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      WHERE o.id = $1
    `,
      [orderId]
    )

    if (!currentOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    // Myntra / AJIO: the marketplace sends the status (and already moved stock); its courier ships.
    if (!wantsOverride && status && status !== currentOrder.status) {
      const refusal = marketplaceRefusal(currentOrder.source, 'status')
      if (refusal) return NextResponse.json({ error: refusal }, { status: 409 })
    }
    if (!wantsOverride && payment_status && payment_status !== currentOrder.payment_status) {
      const refusal = marketplaceRefusal(currentOrder.source, 'payment_status')
      if (refusal) return NextResponse.json({ error: refusal }, { status: 409 })
    }

    const locked = wantsOverride ? null : orderLockedError(currentOrder.status)
    if (locked) return NextResponse.json({ error: locked }, { status: 400 })

    if (!wantsOverride && status) {
      const transition = orderTransitionError(currentOrder.status, status)
      if (transition) return NextResponse.json({ error: transition }, { status: 400 })
    }

    if (payment_status) {
      const payErr = paymentStatusError(currentOrder.payment_status, payment_status, wantsOverride)
      if (payErr) return NextResponse.json({ error: payErr }, { status: 400 })
    }

    const statusChanged = status && status !== currentOrder.status
    const paymentStatusChanged = payment_status && payment_status !== currentOrder.payment_status
    const paid = paymentStatusChanged && payment_status === 'paid' ? await paidByHand(parsed.data) : { via: null, at: null }
    if (!paid) return NextResponse.json({ error: 'Invalid paid_on' }, { status: 400 })

    if (!wantsOverride && statusChanged && status === 'processing' && (await hasPendingAddressChange(orderId))) {
      return NextResponse.json(
        {
          error:
            'The customer has a pending delivery address change request on this order. Approve or reject it before moving the order to processing.',
        },
        { status: 409 }
      )
    }

    // Basic-plan tenants have no inventory module (flag locked off). When off, skip
    // ALL stock validation/deduction/restore so a conversion is never blocked by
    // stock they can't manage — matching the order-create bypass.
    const { inventoryValidationEnabled } = await getFeatureFlags()

    if (statusChanged && status === 'processing' && inventoryValidationEnabled) {
      // An order that already took its stock (a replacement does when it is created) isn't asked for it again.
      const items = await queryMany<any>(
        `SELECT oi.product_id, oi.variant_id, oi.sub_variant_id, oi.quantity, oi.buy_unit, oi.product_name, oi.variant_name,
          ${orderItemPiecesSql()} AS base_qty,
          CASE
            WHEN oi.sub_variant_id IS NOT NULL THEN (SELECT inventory_quantity FROM product_sub_variants WHERE id = oi.sub_variant_id)
            WHEN oi.variant_id IS NOT NULL THEN (SELECT inventory_quantity FROM product_variants WHERE id = oi.variant_id)
            ELSE (SELECT inventory_quantity FROM products WHERE id = oi.product_id)
          END AS inventory_quantity
         FROM order_items oi WHERE oi.order_id = $1 AND oi.is_digital = FALSE
          AND NOT EXISTS (SELECT 1 FROM inventory_transactions it
            WHERE it.reference_type = 'order' AND it.reference_id = oi.order_id AND it.transaction_type = 'sale')`,
        [orderId]
      )
      const insufficient: string[] = []
      for (const item of items) {
        // Pieces: the snapshot, else qty × the bought count unit of the set in force.
        const baseQty = parseFloat(item.base_qty)
        const stock = Number(item.inventory_quantity) || 0
        if (stock < baseQty) {
          insufficient.push(`${productLabel(item)} (available: ${stock}, required: ${baseQty})`)
        }
      }
      if (insufficient.length > 0) {
        return NextResponse.json(
          {
            error: `Insufficient stock for: ${insufficient.join('; ')}. Update inventory before marking as processing.`,
          },
          { status: 400 }
        )
      }
    }

    const updates: string[] = ['updated_at = NOW()']
    const values: any[] = []
    let paramIndex = 1

    if (status) {
      updates.push(`status = $${paramIndex}`)
      values.push(status)
      paramIndex++
    }

    if (payment_status) {
      updates.push(`payment_status = $${paramIndex}`)
      values.push(payment_status)
      paramIndex++
    }

    for (const [column, value] of Object.entries({ paid_via: paid.via, paid_at: paid.at })) {
      if (!value) continue
      updates.push(`${column} = $${paramIndex}`)
      values.push(value)
      paramIndex++
    }

    if (status === 'shipped') {
      updates.push(`shipped_at = COALESCE(shipped_at, NOW())`)
    }

    if (status === 'delivered') {
      updates.push(`delivered_at = NOW()`)
    }

    if (status === 'granted') {
      updates.push(`granted_at = COALESCE(granted_at, NOW())`, `delivered_at = COALESCE(delivered_at, NOW())`)
    }

    values.push(orderId)

    await query(`UPDATE orders SET ${updates.join(', ')} WHERE id = $${paramIndex}`, values)
    // Paid, delivered (COD), cancelled, refunded or returned: keep the Google Ads conversion in step.
    if (statusChanged || paymentStatusChanged) await queueAdsConversion(orderId, currentOrder)
    // A parcel of the store's own carrier is delivered with its order (status button, packing, scan page, assistant).
    if (status === 'delivered') {
      await (await import('@/lib/shipping/manual-tracking')).markManualDelivered(orderId, admin.adminId).catch(() => {})
    }

    // An override skips the transition rules, so it must leave a trail that says who did it
    // and why — otherwise the order history shows a jump no state machine could produce.
    if (wantsOverride) {
      const diff: Record<string, { from: unknown; to: unknown }> = {}
      if (status && status !== currentOrder.status) diff.status = { from: currentOrder.status, to: status }
      if (payment_status && payment_status !== currentOrder.payment_status) {
        diff.payment_status = { from: currentOrder.payment_status, to: payment_status }
      }
      await logAdminAudit({
        adminId: admin.adminId,
        action: 'update',
        entityType: 'order',
        entityId: orderId,
        summary: `Status override on ${currentOrder.order_number}: ${
          Object.entries(diff)
            .map(([k, v]) => `${k} ${v.from} → ${v.to}`)
            .join(', ') || 'no field change'
        }`,
        diff,
        metadata: { override: true, reason: overrideReason, role: admin.role },
        request,
      }).catch(() => {})
    }

    // On cancellation, restore inventory if — and only if — stock was actually
    // deducted (i.e. the order reached 'processing' and has a 'sale' ledger row).
    // restoreOrderStock resets serials to in_stock, reverses batches, and syncs
    // shelf/central qty; it is idempotent (guards on an existing 'return' row).
    // Orders cancelled before processing never deducted, so this is a no-op.
    if (statusChanged && status === 'cancelled' && inventoryValidationEnabled) {
      const sale = await queryOne(
        `SELECT 1 FROM inventory_transactions WHERE reference_type = 'order' AND reference_id = $1 AND transaction_type = 'sale' LIMIT 1`,
        [orderId]
      )
      if (sale) await restoreOrderStock(orderId)
    }

    if (currentOrder.user_id) {
      if (statusChanged) {
        logActivity({
          userId: currentOrder.user_id,
          actorId: admin.adminId,
          kind: 'order_status',
          referenceId: orderId,
          referenceType: 'orders',
          summary: `Order #${currentOrder.order_number}: ${currentOrder.status} → ${status}`,
          metadata: { from: currentOrder.status, to: status, orderNumber: currentOrder.order_number },
        }).catch(() => {})

        // NOTE: cancelling a paid order does NOT auto-refund here. Refunding is a
        // separate, explicit admin step — the "Refund Pending" card (rendered when
        // status='cancelled' && payment_status='paid') calls /api/orders/[id]/refund,
        // which refunds ALL completed payments (initial charge + any variant-change
        // top-ups), not just the first. We therefore leave payment_status untouched
        // (stays 'paid') on cancel so that card surfaces and the admin refunds
        // deliberately. Removing the old auto-refund also fixes the bug where the UI
        // pre-set payment_status='refunded', the auto-refund guard skipped, and the
        // order showed "Refunded" with no money actually returned.

        if (status === 'processing') {
          completeAutoTask('process_confirmed', orderId, { actorAdminId: admin.adminId }).catch(() => {})
          completeAutoTask('stock_short', orderId, { actorAdminId: admin.adminId }).catch(() => {})
        }
        if (status === 'shipped' || status === 'dispatched') {
          completeAutoTask('stuck_processing', orderId, { actorAdminId: admin.adminId }).catch(() => {})
        }
        if (status === 'out_for_delivery' || status === 'delivered') {
          completeAutoTask('stuck_shipment', orderId, { actorAdminId: admin.adminId }).catch(() => {})
        }
        if (status === 'delivered') {
          completeAutoTask('ndr_check', orderId, { actorAdminId: admin.adminId }).catch(() => {})
          if (currentOrder.payment_status === 'cod' || payment_status === 'cod') {
            createAutoTask({
              userId: currentOrder.user_id,
              sourceKind: 'confirm_cod_payment',
              sourceRefId: orderId,
              title: `Confirm COD payment for #${currentOrder.order_number}`,
              description: `Order delivered. Confirm cash collected and update payment_status to paid.`,
              priority: 'medium',
              dueInDays: 1,
            }).catch(() => {})
          }
        }
      }
      if (paymentStatusChanged) {
        logActivity({
          userId: currentOrder.user_id,
          actorId: admin.adminId,
          kind: 'payment_status',
          referenceId: orderId,
          referenceType: 'orders',
          summary: `Order #${currentOrder.order_number} payment: ${currentOrder.payment_status} → ${payment_status}`,
          metadata: { from: currentOrder.payment_status, to: payment_status, orderNumber: currentOrder.order_number },
        }).catch(() => {})

        if (payment_status === 'failed') {
          createAutoTask({
            userId: currentOrder.user_id,
            sourceKind: 'contact_failed_payment',
            sourceRefId: orderId,
            title: `Reach out about failed payment on #${currentOrder.order_number}`,
            description: `Payment failed for ${withSign(String(currentOrder.total_amount), currentOrder.currency)}. Customer may need help retrying.`,
            priority: 'medium',
            dueInDays: 1,
          }).catch(() => {})
        }
        if (payment_status === 'refunded') {
          completeAutoTask('process_refund', orderId, { actorAdminId: admin.adminId }).catch(() => {})
          completeAutoTask('chase_refund', orderId, { actorAdminId: admin.adminId }).catch(() => {})
        }
        if (payment_status === 'paid' && currentOrder.payment_status === 'cod') {
          completeAutoTask('confirm_cod_payment', orderId, { actorAdminId: admin.adminId }).catch(() => {})
        }
        if (payment_status === 'paid' && currentOrder.user_id) {
          attributeConversion(currentOrder.user_id, orderId).catch(() => {})
        }
      }
    }

    if (statusChanged && status === 'processing') {
      // Deduct inventory via the shared helper — the single source of truth for
      // plain / perishable (FEFO) / serialized deduction. It writes ONE ledger
      // row per serial (quantityChange -1), decrements batches per serial, and
      // recomputes central inventory via syncPerishableStock (so serialized/
      // perishable items are NOT double-deducted). Admin batch/serial picker
      // selections are respected; requireSerialAssignments preserves the picker
      // contract for serialized items. Idempotent on re-transition.
      await withTransaction(async client => {
        // Skip deduction on Basic (flag off) — no inventory module, nothing to deduct.
        if (inventoryValidationEnabled) {
          await deductOrderStock(
            orderId,
            {
              batchAssignments: batch_assignments ?? undefined,
              serialAssignments: serial_assignments ?? undefined,
              requireSerialAssignments: true,
            },
            client
          )
        }
      })
      // Number the invoice (document-service, own transaction) once stock is committed. Idempotent.
      await assignInvoiceNumber(null, orderId)
    }
    // "Create the shipment automatically" (Site Controls): register the AWB now; a failure leaves a task.
    const shipment = statusChanged && status === 'processing' ? await afterProcessing(orderId) : null
    if (paymentStatusChanged && payment_status === 'paid' && !statusChanged) await afterPaidByHand(orderId, currentOrder)

    const response = NextResponse.json({ success: true, ...(shipment ? { shipment } : {}) })

    const notify = async () => {
      let invoicePdfBuffer: Buffer | null = null
      const effectivePaymentStatus = payment_status || currentOrder.payment_status

      if (statusChanged && (status === 'confirmed' || status === 'processing') && effectivePaymentStatus === 'paid') {
        try {
          invoicePdfBuffer = await generateOrderInvoice(orderId)
        } catch {}
      }

      const effectiveStatus = status || currentOrder.status
      if (
        paymentStatusChanged &&
        payment_status === 'paid' &&
        (effectiveStatus === 'confirmed' || effectiveStatus === 'processing')
      ) {
        if (!invoicePdfBuffer) {
          try {
            invoicePdfBuffer = await generateOrderInvoice(orderId)
          } catch {}
        }
      }

      const { email: userEmail, name: userName } = orderCustomer(currentOrder)

      if (statusChanged && status === 'cancelled') {
        const orderWithAwb = await queryOne<{ awb_number: string | null; shipping_provider?: string | null; provider_order_id?: string | null; provider_shipment_id?: string | null; shipment_status?: string | null }>(
          'SELECT awb_number, shipping_provider, provider_order_id, provider_shipment_id, shipment_status FROM orders WHERE id = $1',
          [orderId]
        )
        if (orderWithAwb?.awb_number) {
          await cancelOrderAwb(orderWithAwb.awb_number, undefined, orderWithAwb).catch(() => {})
        }
      }

      if (userEmail && mayContactBuyer(currentOrder.source)) {
        if (statusChanged) {
          await sendOrderStatusUpdate(
            userEmail,
            userName,
            currentOrder.order_number,
            orderId,
            status,
            currentOrder.status,
            invoicePdfBuffer
          ).catch(() => {})
          // SMS / WhatsApp per customer preference — covers all status transitions
          const uid = currentOrder.user_id
          const on = currentOrder.order_number
          if (status === 'confirmed' || status === 'processing') {
            notifyOrderConfirmed(uid, on, parseFloat(currentOrder.total_amount)).catch(() => {})
          } else if (status === 'shipped') {
            const awb = await queryOne<{ awb_number: string | null; courier_name?: string | null }>('SELECT awb_number, courier_name FROM orders WHERE id = $1', [
              orderId,
            ])
            // India's default courier; abroad only a carrier staff named, else the notice says none.
            const courier = awb?.courier_name || ((await getStoreRegion()).isIndia ? 'Delhivery' : null)
            notifyOrderShipped(uid, on, courier, awb?.awb_number || null).catch(() => {})
          } else if (status === 'out_for_delivery') {
            notifyOutForDelivery(uid, on).catch(() => {})
          } else if (status === 'delivered') {
            notifyOrderDelivered(uid, on).catch(() => {})
          } else if (status === 'granted') {
            notifyAccessGranted(uid, on).catch(() => {})
          } else if (status === 'cancelled') {
            notifyOrderCancelled(uid, on).catch(() => {})
          }
        }
        if (paymentStatusChanged) {
          // A failed payment asks the customer to pay again: their reply comes back to the order.
          const tell = async () => {
            await sendPaymentStatusUpdate(
              userEmail,
              userName,
              currentOrder.order_number,
              orderId,
              payment_status,
              parseFloat(currentOrder.total_amount)
            ).catch(() => {})
            if (payment_status === 'failed') {
              await notifyPaymentFailed(currentOrder.user_id, currentOrder.order_number).catch(() => {})
            }
          }
          await (payment_status === 'failed' ? askAboutOrder('payment_failed', orderId, tell) : tell())
        }
      }
    }

    notify().catch(() => {})
    return response
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to update order' }, { status: 500 })
  }
}

async function handleDelete(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const t = await getTranslations('account')
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
    }

    const order = await queryOne<{
      id: string
      status: string
      payment_status: string
      committed_payment_count: number
    }>(
      `SELECT o.id, o.status, o.payment_status,
        (SELECT COUNT(*) FROM payments p WHERE p.order_id = o.id AND p.status NOT IN ('pending', 'failed'))::int AS committed_payment_count
       FROM orders o
       WHERE o.id = $1 AND o.user_id = $2`,
      [id, authUser.userId]
    )

    if (!order) {
      return NextResponse.json({ error: t('errors.orders.notFound') }, { status: 404 })
    }

    if (order.status !== 'pending' || order.payment_status !== 'unpaid' || order.committed_payment_count > 0) {
      return NextResponse.json({ error: t('errors.orders.cannotDelete') }, { status: 400 })
    }

    const orderItems = await queryMany<{
      product_id: string
      variant_id: string | null
      sub_variant_id: string | null
      quantity: string
      unit_price: string
      buy_mode: string
      buy_unit: string | null
    }>(
      `SELECT oi.product_id, oi.variant_id, oi.sub_variant_id, oi.quantity, oi.unit_price, oi.buy_mode, oi.buy_unit
       FROM order_items oi JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = $1 AND COALESCE(p.is_digital, FALSE) = FALSE`,
      [id]
    )
    const cartFit = await fitToCart(authUser.userId, orderItems)
    for (const item of orderItems) {
      if (cartFit.skip.has(cartItemKey(item))) continue
      const existing = await queryOne<{ id: string }>(
        `SELECT id FROM cart_items WHERE user_id = $1 AND product_id = $2 AND variant_id IS NOT DISTINCT FROM $3 AND sub_variant_id IS NOT DISTINCT FROM $4 AND buy_mode = $5`,
        [
          authUser.userId,
          item.product_id,
          item.variant_id || null,
          item.sub_variant_id || null,
          item.buy_mode || 'unit',
        ]
      )
      if (existing) {
        await query(`UPDATE cart_items SET quantity = $1, price_at_addition = $2, updated_at = NOW() WHERE id = $3`, [
          item.quantity,
          item.unit_price,
          existing.id,
        ])
      } else {
        await query(
          `INSERT INTO cart_items (user_id, product_id, variant_id, sub_variant_id, quantity, price_at_addition, buy_mode, buy_unit) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            authUser.userId,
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

    await query('DELETE FROM orders WHERE id = $1 AND user_id = $2', [id, authUser.userId])

    const notice = await cartFitNotice(cartFit)
    return NextResponse.json({ success: true, deleted: true, ...(notice ? { notice, leftOut: cartFit.names } : {}) })
  } catch (err) {
    return NextResponse.json({ error: t('errors.orders.deleteFailed') }, { status: 500 })
  }
}

export const GET = withApiErrors(handleGet)
export const PATCH = withApiErrors(patch)
export const DELETE = withApiErrors(handleDelete)
