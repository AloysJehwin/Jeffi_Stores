import { createHash } from 'node:crypto'
import { errorText, type Query } from './db'

// Inbound webhooks, once per provider event id (table webhook_inbox, infra/docs/plans/infra/ASYNC_RELIABILITY.md).
// Off unless WEBHOOK_INBOX=1. A database problem never blocks a webhook: the handler runs as without it.

export interface WebhookEvent {
  provider: string
  eventId: string
  eventType?: string | null
  /** The raw body, kept for diagnosis and replay. */
  payload?: string | null
}

export type InboxClaim = 'claimed' | 'duplicate' | 'in_flight' | 'unavailable'

export const inboxEnabled = () => process.env.WEBHOOK_INBOX === '1'

/** An id for providers that send none: the body's hash. */
export const bodyEventId = (raw: string) => `sha256:${createHash('sha256').update(raw).digest('hex')}`

const MAX_PAYLOAD = 512 * 1024
const PRUNE_EVERY_MS = 3_600_000
const lastPrune = new Map<string, number>()

function pruneSoon(q: Query, provider: string, now = Date.now()) {
  if (now - (lastPrune.get(provider) ?? 0) < PRUNE_EVERY_MS) return
  lastPrune.set(provider, now)
  q(`DELETE FROM webhook_inbox WHERE provider = $1 AND ((status = 'processed' AND received_at < now() - interval '14 days')
       OR received_at < now() - interval '30 days')`, [provider]).catch(() => {})
}

const idOf = (e: WebhookEvent) => (e.eventId.length > 200 ? bodyEventId(e.eventId) : e.eventId)

/** One atomic claim: new, previously failed, or abandoned past its lease. */
export async function claimWebhook(q: Query, e: WebhookEvent): Promise<InboxClaim> {
  try {
    const won = await q(
      `INSERT INTO webhook_inbox (provider, event_id, event_type, payload, status, attempts, locked_until)
       VALUES ($1, $2, $3, $4, 'processing', 1, now() + interval '2 minutes')
       ON CONFLICT (provider, event_id) DO UPDATE
         SET status = 'processing', attempts = webhook_inbox.attempts + 1, locked_until = now() + interval '2 minutes',
             last_error = NULL, updated_at = now()
         WHERE webhook_inbox.status = 'failed' OR (webhook_inbox.status = 'processing' AND webhook_inbox.locked_until < now())
       RETURNING id`,
      [e.provider, idOf(e), e.eventType?.slice(0, 100) ?? null, e.payload?.slice(0, MAX_PAYLOAD) ?? null]
    )
    pruneSoon(q, e.provider)
    if (won.rows.length) return 'claimed'
    const cur = await q(`SELECT status FROM webhook_inbox WHERE provider = $1 AND event_id = $2`, [e.provider, idOf(e)])
    return cur.rows[0]?.status === 'processed' ? 'duplicate' : 'in_flight'
  } catch (err) {
    console.error('[webhook-inbox] claim failed', e.provider, errorText(err))
    return 'unavailable'
  }
}

/** processed, or failed (claimable again by a redelivery). */
export async function finishWebhook(q: Query, e: WebhookEvent, error?: unknown): Promise<void> {
  const status = error === undefined ? 'processed' : 'failed'
  try {
    await q(
      `UPDATE webhook_inbox SET status = $3, last_error = $4, locked_until = NULL,
              processed_at = CASE WHEN $3::varchar = 'processed' THEN now() END, updated_at = now()
        WHERE provider = $1 AND event_id = $2`,
      [e.provider, idOf(e), status, error === undefined ? null : errorText(error)]
    )
  } catch (err) {
    console.error('[webhook-inbox] finish failed', e.provider, errorText(err))
  }
}

/**
 * Runs `handle` once per event. A handler that answers 2xx after logging an error calls `failed` so a redelivery
 * runs it again; a 5xx answer or a throw does that by itself. `duplicate` and `inFlight` are the provider's answers
 * when the handler doesn't run.
 */
export async function withWebhookInbox<T extends { status: number }>(
  q: Query,
  event: WebhookEvent,
  handle: (failed: (e: unknown) => void) => Promise<T>,
  answers: { duplicate: () => T; inFlight: () => T }
): Promise<T> {
  let failure: unknown
  const failed = (e: unknown) => {
    failure = e ?? 'failed'
  }
  if (!inboxEnabled()) return handle(failed)
  const claim = await claimWebhook(q, event)
  if (claim === 'unavailable') return handle(failed)
  if (claim === 'duplicate') return answers.duplicate()
  if (claim === 'in_flight') return answers.inFlight()
  try {
    const res = await handle(failed)
    await finishWebhook(q, event, failure ?? (res.status >= 500 ? `HTTP ${res.status}` : undefined))
    return res
  } catch (e) {
    await finishWebhook(q, event, e ?? 'failed')
    throw e
  }
}
