import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { cancelDelhiveryShipment } from '@/lib/shipping/delhivery'
import { providerForOrder } from '@/lib/shipping/providers'
import { rankOf, type ShipmentStatus } from '@/lib/shipping/shipment-status'

/** Cancels the AWB with the carrier the order shipped on, clears it from the order and releases a pre-pickup wallet hold. Throws when the carrier refuses. */
type OrderShipRef = { shipping_provider?: string | null; provider_order_id?: string | null; provider_shipment_id?: string | null; shipment_status?: string | null }

/** `hint` is the order row when the caller already has it (saves a lookup). */
export async function cancelOrderAwb(awb: string, tenantId?: string, hint?: OrderShipRef | null): Promise<void> {
  const order = hint ?? await queryOne<OrderShipRef>(
    `SELECT shipping_provider, provider_order_id, provider_shipment_id, shipment_status FROM orders WHERE awb_number = $1 LIMIT 1`,
    [awb]
  ).catch(() => null)
  const provider = providerForOrder(order)
  if (provider.id === 'delhivery') return cancelDelhiveryShipment(awb, tenantId)

  const tid = tenantId ?? (await billingTenantId())
  const r = await provider.cancelShipment({ awb, providerOrderId: order?.provider_order_id, providerShipmentId: order?.provider_shipment_id }, tid)
  if (!r.ok) throw new Error(`${r.error}${r.details ? `: ${r.details}` : ''}`)
  await query('UPDATE orders SET awb_number = NULL WHERE awb_number = $1', [awb])
  if (tid && rankOf((order?.shipment_status ?? null) as ShipmentStatus | null) < rankOf('picked_up')) {
    const { refundEstimateForAwbs } = await import('@/lib/payments/wallet')
    await refundEstimateForAwbs({ tenantId: tid, awbs: [awb] }).catch(() => {})
  }
}
