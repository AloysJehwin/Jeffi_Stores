import { queryOne } from '@/lib/shared/db'
import { PackingError, type HoldReason, type PackStatus, type SessionRow } from './types'

export const SESSION_COLS = `id, order_id, warehouse_id, packer_id, status, hold_reason, hold_note, task_id, started_at, packed_at, labelled_at, awaiting_pickup_at, handed_over_at`

export const sessionFromRow = (r: any): SessionRow => ({
  id: r.id,
  orderId: r.order_id,
  warehouseId: r.warehouse_id ?? null,
  packerId: r.packer_id ?? null,
  status: r.status as PackStatus,
  holdReason: (r.hold_reason ?? null) as HoldReason | null,
  holdNote: r.hold_note ?? null,
  taskId: r.task_id ?? null,
  startedAt: r.started_at,
  packedAt: r.packed_at ?? null,
  labelledAt: r.labelled_at ?? null,
  awaitingPickupAt: r.awaiting_pickup_at ?? null,
  handedOverAt: r.handed_over_at ?? null,
})

export async function getSession(id: string): Promise<SessionRow> {
  const row = await queryOne(`SELECT ${SESSION_COLS} FROM pack_sessions WHERE id = $1`, [id])
  if (!row) throw new PackingError('Packing session not found', 404)
  return sessionFromRow(row)
}

/** The bench is editable until the box is sealed. */
export const isOpen = (s: SessionRow) => s.status === 'packing' || s.status === 'on_hold'

export function requireStatus(s: SessionRow, ...allowed: PackStatus[]): void {
  if (!allowed.includes(s.status)) throw new PackingError(`Not allowed while the session is ${s.status.replace('_', ' ')}`, 409)
}

export async function orderRef(orderId: string): Promise<{ orderNumber: string; userId: string | null }> {
  const r = await queryOne<{ order_number: string; user_id: string | null }>(`SELECT order_number, user_id FROM orders WHERE id = $1`, [orderId])
  return { orderNumber: r?.order_number ?? '', userId: r?.user_id ?? null }
}
