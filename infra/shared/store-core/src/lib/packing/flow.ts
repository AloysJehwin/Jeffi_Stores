import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { completeAutoTask, createAutoTask } from '@/lib/shared/auto-tasks'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { logMilestone } from './events'
import { getSession, isOpen, orderRef, requireStatus } from './session-core'
import { defaultWarehouseId } from './queue'
import { PackingError, type DispatchStage, type HoldReason, type SessionRow } from './types'
import { HOLD_REASONS } from './types'

export async function holdSession(sessionId: string, adminId: string, reason: HoldReason, note?: string | null): Promise<SessionRow> {
  if (!HOLD_REASONS.includes(reason)) throw new PackingError('Pick a reason', 400)
  const s = await getSession(sessionId)
  if (!isOpen(s)) throw new PackingError('This box is already sealed', 409)
  const o = await orderRef(s.orderId)
  // Guest orders have no customer record to hang a task on.
  const taskId = o.userId
    ? await createAutoTask({ userId: o.userId, sourceKind: 'pack_exception', sourceRefId: sessionId, title: `Packing on hold: #${o.orderNumber} (${reason})`, description: note?.trim() || undefined, priority: 'high', dueInDays: 0 })
    : null
  await query(`UPDATE pack_sessions SET status = 'on_hold', hold_reason = $2, hold_note = $3, task_id = COALESCE($4, task_id), updated_at = NOW() WHERE id = $1`, [sessionId, reason, note?.trim() || null, taskId])
  await logMilestone(sessionId, s.orderId, adminId, 'hold', { reason, note: note?.trim() || null })
  return getSession(sessionId)
}

export async function releaseSession(sessionId: string, adminId: string): Promise<SessionRow> {
  const s = await getSession(sessionId)
  requireStatus(s, 'on_hold')
  await query(`UPDATE pack_sessions SET status = 'packing', hold_reason = NULL, hold_note = NULL, updated_at = NOW() WHERE id = $1`, [sessionId])
  await logMilestone(sessionId, s.orderId, adminId, 'release')
  await completeAutoTask('pack_exception', sessionId, { actorAdminId: adminId })
  return getSession(sessionId)
}

export async function cancelSession(sessionId: string, adminId: string): Promise<SessionRow> {
  const s = await getSession(sessionId)
  if (s.status === 'handed_over') throw new PackingError('Already handed over', 409)
  await query(`UPDATE pack_sessions SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [sessionId])
  await query(`DELETE FROM order_packages WHERE pack_session_id = $1 AND awb_number IS NULL`, [sessionId])
  await logMilestone(sessionId, s.orderId, adminId, 'note', { cancelled: true })
  await completeAutoTask('pack_exception', sessionId, { actorAdminId: adminId })
  return getSession(sessionId)
}

/** Moves the order's lines out of this warehouse and drops the session; the new warehouse's queue picks it up. */
export async function reassignSession(sessionId: string, adminId: string, warehouseId: string): Promise<SessionRow> {
  const s = await getSession(sessionId)
  if (!isOpen(s)) throw new PackingError('This box is already sealed', 409)
  if (warehouseId === s.warehouseId) throw new PackingError('Already in this warehouse', 400)
  const wh = await queryOne(`SELECT id FROM warehouses WHERE id = $1 AND is_active`, [warehouseId])
  if (!wh) throw new PackingError('Warehouse not found', 404)
  const def = await defaultWarehouseId()
  await withTransaction(async c => {
    await c.query(`UPDATE order_items SET warehouse_id = $3 WHERE order_id = $1 AND warehouse_id = $2`, [s.orderId, s.warehouseId, warehouseId])
    // The order-level warehouse follows only when this session was the order's own warehouse.
    await c.query(
      `UPDATE orders SET warehouse_id = $3, warehouse_assigned_by = 'manual', warehouse_assigned_at = NOW()
        WHERE id = $1 AND COALESCE(warehouse_id, $4) IS NOT DISTINCT FROM $2`,
      [s.orderId, s.warehouseId, warehouseId, def]
    )
  })
  return cancelSession(sessionId, adminId)
}

const ANY_AWB = `EXISTS (SELECT 1 FROM order_packages op WHERE op.pack_session_id = $1 AND op.awb_number IS NOT NULL) OR EXISTS (SELECT 1 FROM orders o WHERE o.id = $2 AND o.awb_number IS NOT NULL)`

/** Dispatch marks after the seal: label printed, waiting for pickup, handed to the courier. */
export async function stageSession(sessionId: string, adminId: string, stage: DispatchStage): Promise<SessionRow> {
  const s = await getSession(sessionId)
  if (stage === 'packed') throw new PackingError('Unknown stage', 400)
  const from: Record<string, SessionRow['status'][]> = { labelled: ['packed', 'labelled'], awaiting_pickup: ['packed', 'labelled', 'awaiting_pickup'], handed_over: ['packed', 'labelled', 'awaiting_pickup', 'handed_over'] }
  requireStatus(s, ...(from[stage] ?? []))
  if (stage !== 'awaiting_pickup') {
    const has = await queryOne<{ ok: boolean }>(`SELECT (${ANY_AWB}) AS ok`, [sessionId, s.orderId])
    if (!has?.ok) throw new PackingError((await getStoreRegion()).isIndia ? 'Book the shipment first: there is no AWB yet' : 'Add the tracking number first', 422)
  }
  if (stage === 'labelled') {
    await query(`UPDATE pack_sessions SET status = 'labelled', labelled_at = COALESCE(labelled_at, NOW()), updated_at = NOW() WHERE id = $1`, [sessionId])
    await query(`UPDATE order_packages SET label_printed_at = COALESCE(label_printed_at, NOW()), updated_at = NOW() WHERE pack_session_id = $1`, [sessionId])
    await logMilestone(sessionId, s.orderId, adminId, 'label')
  } else if (stage === 'awaiting_pickup') {
    await query(`UPDATE pack_sessions SET status = 'awaiting_pickup', awaiting_pickup_at = COALESCE(awaiting_pickup_at, NOW()), updated_at = NOW() WHERE id = $1`, [sessionId])
    await logMilestone(sessionId, s.orderId, adminId, 'pickup')
  } else {
    await query(`UPDATE pack_sessions SET status = 'handed_over', handed_over_at = COALESCE(handed_over_at, NOW()), updated_at = NOW() WHERE id = $1`, [sessionId])
    await logMilestone(sessionId, s.orderId, adminId, 'handover')
  }
  return getSession(sessionId)
}
