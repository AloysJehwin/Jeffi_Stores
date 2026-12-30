import { createHash, randomUUID } from 'node:crypto'
import type { SendMessageRequest } from '@jeffi/api-contracts'
import { db } from '../db.js'
import type { SendJob } from './deliver.js'

// message_dispatch: one send per (tenant, dedupe key), and the retry queue (infra/docs/plans/infra/ASYNC_RELIABILITY.md).
// provider_called_at is stamped just before the provider call: a holder that died after it is never re-sent.

export const retryEnabled = () => process.env.MESSAGING_SEND_RETRY === '1'
export const RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 1_800_000, 7_200_000]
export const errorText = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500)

/** The caller's metadata.dedupe_key, else (batch dedupe on) the item's own content within its batch. */
export function dedupeKeyOf(batchId: string | undefined, req: SendMessageRequest): string | null {
  const given = req.metadata?.dedupe_key
  if (typeof given === 'string' && given) return given.slice(0, 200)
  if (!batchId || !(process.env.MESSAGING_DEDUPE_BATCH === '1' || retryEnabled())) return null
  const parts = [batchId, req.channel, req.to, req.template ?? null, Object.entries(req.variables ?? {}).sort(([a], [b]) => a.localeCompare(b)), req.body ?? null, req.subject ?? null, req.reference ?? null]
  return `batch:${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`
}

const CODE_TEMPLATE = /otp|verif|auth|login|password/i

/** Whether a transient failure may be queued: not when the caller needs the answer now. */
export function retryEligible(ctx: { batchId?: string; senderTenant?: string }, req: SendMessageRequest): boolean {
  if (!retryEnabled() || ctx.batchId || ctx.senderTenant) return false
  if (req.metadata?.retry === false || req.metadata?.kind === 'otp') return false
  return !CODE_TEMPLATE.test(req.template ?? '') && (req.variables as Record<string, unknown> | undefined)?.otp === undefined
}

export interface Claim {
  tenantId: string
  key: string
  owner: string
}

export type ClaimResult = { kind: 'claimed'; claim: Claim } | { kind: 'duplicate'; messageId: string | null } | { kind: 'unavailable' }

/** One atomic claim: a new key, a definite failure being retried, or a holder that died before the provider call. */
export async function claimDispatch(tenantId: string, key: string): Promise<ClaimResult> {
  const owner = randomUUID()
  try {
    const won = await db.query(
      `INSERT INTO message_dispatch (tenant_id, dedupe_key, status, owner, locked_until)
       VALUES ($1, $2, 'sending', $3, now() + interval '5 minutes')
       ON CONFLICT (tenant_id, dedupe_key) DO UPDATE
         SET status = 'sending', owner = EXCLUDED.owner, attempts = 1, message_id = NULL, provider_called_at = NULL,
             locked_until = EXCLUDED.locked_until, next_attempt_at = NULL, job = NULL, last_error = NULL, updated_at = now()
         WHERE message_dispatch.status IN ('failed', 'dead')
            OR (message_dispatch.status = 'sending' AND message_dispatch.provider_called_at IS NULL AND message_dispatch.locked_until < now())
       RETURNING id`,
      [tenantId, key, owner]
    )
    if (won.rows.length) return { kind: 'claimed', claim: { tenantId, key, owner } }
    const cur = await db.query<{ message_id: string | null }>('SELECT message_id FROM message_dispatch WHERE tenant_id = $1 AND dedupe_key = $2', [tenantId, key])
    return { kind: 'duplicate', messageId: cur.rows[0]?.message_id ?? null }
  } catch (e) {
    console.error('send dedupe unavailable:', errorText(e))
    return { kind: 'unavailable' }
  }
}

const HELD = 'WHERE tenant_id = $1 AND dedupe_key = $2 AND owner = $3'
const held = (c: Claim) => [c.tenantId, c.key, c.owner]

/** Marks that the provider is about to be called. False when the key now belongs to someone else. */
export async function stampDispatch(c: Claim, messageId: string): Promise<boolean> {
  const r = await db.query(`UPDATE message_dispatch SET message_id = $4, provider_called_at = now(), updated_at = now() ${HELD} RETURNING id`, [...held(c), messageId])
  return r.rows.length > 0
}

export async function finishDispatch(c: Claim, status: 'sent' | 'failed' | 'dead', error: string | null = null): Promise<void> {
  await db
    .query(
      `UPDATE message_dispatch SET status = $4, last_error = $5, locked_until = NULL, next_attempt_at = NULL,
              job = CASE WHEN $4::varchar = 'dead' THEN job END, updated_at = now() ${HELD}`,
      [...held(c), status, error]
    )
    .catch(e => console.error('send dedupe not settled:', errorText(e)))
}

/** Nothing reached the provider: the key is free again. */
export async function releaseDispatch(c: Claim): Promise<void> {
  await db
    .query(`DELETE FROM message_dispatch ${HELD} AND status = 'sending' AND provider_called_at IS NULL`, held(c))
    .catch(e => console.error('send dedupe not released:', errorText(e)))
}

/** False when it couldn't be queued; the caller then fails the send. */
export async function queueRetry(c: Claim, job: SendJob, error: string, delayMs: number): Promise<boolean> {
  try {
    const r = await db.query(
      `UPDATE message_dispatch SET status = 'retry', job = $4::jsonb, message_id = $5, next_attempt_at = now() + make_interval(secs => $6),
              locked_until = NULL, provider_called_at = NULL, last_error = $7, updated_at = now() ${HELD} RETURNING id`,
      [...held(c), JSON.stringify(job), job.id, delayMs / 1000, error]
    )
    return r.rows.length > 0
  } catch (e) {
    console.error('send not queued for retry:', errorText(e))
    return false
  }
}
