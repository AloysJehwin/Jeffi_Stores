import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query } from '@/lib/shared/db'
import { providerForOrder } from '@/lib/shipping/providers'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { refundEstimateForAwbs } from '@/lib/payments/wallet'
import { rankOf, type ShipmentStatus } from '@/lib/shipping/shipment-status'
import { adminApi } from '@/lib/i18n/api-text'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const tenantId = await billingTenantId()
    const order = await queryOne<{ awb_number: string | null; order_number: string; shipment_status: string | null; shipping_provider: string | null; provider_order_id: string | null; provider_shipment_id: string | null }>(
      'SELECT awb_number, order_number, shipment_status, shipping_provider, provider_order_id, provider_shipment_id FROM orders WHERE id = $1',
      [id]
    )

    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
    if (!order.awb_number) return NextResponse.json({ error: await adminApi('noAwbNumberForThisOrder') }, { status: 404 })

    const provider = providerForOrder(order)
    const result = await provider.cancelShipment(
      { awb: order.awb_number, providerOrderId: order.provider_order_id, providerShipmentId: order.provider_shipment_id },
      tenantId
    )
    if (!result.ok) {
      if (result.error.includes('API key not configured')) return NextResponse.json({ error: await adminApi('delhiveryApiKeyNotConfigured') }, { status: 503 })
      return NextResponse.json({ error: result.error, details: result.details }, { status: 502 })
    }
    const data = result.raw

    const cancelledAwb = order.awb_number
    await query(`UPDATE orders SET awb_number = NULL, updated_at = NOW() WHERE id = $1`, [id])

    // Pre-pickup cancel releases the wallet hold. After pickup the carrier turns it into an RTO and
    // still bills it, so the hold stays until the billing true-up.
    const prePickup = rankOf((order.shipment_status ?? null) as ShipmentStatus | null) < rankOf('picked_up')
    if (prePickup) await refundEstimateForAwbs({ tenantId, awbs: [cancelledAwb] }).catch(() => {})

    return NextResponse.json({ success: true, waybill: cancelledAwb, raw: data })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
