import { queryOne } from '@/lib/shared/db'
import { getSession, isOpen } from './session-core'
import { eventFromRow, sessionEvents } from './sessions'
import { tallyLines } from './logic'
import { PackingError, UNDOABLE_KINDS, type PackEventKind, type PackEventRow } from './types'

export interface NewEvent {
  kind: PackEventKind
  orderItemId?: string | null
  code?: string | null
  quantity?: number
  payload?: Record<string, unknown> | null
}

const COUNTED: PackEventKind[] = ['pack', 'short', 'damaged', 'unpack']
const KINDS_FROM_BENCH: PackEventKind[] = ['pack', 'short', 'damaged', 'unpack', 'wrong_item', 'scan', 'note', 'box', 'weight']

/** Records a bench event. A pack past the ordered quantity is refused; a wrong item is recorded and counts for nothing. */
export async function recordEvent(sessionId: string, adminId: string, ev: NewEvent): Promise<PackEventRow> {
  if (!KINDS_FROM_BENCH.includes(ev.kind)) throw new PackingError('Unknown event', 400)
  const session = await getSession(sessionId)
  if (session.status === 'on_hold') throw new PackingError('Release the hold first', 409)
  if (!isOpen(session)) throw new PackingError('This box is already sealed', 409)

  let quantity = ev.quantity == null ? 1 : Number(ev.quantity)
  if (!(quantity > 0)) throw new PackingError('Quantity must be greater than 0', 400)
  if (COUNTED.includes(ev.kind)) {
    if (!ev.orderItemId) throw new PackingError('Line required', 400)
    const line = await queryOne<{ quantity: string }>(`SELECT quantity FROM order_items WHERE id = $1 AND order_id = $2`, [ev.orderItemId, session.orderId])
    if (!line) throw new PackingError('Line not in this order', 404)
    const t = tallyLines([{ id: ev.orderItemId, qty: Number(line.quantity) }], await sessionEvents(sessionId)).lines[0]
    if (ev.kind === 'pack' && t.packed + quantity > t.qty) throw new PackingError('This line is already fully packed', 409)
    if (ev.kind === 'unpack' && t.packed < quantity) throw new PackingError('Nothing packed to take out', 409)
    if (ev.kind === 'short' && ev.quantity == null) quantity = Math.max(1, t.remaining)
  }
  const row = await queryOne(
    `INSERT INTO pack_events (session_id, order_id, order_item_id, kind, code, quantity, payload, admin_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [sessionId, session.orderId, ev.orderItemId ?? null, ev.kind, ev.code ?? null, quantity, ev.payload ? JSON.stringify(ev.payload) : null, adminId]
  )
  return eventFromRow(row)
}

/** Takes an event back by stamping it; the row stays as the record. */
export async function undoEvent(sessionId: string, eventId: string): Promise<PackEventRow> {
  const session = await getSession(sessionId)
  if (!isOpen(session)) throw new PackingError('This box is already sealed', 409)
  const row = await queryOne(
    `UPDATE pack_events SET undone_at = NOW()
      WHERE id = $1 AND session_id = $2 AND undone_at IS NULL AND kind = ANY($3::text[]) RETURNING *`,
    [eventId, sessionId, UNDOABLE_KINDS]
  )
  if (!row) throw new PackingError('Nothing to undo', 404)
  return eventFromRow(row)
}

/** Writes a milestone (seal, label, book, ...) without the bench checks. */
export async function logMilestone(sessionId: string, orderId: string, adminId: string | null, kind: PackEventKind, payload?: Record<string, unknown>, code?: string | null): Promise<void> {
  await queryOne(`INSERT INTO pack_events (session_id, order_id, kind, code, payload, admin_id) VALUES ($1,$2,$3,$4,$5,$6)`, [sessionId, orderId, kind, code ?? null, payload ? JSON.stringify(payload) : null, adminId])
}
