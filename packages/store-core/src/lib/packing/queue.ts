import { orderAddressJoinSql } from '@jeffi/gst'
import { awaitsPayment, leavesUnpaid } from '@/lib/orders/awaits-payment'
import { queryMany, queryOne } from '@/lib/shared/db'

/** The warehouse a line ships from: its own, else the order's, else the default one. */
export const LINE_WH = `COALESCE(oi.warehouse_id, o.warehouse_id, (SELECT w.id FROM warehouses w WHERE w.is_default AND w.is_active ORDER BY w.created_at LIMIT 1))`

export interface PackWarehouse {
  id: string
  code: string
  name: string
  isDefault: boolean
}

export async function listPackWarehouses(): Promise<PackWarehouse[]> {
  const rows = await queryMany(`SELECT id, code, name, is_default FROM warehouses WHERE is_active ORDER BY is_default DESC, name`)
  return rows.map(r => ({ id: r.id, code: r.code, name: r.name, isDefault: !!r.is_default }))
}

export async function defaultWarehouseId(): Promise<string | null> {
  const r = await queryOne<{ id: string }>(`SELECT id FROM warehouses WHERE is_default AND is_active ORDER BY created_at LIMIT 1`)
  return r?.id ?? null
}

export interface QueueRow {
  id: string
  orderNumber: string
  firstName: string
  city: string | null
  lines: number
  units: number
  createdAt: string
  ageMinutes: number
  paymentMode: string | null
  isCod: boolean
  /** Goes out unpaid (on credit). */
  unpaid: boolean
  hasNote: boolean
  hasGift: boolean
  status: string
  /** Opened on the bench and left mid-pack: resumes where it stopped. */
  draft: boolean
}

export const WAITING_STATUSES = ['confirmed', 'processing']

/** Orders waiting for a bench in a warehouse: drafts (left mid-pack) first, then oldest first. Not ready, so not here: orders not confirmed, and those still to be paid in advance. */
export async function packQueue(warehouseId: string): Promise<QueueRow[]> {
  const rows = await queryMany(
    `SELECT o.id, o.order_number, o.status, o.payment_mode, o.payment_status, o.notes, o.created_at,
            COALESCE(NULLIF(split_part(COALESCE(o.customer_name, sa.full_name, ''), ' ', 1), ''), '') AS first_name,
            sa.city,
            COUNT(*)::int AS lines, COALESCE(SUM(oi.quantity), 0)::float AS units,
            EXTRACT(EPOCH FROM (NOW() - o.created_at)) / 60 AS age_min,
            EXISTS (SELECT 1 FROM pack_sessions ps WHERE ps.order_id = o.id AND ps.warehouse_id = $1 AND ps.status = 'packing') AS draft
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id AND oi.is_digital IS NOT TRUE
       ${orderAddressJoinSql('sa', 'o')}
      WHERE o.status = ANY($2::text[]) AND NOT ${awaitsPayment()}
        AND ${LINE_WH} = $1
        AND NOT EXISTS (SELECT 1 FROM pack_sessions ps WHERE ps.order_id = o.id AND ps.warehouse_id = $1 AND ps.status NOT IN ('cancelled', 'packing'))
      GROUP BY o.id, sa.full_name, sa.city
      ORDER BY draft DESC, o.created_at ASC
      LIMIT 200`,
    [warehouseId, WAITING_STATUSES]
  )
  return rows.map(r => ({
    id: r.id,
    orderNumber: r.order_number,
    firstName: r.first_name,
    city: r.city ?? null,
    lines: r.lines,
    units: Number(r.units),
    createdAt: r.created_at,
    ageMinutes: Math.max(0, Math.round(Number(r.age_min))),
    paymentMode: r.payment_mode ?? null,
    isCod: r.payment_mode === 'cod' && r.payment_status !== 'cod_collected',
    unpaid: leavesUnpaid(r),
    hasNote: !!(r.notes && String(r.notes).trim()),
    hasGift: /gift/i.test(r.notes ?? ''),
    status: r.status,
    draft: !!r.draft,
  }))
}

export interface PickBin {
  bin: string
  items: { productId: string; variantId: string | null; name: string; sku: string | null; qty: number; orders: string[] }[]
}

/** The queue's units grouped by the shelf bin to pick them from: the bin a deducted order's stock came off, else the
 *  fullest one in the warehouse; "" = no bin. */
export async function pickList(warehouseId: string): Promise<PickBin[]> {
  const rows = await queryMany(
    `SELECT oi.product_id, oi.variant_id, MAX(oi.product_name) AS name, MAX(oi.product_sku) AS sku,
            SUM(oi.quantity)::float AS qty, array_agg(DISTINCT o.order_number) AS orders,
            COALESCE(
              (SELECT sl.display_code FROM shelf_stock_transactions t JOIN shelf_locations sl ON sl.id = t.location_id
                WHERE t.reference_id = ANY(array_agg(o.id)) AND t.reason = 'sale' AND sl.warehouse_id = $1 AND t.product_id = oi.product_id
                  AND (oi.variant_id IS NULL OR t.variant_id IS NOT DISTINCT FROM oi.variant_id)
                ORDER BY t.quantity_change LIMIT 1),
              (SELECT sl.display_code FROM shelf_stock ss JOIN shelf_locations sl ON sl.id = ss.location_id
                WHERE sl.warehouse_id = $1 AND ss.quantity > 0 AND ss.product_id = oi.product_id
                  AND (oi.variant_id IS NULL OR ss.variant_id IS NOT DISTINCT FROM oi.variant_id)
                ORDER BY ss.quantity DESC LIMIT 1)) AS bin
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id AND oi.is_digital IS NOT TRUE
      WHERE o.status = ANY($2::text[]) AND NOT ${awaitsPayment()} AND ${LINE_WH} = $1
        AND NOT EXISTS (SELECT 1 FROM pack_sessions ps WHERE ps.order_id = o.id AND ps.warehouse_id = $1 AND ps.status <> 'cancelled')
      GROUP BY oi.product_id, oi.variant_id`,
    [warehouseId, WAITING_STATUSES]
  )
  const bins = new Map<string, PickBin>()
  for (const r of rows) {
    const key = r.bin ?? ''
    const bin: PickBin = bins.get(key) ?? { bin: key, items: [] }
    bin.items.push({ productId: r.product_id, variantId: r.variant_id ?? null, name: r.name, sku: r.sku ?? null, qty: Number(r.qty), orders: r.orders })
    bins.set(key, bin)
  }
  // Walk order: bins alphabetically, no-bin items last.
  return [...bins.values()].sort((a, b) => (a.bin === '' ? 1 : b.bin === '' ? -1 : a.bin.localeCompare(b.bin)))
}
