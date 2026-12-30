import { orderAddressJoinSql } from '@jeffi/gst'
import { adminApi } from '@/lib/i18n/api-text'
import { queryMany, queryOne } from '@/lib/shared/db'
import { presignObjectGet } from '@/lib/shared/s3'
import { awaitsPayment, leavesUnpaid } from '@/lib/orders/awaits-payment'
import { orderItemFactorSql, orderItemUnitSql } from '@/lib/orders/unit-conversion'
import { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'
import { listBoxes } from './boxes'
import { LINE_WH, WAITING_STATUSES, defaultWarehouseId } from './queue'
import { SESSION_COLS, isOpen, sessionFromRow } from './session-core'
import { getPackingSettings } from './settings'
import { tallyLines } from './logic'
import { PackingError, type PackBox, type PackEventRow, type PackItem, type PackPhoto, type PackageRow, type PackingSettings, type SessionRow, type Tally } from './types'

/** Opens the order's session for a warehouse, or resumes the existing one. */
export async function openSession(orderId: string, adminId: string, warehouseId?: string | null): Promise<{ session: SessionRow; created: boolean }> {
  const order = await queryOne<{ id: string; status: string; warehouse_id: string | null; awaits_payment: boolean }>(
    `SELECT id, status, warehouse_id, ${awaitsPayment()} AS awaits_payment FROM orders o WHERE id = $1`,
    [orderId]
  )
  if (!order) throw new PackingError('Order not found', 404)
  const wh = warehouseId || order.warehouse_id || (await defaultWarehouseId())
  const find = () => queryOne(`SELECT ${SESSION_COLS} FROM pack_sessions WHERE order_id = $1 AND warehouse_id IS NOT DISTINCT FROM $2 AND status <> 'cancelled'`, [orderId, wh])
  const existing = await find()
  const session = existing && sessionFromRow(existing)
  // A box sealed before the payment came in question stays reachable; packing itself waits.
  if (session && !(order.awaits_payment && isOpen(session))) return { session, created: false }
  if (order.awaits_payment) throw new PackingError(await adminApi('packing.awaitsPayment'), 409)
  if (!WAITING_STATUSES.includes(order.status)) throw new PackingError(`Order is ${order.status}; only confirmed or processing orders can be packed`, 409)
  const lines = await queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.order_id = $1 AND oi.is_digital IS NOT TRUE AND ${LINE_WH} IS NOT DISTINCT FROM $2`, [orderId, wh])
  if (!lines?.n) throw new PackingError('Nothing to pack for this warehouse', 422)
  try {
    const row = await queryOne(`INSERT INTO pack_sessions (order_id, warehouse_id, packer_id) VALUES ($1, $2, $3) RETURNING ${SESSION_COLS}`, [orderId, wh, adminId])
    return { session: sessionFromRow(row), created: true }
  } catch (e: any) {
    // Two benches opened it at once: take the one that won.
    if (e?.code === '23505') {
      const row = await find()
      if (row) return { session: sessionFromRow(row), created: false }
    }
    throw e
  }
}

export interface BenchOrder {
  id: string
  orderNumber: string
  status: string
  customerName: string
  city: string | null
  paymentMode: string | null
  isCod: boolean
  codAmount: number
  /** Goes out unpaid (on credit). */
  unpaid: boolean
  notes: string | null
  hasGift: boolean
  invoiceNumber: string | null
  awbNumber: string | null
  /** Sent with the store's own carrier: no label of ours to print. */
  ownCarrier: boolean
  userId: string | null
}

export interface BenchPayload {
  session: SessionRow
  warehouse: { id: string; name: string; code: string } | null
  packerName: string | null
  order: BenchOrder
  items: PackItem[]
  events: PackEventRow[]
  tally: Tally
  packages: PackageRow[]
  photos: PackPhoto[]
  boxes: PackBox[]
  settings: PackingSettings
  /** What the processing PATCH needs to deduct the scanned lots and serials. */
  assignments: { batch_assignments: { order_item_id: string; batch_id: string; qty: number }[]; serial_assignments: { order_item_id: string; serial_number: string }[] }
}

export const eventFromRow = (r: any): PackEventRow => ({
  id: r.id,
  kind: r.kind,
  orderItemId: r.order_item_id ?? null,
  code: r.code ?? null,
  quantity: Number(r.quantity),
  payload: r.payload ?? null,
  adminId: r.admin_id ?? null,
  undoneAt: r.undone_at ?? null,
  createdAt: r.created_at,
})

export const packageFromRow = (r: any): PackageRow => ({
  id: r.id,
  packageNo: Number(r.package_no),
  boxId: r.box_id ?? null,
  lengthCm: r.length_cm == null ? null : Number(r.length_cm),
  breadthCm: r.breadth_cm == null ? null : Number(r.breadth_cm),
  heightCm: r.height_cm == null ? null : Number(r.height_cm),
  weightGrams: r.weight_grams == null ? null : Number(r.weight_grams),
  awbNumber: r.awb_number ?? null,
  provider: r.provider ?? null,
  items: Array.isArray(r.items) ? r.items : [],
  sealedAt: r.sealed_at ?? null,
  labelPrintedAt: r.label_printed_at ?? null,
})

export async function sessionPackages(sessionId: string): Promise<PackageRow[]> {
  return (await queryMany(`SELECT * FROM order_packages WHERE pack_session_id = $1 ORDER BY package_no`, [sessionId])).map(packageFromRow)
}

export async function sessionEvents(sessionId: string): Promise<PackEventRow[]> {
  return (await queryMany(`SELECT * FROM pack_events WHERE session_id = $1 ORDER BY created_at`, [sessionId])).map(eventFromRow)
}

export async function sessionPhotos(sessionId: string): Promise<PackPhoto[]> {
  const rows = await queryMany(`SELECT * FROM pack_photos WHERE session_id = $1 ORDER BY created_at`, [sessionId])
  return Promise.all(
    rows.map(async r => ({
      id: r.id,
      packageId: r.package_id ?? null,
      kind: r.kind,
      // Private objects: always a short-lived presigned URL.
      url: await presignObjectGet(r.s3_key),
      takenByName: r.taken_by_name ?? null,
      awbNumber: r.awb_number ?? null,
      weightGrams: r.weight_grams == null ? null : Number(r.weight_grams),
      createdAt: r.created_at,
    }))
  )
}

async function benchItems(session: SessionRow): Promise<PackItem[]> {
  const rows = await queryMany(
    `SELECT oi.id, oi.product_id, oi.variant_id, oi.product_name, oi.product_sku, oi.variant_name, oi.quantity,
            oi.length_cm, oi.breadth_cm, oi.height_cm, oi.weight_grams,
            COALESCE(oi.package_type, sv.package_type, pv.package_type, p.package_type) AS package_type,
            ${orderItemUnitSql('oi')} AS unit, ${orderItemFactorSql('oi')} AS unit_factor,
            (oi.product_id IS NOT NULL AND CASE
               WHEN oi.sub_variant_id IS NOT NULL THEN COALESCE(sv.gtin, '') = ''
               WHEN oi.variant_id IS NOT NULL THEN COALESCE(pv.gtin, '') = '' AND NOT EXISTS (SELECT 1 FROM product_sub_variants c WHERE c.variant_id = pv.id AND c.is_active IS NOT FALSE)
               ELSE COALESCE(p.gtin, '') = '' AND NOT EXISTS (SELECT 1 FROM product_variants c WHERE c.product_id = p.id AND c.is_active IS NOT FALSE) END) AS gtin_free,
            COALESCE(p.serialized, false) AS serialized,
            (COALESCE(p.perishable, false) OR EXISTS (SELECT 1 FROM product_batches pb WHERE pb.product_id = oi.product_id AND pb.quantity_remaining > 0)) AS batch_tracked,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = oi.product_id ORDER BY pi.is_primary DESC, pi.display_order ASC LIMIT 1) AS image_url
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN product_variants pv ON pv.id = oi.variant_id
       LEFT JOIN product_sub_variants sv ON sv.id = oi.sub_variant_id
      WHERE oi.order_id = $1 AND oi.is_digital IS NOT TRUE AND ${LINE_WH} IS NOT DISTINCT FROM $2
      ORDER BY oi.created_at, oi.id`,
    [session.orderId, session.warehouseId]
  )
  // The bins a deducted order's stock came off first, then the fullest ones.
  const bins = session.warehouseId && rows.length
    ? await queryMany(
        `SELECT product_id, variant_id, display_code FROM (
           SELECT t.product_id, t.variant_id, sl.display_code, 0 AS pass, -t.quantity_change AS quantity
             FROM shelf_stock_transactions t JOIN shelf_locations sl ON sl.id = t.location_id
            WHERE t.reference_id = $3 AND t.reason = 'sale' AND sl.warehouse_id = $1
           UNION ALL
           SELECT ss.product_id, ss.variant_id, sl.display_code, 1, ss.quantity
             FROM shelf_stock ss JOIN shelf_locations sl ON sl.id = ss.location_id
            WHERE sl.warehouse_id = $1 AND ss.quantity > 0 AND ss.product_id = ANY($2::uuid[])) b
          ORDER BY pass, quantity DESC`,
        [session.warehouseId, rows.map(r => r.product_id).filter(Boolean), session.orderId]
      )
    : []
  const num = (v: unknown) => (v == null ? null : Number(v))
  return rows.map(r => ({
    id: r.id,
    productId: r.product_id ?? null,
    variantId: r.variant_id ?? null,
    name: r.product_name,
    sku: r.product_sku ?? null,
    variantName: r.variant_name ?? null,
    imageUrl: r.image_url ?? null,
    qty: Number(r.quantity),
    serialized: !!r.serialized,
    batchTracked: !!r.batch_tracked,
    bins: [...new Set(bins.filter(b => b.product_id === r.product_id && (!r.variant_id || b.variant_id === r.variant_id)).map(b => b.display_code as string))].slice(0, 3),
    lengthCm: num(r.length_cm),
    breadthCm: num(r.breadth_cm),
    heightCm: num(r.height_cm),
    weightGrams: num(r.weight_grams),
    packageType: r.package_type ?? null,
    unit: r.unit ?? null,
    unitFactor: num(r.unit_factor),
    gtinFree: !!r.gtin_free,
  }))
}

export function assignmentsFrom(events: PackEventRow[]): BenchPayload['assignments'] {
  const batch = new Map<string, { order_item_id: string; batch_id: string; qty: number }>()
  const serial: BenchPayload['assignments']['serial_assignments'] = []
  for (const e of events) {
    if (e.undoneAt || e.kind !== 'pack' || !e.orderItemId) continue
    const p = e.payload ?? {}
    if (p.serial) serial.push({ order_item_id: e.orderItemId, serial_number: String(p.serial) })
    if (p.batchId) {
      const k = `${e.orderItemId}:${p.batchId}`
      const cur = batch.get(k)
      if (cur) cur.qty += e.quantity
      else batch.set(k, { order_item_id: e.orderItemId, batch_id: String(p.batchId), qty: e.quantity })
    }
  }
  return { batch_assignments: [...batch.values()], serial_assignments: serial }
}

export async function loadBench(sessionId: string): Promise<BenchPayload> {
  const sr = await queryOne(`SELECT ${SESSION_COLS} FROM pack_sessions WHERE id = $1`, [sessionId])
  if (!sr) throw new PackingError('Packing session not found', 404)
  const session = sessionFromRow(sr)
  const o = await queryOne(
    `SELECT o.id, o.order_number, o.status, o.payment_mode, o.payment_status, o.total_amount, o.notes, o.invoice_number, o.awb_number, o.shipping_provider, o.user_id,
            COALESCE(NULLIF(o.customer_name, ''), sa.full_name, '') AS customer_name,
            sa.city
       FROM orders o ${orderAddressJoinSql('sa', 'o')} WHERE o.id = $1`,
    [session.orderId]
  )
  if (!o) throw new PackingError('Order not found', 404)
  const [items, events, packages, photos, boxes, settings, wh, packer] = await Promise.all([
    benchItems(session),
    sessionEvents(sessionId),
    sessionPackages(sessionId),
    sessionPhotos(sessionId),
    listBoxes({ activeOnly: true }),
    getPackingSettings(),
    session.warehouseId ? queryOne(`SELECT id, name, code FROM warehouses WHERE id = $1`, [session.warehouseId]) : Promise.resolve(null),
    session.packerId ? queryOne(`SELECT TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS name FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = $1`, [session.packerId]) : Promise.resolve(null),
  ])
  const isCod = o.payment_mode === 'cod' && o.payment_status !== 'cod_collected'
  return {
    session,
    warehouse: wh ? { id: wh.id, name: wh.name, code: wh.code } : null,
    packerName: packer?.name || null,
    order: {
      id: o.id,
      orderNumber: o.order_number,
      status: o.status,
      customerName: o.customer_name,
      city: o.city ?? null,
      paymentMode: o.payment_mode ?? null,
      isCod,
      codAmount: isCod ? Number(o.total_amount) : 0,
      unpaid: leavesUnpaid(o),
      notes: o.notes ?? null,
      hasGift: /gift/i.test(o.notes ?? ''),
      invoiceNumber: o.invoice_number ?? null,
      awbNumber: o.awb_number ?? null,
      ownCarrier: o.shipping_provider === MANUAL_PROVIDER_ID,
      userId: o.user_id ?? null,
    },
    items,
    events: events.filter(e => !e.undoneAt),
    tally: tallyLines(items.map(i => ({ id: i.id, qty: i.qty })), events),
    packages,
    photos,
    boxes,
    settings,
    assignments: assignmentsFrom(events),
  }
}

/** Which session an order, invoice number or AWB belongs to (for the scan box). */
export async function lookupOrderCode(code: string): Promise<{ orderId: string; orderNumber: string; sessionId: string | null; status: string } | null> {
  const c = code.trim()
  const row = await queryOne(
    `SELECT o.id, o.order_number, o.status FROM orders o
      WHERE LOWER(o.order_number) = LOWER($1) OR LOWER(o.invoice_number) = LOWER($1) OR o.awb_number = $1
         OR EXISTS (SELECT 1 FROM order_packages op WHERE op.order_id = o.id AND op.awb_number = $1)
      LIMIT 1`,
    [c]
  )
  if (!row) return null
  const s = await queryOne<{ id: string }>(`SELECT id FROM pack_sessions WHERE order_id = $1 AND status <> 'cancelled' ORDER BY started_at DESC LIMIT 1`, [row.id])
  return { orderId: row.id, orderNumber: row.order_number, sessionId: s?.id ?? null, status: row.status }
}
