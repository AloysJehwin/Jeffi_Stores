import { cloudErrorText } from '@jeffi/api-contracts'
import { outreachPool } from './db'

// Delivery receipts for outreach messages (shared/messaging/delivery-status.ts hands them over). A WhatsApp or SMS that
// failed, or a WhatsApp that still shows only "sent" an hour on, becomes one workflow event, message.failed, with the reason
// in plain words; the step waiting on that message takes its failure exit (workflows/nodes/undelivered.ts).

/** With no delivered or read receipt after this long a WhatsApp counts as not delivered. */
export const UNDELIVERED_MINUTES = 60
const LOOK_BACK_HOURS = 24
// Silence only means something while receipts of the same kind reach us at all.
const RECEIPT_HOURS = 48
const SWEEP_LIMIT = 50

// A table this process cannot read stays unreadable: said once, not every five minutes.
const warned = new Set<string>()
function warnOnce(what: string, e: unknown): void {
  if (warned.has(what)) return
  warned.add(what)
  console.error(what, e)
}

export const FAILURE_WORDS = {
  not_on_whatsapp: 'not on WhatsApp',
  cannot_receive: 'their WhatsApp cannot receive it',
  window_closed: 'the 24-hour window is closed',
  blocked: 'blocked us',
  spam: 'stopped as spam by the phone network',
  opted_out: 'they turned off our messages',
  held_back: 'held back by WhatsApp: too many business messages',
  too_many: 'too many messages to them in a short time',
  rate_limit: 'we sent too many messages at once',
  unreachable: 'phone off or out of reach',
  invalid_number: 'not a working number',
  template: 'WhatsApp refused the template',
  account: 'a problem with our WhatsApp account',
  undelivered: 'not delivered: phone off or no WhatsApp',
  not_delivered: 'not delivered',
} as const
export type FailureKey = keyof typeof FAILURE_WORDS
export interface Failure {
  key: FailureKey
  words: string
}

// Meta's codes (AWS forwards the same ones), then Twilio's.
const CODES: Record<string, FailureKey> = {
  131026: 'not_on_whatsapp', 131047: 'window_closed', 131049: 'held_back', 130472: 'held_back', 131050: 'opted_out', 131056: 'too_many', 130429: 'rate_limit',
  131042: 'account', 131048: 'account', 131031: 'account', 368: 'account', 133010: 'account', 190: 'account',
  132000: 'template', 132001: 'template', 132012: 'template', 132015: 'template', 132016: 'template',
  63003: 'not_on_whatsapp', 63024: 'not_on_whatsapp', 63032: 'cannot_receive', 63016: 'window_closed', 63049: 'held_back', 21610: 'opted_out',
  30004: 'blocked', 30007: 'spam', 30003: 'unreachable', 30005: 'invalid_number', 30006: 'invalid_number', 21211: 'invalid_number', 21614: 'invalid_number',
}

// "Error 63003" (Twilio's callback), "… (30007)" (messaging-service), "WhatsApp error 131000", a bare code.
const CODE_IN = [/(?:error|code)\s*:?\s*#?(\d{3,6})\b/i, /\((\d{3,6})\)\s*$/, /^(\d{3,6})$/]

// A provider's or carrier's own words, tried in order.
const WORDS: readonly [RegExp, FailureKey][] = [
  [/not (?:on|a) whatsapp|not registered on whatsapp|invalid (?:whatsapp )?recipient|incapable|could not find to address/i, 'not_on_whatsapp'],
  [/24.?hour|re-?engagement|outside (?:the )?(?:allowed )?window/i, 'window_closed'],
  [/opted.?out|unsubscribed|turned off marketing/i, 'opted_out'],
  [/experiment|held (?:this )?(?:marketing )?message back/i, 'held_back'],
  [/spam|filtered/i, 'spam'],
  [/blocked|blacklist/i, 'blocked'],
  [/unreachable|switched off|out of reach|phone off|unavailable/i, 'unreachable'],
  [/invalid (?:phone|number|destination)|unknown (?:or inactive )?(?:number|destination)|inactive|landline|not a valid|not a mobile/i, 'invalid_number'],
  [/template/i, 'template'],
  [/rate limit|throughput/i, 'rate_limit'],
]

let metaTexts: Map<string, FailureKey> | null = null
// The webhooks hand Meta's known refusals over in words already (cloudErrorText); this reads them back.
function metaKey(text: string): FailureKey | undefined {
  if (!metaTexts) {
    metaTexts = new Map()
    for (const [code, key] of Object.entries(CODES)) {
      const words = cloudErrorText({ code: Number(code) })
      if (words !== `WhatsApp error ${code}`) metaTexts.set(words, key)
    }
  }
  return metaTexts.get(text)
}

const failure = (key: FailureKey, raw?: string): Failure => ({ key, words: key === 'not_delivered' && raw ? `not delivered: ${raw.slice(0, 120)}` : FAILURE_WORDS[key] })

/** Why a message did not arrive, as a key and plain words; an unknown reason keeps the provider's own words. */
export function failureOf(error: string | null | undefined): Failure {
  const raw = String(error ?? '').trim()
  if (!raw) return failure('not_delivered')
  const code = CODE_IN.map(re => re.exec(raw)?.[1]).find(c => !!c && !!CODES[c])
  const key = metaKey(raw) ?? (code ? CODES[code] : undefined) ?? WORDS.find(([re]) => re.test(raw))?.[1]
  return key ? failure(key) : failure('not_delivered', raw)
}

export const undeliveredFailure = (): Failure => failure('undelivered')

export interface SentMessage {
  id: string
  contact_id: string
  template_slug: string | null
  workflow_run_id: string | null
  created_at: Date | string
  provider_message_id: string | null
}

/** The message.failed data: which message, on which channel, and why in words. */
export function failedData(m: SentMessage, f: Failure, error: string | null, undelivered = false): Record<string, unknown> {
  const slug = m.template_slug ?? null
  const sms = !!slug?.startsWith('sms:')
  return {
    contactId: String(m.contact_id),
    messageId: String(m.id),
    providerMessageId: m.provider_message_id ?? null,
    channel: sms ? 'sms' : 'whatsapp',
    template: slug ? (sms ? slug.slice(4) : slug) : null,
    kind: slug ? 'template' : 'text',
    reason: f.words,
    reasonKey: f.key,
    providerError: error ? String(error).slice(0, 300) : null,
    runId: m.workflow_run_id ? String(m.workflow_run_id) : null,
    sentAt: new Date(m.created_at).toISOString(),
    ...(undelivered ? { undelivered: true } : {}),
  }
}

const engine = () => import('./workflows/engine')

// One event per message: the dedupe key makes a second receipt (or the sweep after a receipt) a no-op.
async function raise(m: SentMessage, f: Failure, error: string | null, undelivered = false): Promise<void> {
  const { emitWorkflowEvent } = await engine()
  await emitWorkflowEvent({ kind: 'message.failed', subjectType: 'contact', subjectId: String(m.contact_id), data: failedData(m, f, error, undelivered), dedupeKey: `message.failed:${m.id}` })
}

const ARRIVED = new Set(['delivered', 'read'])
const FAILED = new Set(['failed', 'undelivered'])

/** A provider receipt: delivered/read is kept on the outreach message, failed/undelivered tells the workflow. Never throws. */
export async function noteOutreachDelivery(p: { providerSid: string; status: string; error?: string | null }): Promise<void> {
  const status = String(p.status ?? '').toLowerCase()
  if (!p.providerSid || (!ARRIVED.has(status) && !FAILED.has(status))) return
  try {
    if (ARRIVED.has(status)) {
      // Forward only: a late "delivered" never overwrites "read"; a failed or captured send stays as it is.
      await outreachPool().query(
        `UPDATE outreach_messages SET status = $2
          WHERE provider_message_id = $1 AND direction = 'out'
            AND (status IS NULL OR status IN ('queued', 'accepted', 'sending', 'sent') OR (status = 'delivered' AND $2::text = 'read'))`,
        [p.providerSid, status]
      )
      return
    }
    const r = await outreachPool().query(
      `SELECT id, contact_id, template_slug, workflow_run_id, created_at, provider_message_id
         FROM outreach_messages
        WHERE provider_message_id = $1 AND direction = 'out' AND COALESCE(status, '') NOT IN ('failed', 'captured')
        ORDER BY created_at DESC LIMIT 1`,
      [p.providerSid]
    )
    const m = r.rows?.[0] as SentMessage | undefined
    if (m) await raise(m, failureOf(p.error), p.error ?? null)
  } catch (e) {
    console.error('[outreach] delivery receipt not applied', e)
  }
}

export interface SweepResult {
  reported: number
  undelivered: number
  checked: number
}

/**
 * Worker phase (workflows/worker.ts): failures only messaging-service heard of (Twilio sends its receipts there), and
 * WhatsApp that still shows only "sent" UNDELIVERED_MINUTES on, each become message.failed once. Never throws.
 */
export async function sweepUndelivered(now: Date = new Date(), o: { stop?: () => boolean; limit?: number } = {}): Promise<SweepResult> {
  const out: SweepResult = { reported: 0, undelivered: 0, checked: 0 }
  const limit = o.limit ?? SWEEP_LIMIT
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000)
  try {
    for (const m of await recordedFailures(hoursAgo(LOOK_BACK_HOURS), limit)) {
      if (o.stop?.()) return out
      out.checked++
      await raise(m, failureOf(m.error), m.error ?? null)
      out.reported++
    }
    const cutoff = new Date(now.getTime() - UNDELIVERED_MINUTES * 60_000)
    for (const m of await stillSent(hoursAgo(RECEIPT_HOURS), hoursAgo(LOOK_BACK_HOURS), cutoff, limit)) {
      if (o.stop?.()) return out
      out.checked++
      await raise(m, undeliveredFailure(), null, true)
      out.undelivered++
    }
  } catch (e) {
    console.error('[outreach] undelivered sweep failed', e)
  }
  return out
}

async function recordedFailures(since: Date, limit: number): Promise<(SentMessage & { error: string | null })[]> {
  try {
    const r = await outreachPool().query(
      `SELECT o.id, o.contact_id, o.template_slug, o.workflow_run_id, o.created_at, o.provider_message_id, s.error
         FROM outreach_messages o
         JOIN messages s ON s.provider_ref = o.provider_message_id
        WHERE o.direction = 'out' AND o.provider_message_id IS NOT NULL AND o.created_at > $1
          AND s.status = 'failed' AND COALESCE(o.status, '') NOT IN ('failed', 'captured')
          AND NOT EXISTS (SELECT 1 FROM workflow_events e WHERE e.dedupe_key = 'message.failed:' || o.id::text)
        ORDER BY o.created_at LIMIT $2`,
      [since, limit]
    )
    return r.rows ?? []
  } catch (e) {
    warnOnce('[outreach] messaging-service failures not read', e)
    return []
  }
}

// A WhatsApp with no receipt yet, old enough, while another of its kind (provider and text or template) did arrive, and
// nothing since says it reached them: no reply from them, no later message of ours delivered. Not reported before.
async function stillSent(receiptsSince: Date, since: Date, cutoff: Date, limit: number): Promise<SentMessage[]> {
  try {
    const r = await outreachPool().query(
      `WITH recent AS (
         SELECT o.id, o.contact_id, o.template_slug, o.workflow_run_id, o.created_at, o.provider_message_id,
                CASE WHEN o.provider_message_id LIKE 'wamid.%' THEN 'meta' WHEN o.provider_message_id ~ '^(SM|MM)[0-9a-f]{32}$' THEN 'twilio' ELSE 'other' END
                  || CASE WHEN o.template_slug IS NULL THEN ':text' ELSE ':template' END AS class,
                (COALESCE(o.status, '') IN ('delivered', 'read')
                  OR EXISTS (SELECT 1 FROM messages s WHERE s.provider_ref = o.provider_message_id AND s.status IN ('delivered', 'read'))
                  OR EXISTS (SELECT 1 FROM message_logs ml WHERE ml.provider_sid = o.provider_message_id AND ml.delivery_status IN ('delivered', 'read'))) AS arrived
           FROM outreach_messages o
          WHERE o.direction = 'out' AND o.provider_message_id IS NOT NULL AND o.created_at > $1
            AND COALESCE(o.template_slug, '') NOT LIKE 'sms:%' AND COALESCE(o.status, '') NOT IN ('failed', 'captured'))
       SELECT r.id, r.contact_id, r.template_slug, r.workflow_run_id, r.created_at, r.provider_message_id
         FROM recent r
        WHERE NOT r.arrived AND r.created_at > $2 AND r.created_at <= $3
          AND EXISTS (SELECT 1 FROM recent x WHERE x.class = r.class AND x.arrived)
          AND NOT EXISTS (SELECT 1 FROM outreach_messages l WHERE l.contact_id = r.contact_id AND l.created_at > r.created_at AND (l.direction = 'in' OR COALESCE(l.status, '') IN ('delivered', 'read')))
          AND NOT EXISTS (SELECT 1 FROM workflow_events e WHERE e.dedupe_key = 'message.failed:' || r.id::text)
        ORDER BY r.created_at LIMIT $4`,
      [receiptsSince, since, cutoff, limit]
    )
    return r.rows ?? []
  } catch (e) {
    // Without the other services' tables (or the right to read them) only our own receipts count.
    warnOnce('[outreach] undelivered check falls back to our own receipts', e)
    const r = await outreachPool().query(
      `WITH recent AS (
         SELECT o.id, o.contact_id, o.template_slug, o.workflow_run_id, o.created_at, o.provider_message_id,
                CASE WHEN o.provider_message_id LIKE 'wamid.%' THEN 'meta' WHEN o.provider_message_id ~ '^(SM|MM)[0-9a-f]{32}$' THEN 'twilio' ELSE 'other' END
                  || CASE WHEN o.template_slug IS NULL THEN ':text' ELSE ':template' END AS class,
                COALESCE(o.status, '') IN ('delivered', 'read') AS arrived
           FROM outreach_messages o
          WHERE o.direction = 'out' AND o.provider_message_id IS NOT NULL AND o.created_at > $1
            AND COALESCE(o.template_slug, '') NOT LIKE 'sms:%' AND COALESCE(o.status, '') NOT IN ('failed', 'captured'))
       SELECT r.id, r.contact_id, r.template_slug, r.workflow_run_id, r.created_at, r.provider_message_id
         FROM recent r
        WHERE NOT r.arrived AND r.created_at > $2 AND r.created_at <= $3
          AND EXISTS (SELECT 1 FROM recent x WHERE x.class = r.class AND x.arrived)
          AND NOT EXISTS (SELECT 1 FROM outreach_messages l WHERE l.contact_id = r.contact_id AND l.created_at > r.created_at AND (l.direction = 'in' OR COALESCE(l.status, '') IN ('delivered', 'read')))
          AND NOT EXISTS (SELECT 1 FROM workflow_events e WHERE e.dedupe_key = 'message.failed:' || r.id::text)
        ORDER BY r.created_at LIMIT $4`,
      [receiptsSince, since, cutoff, limit]
    )
    return r.rows ?? []
  }
}
