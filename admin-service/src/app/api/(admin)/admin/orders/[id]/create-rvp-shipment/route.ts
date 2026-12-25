import { NextRequest, NextResponse } from 'next/server'
import { orderAddressJoinSql } from '@jeffi/gst'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import { providerForOrder } from '@/lib/shipping/providers'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { checkWalletForShipment, chargeDeliveryEstimate } from '@/lib/payments/wallet'
import { resolveShippingAccount } from '@/lib/shipping/delhivery-account'
import { fallbackShippingRate } from '@/lib/shipping/shipping'
import { orderItemFactorSql } from '@/lib/orders/unit-conversion'
import { marketplaceRefusal } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const tenantId = await billingTenantId()
    const order = await queryOne<any>(
      `
      SELECT
        o.id, o.order_number, o.status, o.total_amount, o.created_at, o.source, o.shipping_provider,
        sa.full_name, sa.address_line1, sa.address_line2, sa.landmark,
        sa.city, sa.state, sa.postal_code, sa.phone AS consignee_phone,
        u.email AS user_email
      FROM orders o
      ${orderAddressJoinSql('sa', 'o')}
      LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = $1
    `,
      [id]
    )

    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
    const marketplace = marketplaceRefusal(order.source, 'return_pickup')
    if (marketplace) return NextResponse.json({ error: marketplace }, { status: 409 })

    if (order.status !== 'return_approved') {
      return NextResponse.json({ error: `Cannot create RVP — order status is "${order.status}"` }, { status: 400 })
    }

    const provider = providerForOrder(order)
    const account = await resolveShippingAccount(tenantId, provider.id)
    if (!account.ok) return NextResponse.json({ error: account.error }, { status: 409 })

    // Return destination: honour the posted warehouse only if it belongs to this account's
    // warehouses (cross-validated against the carrier's list); otherwise fall back to the tenant
    // default, so a bad or foreign warehouse name can never reach the carrier.
    const requested = String((await request.json().catch(() => ({})))?.pickupLocation || '').trim()
    const warehouses = await provider.pickupLocations.list(tenantId).catch(() => [])
    const returnWarehouse = (requested && warehouses.find(w => w.name === requested)) || warehouses[0] || undefined

    const pin = order.postal_code
    if (!pin || !/^\d{6}$/.test(pin)) {
      return NextResponse.json({ error: 'Order has invalid or missing delivery pincode' }, { status: 422 })
    }

    const returnRequest = await queryOne<any>(
      `SELECT id, type, rvp_awb_number FROM return_requests
       WHERE order_id = $1 AND status NOT IN ('rejected', 'completed')
       ORDER BY created_at DESC LIMIT 1`,
      [id]
    )

    if (!returnRequest) {
      return NextResponse.json({ error: 'No active return request found for this order' }, { status: 404 })
    }

    if (returnRequest.rvp_awb_number) {
      return NextResponse.json(
        { error: 'RVP shipment already created', awb: returnRequest.rvp_awb_number },
        { status: 409 }
      )
    }

    const consigneeName = order.full_name || 'Customer'
    const rawPhone = (order.consignee_phone || '9999999999').replace(/\D/g, '')
    const consigneePhone = rawPhone.length === 12 && rawPhone.startsWith('91') ? rawPhone.slice(2) : rawPhone.slice(-10)
    const address = [order.address_line1, order.address_line2, order.landmark].filter(Boolean).join(', ')
    const invoiceRef = `${order.order_number || order.id.slice(0, 12)}-${Date.now()}`
    const totalAmount = String(round2(Number(order.total_amount)))
    const orderDate = new Date(order.created_at).toISOString().slice(0, 10)

    const orderItems = await queryOne<{ total_weight: number; total_qty: number }>(
      `
      SELECT
        COALESCE(SUM(COALESCE(oi.weight_grams, pv.weight_grams, p.weight_grams, 500) * COALESCE(oi.base_quantity, oi.quantity::numeric * COALESCE(${orderItemFactorSql()}, 1))), 500) AS total_weight,
        COALESCE(SUM(oi.quantity::numeric), 1) AS total_qty
      FROM order_items oi
      LEFT JOIN products p ON p.id = oi.product_id
      LEFT JOIN product_variants pv ON pv.id = oi.variant_id
      WHERE oi.order_id = $1
    `,
      [id]
    )

    const weightKg = Math.max(0.1, Math.round((orderItems?.total_weight || 500) / 10) / 100)
    const quantity = Math.max(1, Math.round(orderItems?.total_qty || 1))

    // Reverse leg is charged a rate-card estimate at AWB creation (netted later by rvp-charge or the
    // billing CSV). Checked before the AWB exists so an unpaid pickup is never created.
    let estimateInr = 0
    if (account.mode === 'platform') {
      estimateInr = fallbackShippingRate({
        chargedWeightGrams: weightKg * 1000,
        originPin: pin,
        destinationPin: String(returnWarehouse?.pin || pin),
        cartonCount: 1,
      }).charge
      const check = await checkWalletForShipment({ tenantId, estimateInr, what: 'this return pickup', carrier: provider.id })
      if (!check.ok) {
        return NextResponse.json(
          { error: check.error, neededInr: check.neededInr, balanceInr: check.balanceInr, floorInr: check.floorInr },
          { status: 402 }
        )
      }
    }

    let rvp
    try {
      rvp = await provider.createReverseShipment({
        tenantId,
        invoiceRef,
        orderRef: order.order_number,
        orderDate,
        consignee: { name: consigneeName, phone: consigneePhone, address, city: order.city || '', state: order.state || '', pin },
        totalAmount: Number(totalAmount),
        weightKg,
        quantity,
        productDesc: 'Hardware / Fasteners',
        returnWarehouse,
      })
    } catch (e: any) {
      if (/not configured/i.test(e?.message || '')) return NextResponse.json({ error: await adminApi('delhiveryApiKeyNotConfigured') }, { status: 503 })
      throw e
    }
    const awb = rvp.awb

    if (account.mode === 'platform') {
      const charge = await chargeDeliveryEstimate({
        tenantId,
        carrier: provider.id,
        kind: 'rvp',
        items: [{ awb, orderRef: order.order_number, estimateInr }],
      })
      if (!charge.ok) {
        const cancelled = await provider
          .cancelShipment({ awb, providerOrderId: rvp.providerOrderId, providerShipmentId: rvp.providerShipmentId }, tenantId)
          .then(r => r.ok)
          .catch(() => false)
        return NextResponse.json(
          {
            error: cancelled
              ? charge.error
              : `${charge.error} RVP AWB ${awb} was created but could not be cancelled automatically — cancel it in ${provider.label}.`,
          },
          { status: 402 }
        )
      }
    }

    await query(`UPDATE return_requests SET rvp_awb_number = $1, rvp_created_at = NOW() WHERE id = $2`, [
      awb,
      returnRequest.id,
    ])

    return NextResponse.json({ awb, message: await adminApi('rvpShipmentCreatedAwb', { awb: String(awb) }) })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
