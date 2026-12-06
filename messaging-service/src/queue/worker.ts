import { randomUUID } from 'node:crypto'
import { resolveServiceScope, scopeSql, type ServiceScope } from '@jeffi/tenancy'
import { db } from '../db.js'
import type { TenantSender } from '../providers/senders.js'
import { isTransient } from './classify.js'
import { callProvider, markFailed, markSent, type SendJob } from './deliver.js'
import { errorText, finishDispatch, queueRetry, retryEnabled, RETRY_DELAYS_MS, stampDispatch } from './dispatch.js'

// Sends queued retries, within the pod's tenants. Any number of replicas can run it (SKIP LOCKED + leases).

const TICK_MS = 10_000
const PRUNE_EVERY = 360 // ticks, about an hour

/** Checks the channel is still on and looks the sender up again; throws to fail the send. */
export type ResolveSender = (job: SendJob) => Promise<TenantSender | null>

/** Holds left by a process that died: safe ones go back to the queue, the rest are never re-sent. */
async function reapAbandoned(scope: ServiceScope) {
  const w = scopeSql(scope, 'message_dispatch.tenant_id', 1)
  await db.query(
    `UPDATE message_dispatch SET status = 'retry', next_attempt_at = now(), locked_until = NULL, updated_at = now()
      WHERE status = 'sending' AND provider_called_at IS NULL AND job IS NOT NULL AND locked_until < now() AND ${w.sql}`,
    w.params
  )
  const lost = await db.query<{ message_id: string | null }>(
    `UPDATE message_dispatch SET status = 'unknown', last_error = 'outcome unknown after a restart; not resent', locked_until = NULL, updated_at = now()
      WHERE status = 'sending' AND provider_called_at IS NOT NULL AND locked_until < now() AND ${w.sql}
      RETURNING message_id`,
    w.params
  )
  const ids = lost.rows.map(r => r.message_id).filter(Boolean)
  if (ids.length)
    await db.query(`UPDATE messages SET error = 'outcome unknown after a restart; not resent', updated_at = now() WHERE id = ANY($1::uuid[]) AND status = 'queued'`, [ids])
}

async function attempt(resolve: ResolveSender, row: any): Promise<void> {
  const job = row.job as SendJob
  const claim = { tenantId: row.tenant_id, key: row.dedupe_key, owner: row.owner }
  const attempts = Number(row.attempts)
  let accepted = false
  try {
    if (attempts > RETRY_DELAYS_MS.length + 1) throw new Error('gave up: the retries kept being interrupted')
    const sender = await resolve(job)
    if (!(await stampDispatch(claim, job.id))) return
    const sent = await callProvider(job, sender)
    accepted = true
    await markSent(job, sender, sent)
  } catch (e) {
    const delay = RETRY_DELAYS_MS[attempts - 1]
    const transient = !accepted && isTransient(e)
    if (transient && delay && (await queueRetry(claim, job, errorText(e), delay))) return
    // After the provider accepted it there is nothing to refund.
    if (!accepted) await markFailed(job, e)
    return finishDispatch(claim, accepted ? 'sent' : transient ? 'dead' : 'failed', errorText(e))
  }
  await finishDispatch(claim, 'sent')
}

let stopped = false

export async function runRetries(resolve: ResolveSender, scope: ServiceScope, limit = 10): Promise<number> {
  await reapAbandoned(scope)
  const w = scopeSql(scope, 'message_dispatch.tenant_id', 3)
  const claimed = await db.query(
    `UPDATE message_dispatch SET status = 'sending', owner = $1, attempts = attempts + 1, provider_called_at = NULL,
            locked_until = now() + interval '5 minutes', updated_at = now()
      WHERE id IN (SELECT id FROM message_dispatch WHERE status = 'retry' AND next_attempt_at <= now() AND ${w.sql}
                    ORDER BY next_attempt_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING tenant_id, dedupe_key, owner, attempts, job`,
    [randomUUID(), limit, ...w.params]
  )
  for (const row of claimed.rows) {
    // Draining: what hasn't started is left to the reaper, which queues it again.
    if (stopped) break
    await attempt(resolve, row).catch(e => console.error('send retry failed:', errorText(e)))
  }
  return claimed.rows.length
}

/** Dedupe keys are remembered for 30 days. */
export const pruneDispatch = (scope: ServiceScope) => {
  const w = scopeSql(scope, 'message_dispatch.tenant_id', 1)
  return db.query(`DELETE FROM message_dispatch WHERE created_at < now() - interval '30 days' AND status <> 'retry' AND ${w.sql}`, w.params)
}

let timer: ReturnType<typeof setInterval> | null = null
let running: Promise<void> | null = null

/** Wraps a unit of work so the shutdown drain can wait for it (trackWork). */
export type Track = (fn: () => Promise<void>) => () => Promise<void>

/** For shutdown: nothing more is claimed; resolves when the send in flight finishes. */
export function stopRetryWorker(): Promise<void> {
  stopped = true
  if (timer) clearInterval(timer)
  timer = null
  return running ?? Promise.resolve()
}

/**
 * Once per process; a no-op when retries are off, this replica only serves the API, or it is stopping.
 * Returns the stop function.
 */
export function startRetryWorker(resolve: ResolveSender, track: Track = fn => fn): () => Promise<void> {
  if (timer || stopped || !retryEnabled() || process.env.MESSAGING_API_ONLY === '1' || process.env.VITEST) return stopRetryWorker
  let scope: ServiceScope | null = null
  let ticks = 0
  const tick = track(async () => {
    try {
      scope ??= await resolveServiceScope()
      await runRetries(resolve, scope)
      if (++ticks % PRUNE_EVERY === 0) await pruneDispatch(scope)
    } catch (e) {
      console.error('send retry worker:', errorText(e))
    }
  })
  timer = setInterval(() => {
    running ??= tick().finally(() => { running = null })
  }, TICK_MS)
  timer.unref?.()
  return stopRetryWorker
}
