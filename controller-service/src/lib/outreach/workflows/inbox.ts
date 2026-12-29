// The event inbox's retry side (infra/docs/plans/WORKFLOWS_N8N_PARITY.md, WP1.3). emitWorkflowEvent stores every event first
// (engine/events.ts); drainInbox delivers what it could not: events that met a leased run (pending, retried 15 s on) and
// events no run waited for yet (unmatched, kept 15 min) when a run has parked since (`wait.since` <= the event's time).
// Delivery goes through advanceRun only, so the fencing and the per-run lease stay in one place.

import { outreachPool } from '../db'
import { deliverEvent, eventFromRow, INBOX_RETRY_MS, settleEvent } from './engine/events'
import { log } from './engine/state'

export interface DrainResult {
  delivered: number
  retried: number
  expired: number
  /** Another drain was already running in this process. */
  skipped?: boolean
}

const PER_PASS = 100
const MAX_PASSES = 5
let running = false

/** One drain, at most one at a time per process. A delivery can park a run on a wait that another stored event satisfies, so it goes again until a pass delivers nothing or the budget is spent. */
export async function drainInbox(now: Date = new Date(), budgetMs = 20_000): Promise<DrainResult> {
  const out: DrainResult = { delivered: 0, retried: 0, expired: 0 }
  if (running) return { ...out, skipped: true }
  running = true
  const t0 = Date.now()
  const db = outreachPool()
  try {
    const exp = await db.query(`UPDATE workflow_events SET status = 'expired' WHERE status = 'unmatched' AND next_attempt_at <= $1`, [now])
    out.expired = exp?.rowCount ?? 0
    for (let pass = 0; pass < MAX_PASSES && Date.now() - t0 < budgetMs; pass++) {
      const at = pass === 0 ? now : new Date()
      // Claiming bumps next_attempt_at, so a second drainer (another pod) skips these rows.
      const due = await db.query(
        `UPDATE workflow_events SET next_attempt_at = $2 WHERE id IN (
           SELECT id FROM workflow_events WHERE status = 'pending' AND next_attempt_at <= $1 ORDER BY next_attempt_at LIMIT ${PER_PASS} FOR UPDATE SKIP LOCKED) RETURNING *`,
        [at, new Date(at.getTime() + INBOX_RETRY_MS * 4)]
      )
      // Only unmatched events with a run waiting for their kind, parked at or before them.
      const late = await db.query(
        `SELECT e.* FROM workflow_events e WHERE e.status = 'unmatched' AND e.next_attempt_at > $1
           AND (EXISTS (SELECT 1 FROM workflow_runs r WHERE r.status = 'waiting' AND r.subject_type = e.subject_type AND r.subject_id IS NOT DISTINCT FROM e.subject_id
             AND (r.wait->>'event' = e.kind OR r.wait->'events' @> to_jsonb(e.kind)) AND (r.wait->>'since')::timestamptz <= e.created_at)
             OR EXISTS (SELECT 1 FROM workflow_run_branches b JOIN workflow_runs r2 ON r2.id = b.run_id WHERE r2.status IN ('running', 'waiting') AND b.status = 'waiting' AND r2.subject_type = e.subject_type AND r2.subject_id IS NOT DISTINCT FROM e.subject_id
             AND (b.wait->>'event' = e.kind OR b.wait->'events' @> to_jsonb(e.kind)) AND (b.wait->>'since')::timestamptz <= e.created_at))
          ORDER BY e.created_at LIMIT ${PER_PASS}`,
        [at]
      )
      const work = [...(due.rows ?? []).map((row: any) => ({ row, gate: 'lenient' as const })), ...(late.rows ?? []).map((row: any) => ({ row, gate: 'strict' as const }))]
      if (!work.length) break
      let delivered = 0
      for (const { row, gate } of work) {
        if (Date.now() - t0 >= budgetMs) break
        try {
          const s = eventFromRow(row)
          const d = await deliverEvent(s.event, { createdAt: s.createdAt, gate, now: new Date() })
          if (d.fate === 'delivered') {
            delivered++
            await settleEvent(s.id, d, new Date())
          } else if (gate === 'lenient' || d.fate === 'busy') {
            out.retried++
            await settleEvent(s.id, d, new Date())
          }
        } catch (e) {
          log('inbox event not delivered', e)
        }
      }
      out.delivered += delivered
      if (!delivered) break
    }
  } catch (e) {
    log('inbox drain failed', e)
  } finally {
    running = false
  }
  return out
}
