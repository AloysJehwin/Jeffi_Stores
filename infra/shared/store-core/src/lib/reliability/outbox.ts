import type { PoolClient } from 'pg'
import { backoffMs } from './backoff'
import { errorText, type Query } from './db'

// Transactional outbox (table event_outbox, infra/docs/plans/infra/ASYNC_RELIABILITY.md). Rows are written in the
// caller's transaction and drained with SKIP LOCKED, so any number of replicas can drain at once. At least once:
// handlers must be safe to repeat. Off unless EVENT_OUTBOX=1.

export interface OutboxEvent {
  topic: string
  aggregateId?: string | null
  dedupeKey: string
  payload: Record<string, unknown>
}

export interface OutboxMeta {
  id: string
  attempts: number
  createdAt: Date
}

export type OutboxHandler = (payload: any, meta: OutboxMeta) => Promise<void>
export type OutboxHandlers = Record<string, OutboxHandler>

export const outboxEnabled = () => process.env.EVENT_OUTBOX === '1'
export const OUTBOX_MAX_ATTEMPTS = 8
export const outboxBackoffMs = (attempt: number, random?: () => number) => backoffMs(attempt, 15_000, 3_600_000, random)

/** Inserts events behind a savepoint. False when they couldn't be written; the transaction is still usable. */
export async function enqueueOutbox(client: Pick<PoolClient, 'query'>, events: OutboxEvent[]): Promise<boolean> {
  if (!events.length) return false
  try {
    await client.query('SAVEPOINT outbox')
    for (const e of events) {
      await client.query(
        `INSERT INTO event_outbox (topic, aggregate_id, dedupe_key, payload) VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [e.topic, e.aggregateId ?? null, e.dedupeKey.slice(0, 200), JSON.stringify(e.payload)]
      )
    }
    await client.query('RELEASE SAVEPOINT outbox')
    return true
  } catch (err) {
    console.error('[outbox] enqueue failed, running effects inline', errorText(err))
    await client.query('ROLLBACK TO SAVEPOINT outbox').catch(() => {})
    return false
  }
}

// Fenced on the attempt number: a holder whose lease expired can't overwrite the next one's result.
const SETTLE = `UPDATE event_outbox SET status = $3, last_error = $4, next_attempt_at = now() + make_interval(secs => $5),
    locked_until = NULL, processed_at = CASE WHEN $3::varchar = 'done' THEN now() END, updated_at = now()
  WHERE id = $1 AND attempts = $2 AND status = 'processing'`

async function runOne(q: Query, handlers: OutboxHandlers, row: any): Promise<boolean> {
  const attempts = Number(row.attempts)
  const settle = (status: string, error: string | null, delayMs = 0) => q(SETTLE, [row.id, attempts, status, error, delayMs / 1000])
  // Claimed more often than it ever reports: a handler that kills or outlives the process.
  if (attempts > OUTBOX_MAX_ATTEMPTS) {
    await settle('dead', 'gave up: the lease kept expiring')
    return false
  }
  try {
    await handlers[row.topic](row.payload, { id: row.id, attempts, createdAt: new Date(row.created_at) })
  } catch (e) {
    const dead = attempts >= OUTBOX_MAX_ATTEMPTS
    console.error(`[outbox] ${row.topic} ${row.id} failed (attempt ${attempts}${dead ? ', dead' : ''})`, errorText(e))
    await settle(dead ? 'dead' : 'pending', errorText(e), dead ? 0 : outboxBackoffMs(attempts))
    return false
  }
  await settle('done', null)
  return true
}

/** Claims and runs due rows for the topics this process has handlers for. */
export async function drainOutbox(q: Query, handlers: OutboxHandlers, limit = 20): Promise<{ claimed: number; done: number }> {
  const claimed = await q(
    `UPDATE event_outbox SET status = 'processing', attempts = attempts + 1, locked_until = now() + interval '5 minutes', updated_at = now()
      WHERE id IN (SELECT id FROM event_outbox
                    WHERE topic = ANY($1::text[])
                      AND ((status = 'pending' AND next_attempt_at <= now()) OR (status = 'processing' AND locked_until < now()))
                    ORDER BY next_attempt_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING id, topic, payload, attempts, created_at`,
    [Object.keys(handlers), limit]
  )
  let done = 0
  for (const row of claimed.rows) if (await runOne(q, handlers, row)) done++
  return { claimed: claimed.rows.length, done }
}

/** Finished rows are kept a week; dead ones stay for someone to look at. */
export const pruneOutbox = (q: Query) => q(`DELETE FROM event_outbox WHERE status = 'done' AND updated_at < now() - interval '7 days'`)
