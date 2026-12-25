import { queryMany } from '@/lib/shared/db'
import { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'
import type { DispatchStage } from './types'

export interface DispatchRow {
  sessionId: string
  orderId: string
  orderNumber: string
  orderStatus: string
  customerName: string
  city: string | null
  warehouseId: string | null
  warehouseName: string | null
  provider: string | null
  awbs: string[]
  /** Sent with the store's own carrier: no label of ours to print. */
  ownCarrier: boolean
  packageCount: number
  weightGrams: number
  packedAt: string | null
  packerName: string | null
  stage: DispatchStage
}

const SHIPPED_STATUSES = ['picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'rto_initiated', 'rto_in_transit', 'rto_out_for_return', 'rto_delivered']

/** A parcel's column: handed over beats awaiting pickup beats labelled beats packed. */
export function stageOf(r: { status: string; handedOverAt: string | null; shipmentStatus: string | null; inPickupRequest: boolean }): DispatchStage {
  if (r.handedOverAt || r.status === 'handed_over' || (r.shipmentStatus && SHIPPED_STATUSES.includes(r.shipmentStatus))) return 'handed_over'
  if (r.status === 'awaiting_pickup' || r.inPickupRequest) return 'awaiting_pickup'
  if (r.status === 'labelled') return 'labelled'
  return 'packed'
}

export async function dispatchBoard(warehouseId?: string | null): Promise<DispatchRow[]> {
  const rows = await queryMany(
    `SELECT ps.id, ps.order_id, ps.warehouse_id, ps.status, ps.packed_at, ps.handed_over_at,
            o.order_number, o.status AS order_status, o.awb_number AS order_awb, o.shipping_provider AS order_provider, o.shipment_status,
            COALESCE(NULLIF(o.customer_name, ''), sa.full_name, '') AS customer_name,
            COALESCE(sa.city, o.shipping_address_snapshot->>'city') AS city,
            w.name AS warehouse_name,
            (SELECT TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = ps.packer_id) AS packer_name,
            COALESCE((SELECT array_agg(op.awb_number ORDER BY op.package_no) FILTER (WHERE op.awb_number IS NOT NULL) FROM order_packages op WHERE op.pack_session_id = ps.id), '{}') AS awbs,
            (SELECT COUNT(*)::int FROM order_packages op WHERE op.pack_session_id = ps.id) AS package_count,
            COALESCE((SELECT SUM(op.weight_grams) FROM order_packages op WHERE op.pack_session_id = ps.id), 0)::int AS weight_grams,
            (SELECT op.provider FROM order_packages op WHERE op.pack_session_id = ps.id AND op.provider IS NOT NULL LIMIT 1) AS provider
       FROM pack_sessions ps
       JOIN orders o ON o.id = ps.order_id
       LEFT JOIN addresses sa ON sa.id = o.shipping_address_id
       LEFT JOIN warehouses w ON w.id = ps.warehouse_id
      WHERE ps.status IN ('packed','labelled','awaiting_pickup','handed_over')
        AND ($1::uuid IS NULL OR ps.warehouse_id = $1)
        AND (ps.status <> 'handed_over' OR COALESCE(ps.handed_over_at, ps.updated_at) > NOW() - INTERVAL '3 days')
      ORDER BY ps.packed_at DESC NULLS LAST
      LIMIT 500`,
    [warehouseId ?? null]
  )
  const allAwbs = rows.flatMap(r => (r.awbs.length ? r.awbs : r.order_awb ? [r.order_awb] : []))
  const inPickup = new Set<string>(
    allAwbs.length
      ? (await queryMany(`SELECT DISTINCT unnest(awbs) AS awb FROM delhivery_pickup_requests WHERE cancelled_at IS NULL AND awbs && $1::text[]`, [allAwbs])).map(r => r.awb)
      : []
  )
  const out = rows.map(r => {
    const awbs: string[] = r.awbs.length ? r.awbs : r.order_awb ? [r.order_awb] : []
    return {
      sessionId: r.id,
      orderId: r.order_id,
      orderNumber: r.order_number,
      orderStatus: r.order_status,
      customerName: r.customer_name,
      city: r.city ?? null,
      warehouseId: r.warehouse_id ?? null,
      warehouseName: r.warehouse_name ?? null,
      provider: r.provider ?? (awbs.length ? 'delhivery' : null),
      awbs,
      ownCarrier: r.order_provider === MANUAL_PROVIDER_ID,
      packageCount: r.package_count,
      weightGrams: r.weight_grams,
      packedAt: r.packed_at ?? null,
      packerName: r.packer_name || null,
      stage: stageOf({ status: r.status, handedOverAt: r.handed_over_at, shipmentStatus: r.shipment_status, inPickupRequest: awbs.some(a => inPickup.has(a)) }),
    } satisfies DispatchRow
  })
  return out
}
