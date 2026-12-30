import { orderAddressJoinSql } from '@jeffi/gst'
import { queryMany } from '@/lib/shared/db'
import type { HoldReason } from './types'

export interface HoldRow {
  sessionId: string
  orderId: string
  orderNumber: string
  customerName: string
  warehouseId: string | null
  warehouseName: string | null
  reason: HoldReason | null
  note: string | null
  packerName: string | null
  taskId: string | null
  heldAt: string
  ageMinutes: number
}

export async function holdList(warehouseId?: string | null): Promise<HoldRow[]> {
  const rows = await queryMany(
    `SELECT ps.id, ps.order_id, ps.warehouse_id, ps.hold_reason, ps.hold_note, ps.task_id, ps.updated_at,
            o.order_number, COALESCE(NULLIF(o.customer_name, ''), sa.full_name, '') AS customer_name, w.name AS warehouse_name,
            (SELECT TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) FROM admins a JOIN users u ON u.id = a.user_id WHERE a.id = ps.packer_id) AS packer_name,
            COALESCE((SELECT MAX(pe.created_at) FROM pack_events pe WHERE pe.session_id = ps.id AND pe.kind = 'hold' AND pe.undone_at IS NULL), ps.updated_at) AS held_at
       FROM pack_sessions ps
       JOIN orders o ON o.id = ps.order_id
       ${orderAddressJoinSql('sa', 'o')}
       LEFT JOIN warehouses w ON w.id = ps.warehouse_id
      WHERE ps.status = 'on_hold' AND ($1::uuid IS NULL OR ps.warehouse_id = $1)
      ORDER BY held_at ASC LIMIT 200`,
    [warehouseId ?? null]
  )
  return rows.map(r => ({
    sessionId: r.id,
    orderId: r.order_id,
    orderNumber: r.order_number,
    customerName: r.customer_name,
    warehouseId: r.warehouse_id ?? null,
    warehouseName: r.warehouse_name ?? null,
    reason: r.hold_reason ?? null,
    note: r.hold_note ?? null,
    packerName: r.packer_name || null,
    taskId: r.task_id ?? null,
    heldAt: r.held_at,
    ageMinutes: Math.max(0, Math.round((Date.now() - new Date(r.held_at).getTime()) / 60000)),
  }))
}
