import { outreachPool } from '../../db'
import type { NodeContext } from './types'

// The waiting side of message.failed (outreach/delivery.ts): whether a failed message is a step's own, and a failure that
// came in before the step parked. Outputs keep the failures acted on (failedMessageId, failedSeen), so none ends two waits.

export const MESSAGE_FAILED = 'message.failed' as const
// Like since(): a message sent in the same second as the step counts.
const SLACK_MS = 1_000
// A send whose id the step does not know: its message is the one of the run written within this long after it began.
const SEND_MS = 120_000

export interface FailureScope {
  runId: string
  /** The step's own outreach message ids. */
  ids?: string[]
  /** When the step began a send whose message id it does not know (a text through the agent tool). */
  sentAt?: string[]
  /** Any message of the run sent from this time on counts; null: since ever. Left out: only ids and sentAt count. */
  from?: string | null
  /** Messages no run claims count too: what the call agent sent, a send not yet tied to its run. */
  unattributed?: boolean
  /** An SMS failure does not end a WhatsApp wait. */
  whatsappOnly?: boolean
}

type Data = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const time = (v: unknown): number => (typeof v === 'string' && v ? Date.parse(v) : NaN)

/** The failures some step of this run already acted on. */
export function seenFailures(nodes: Record<string, unknown> | undefined): string[] {
  const seen = new Set<string>()
  for (const out of Object.values(nodes ?? {})) {
    if (!out || typeof out !== 'object') continue
    const o = out as Data
    if (str(o.failedMessageId)) seen.add(str(o.failedMessageId))
    if (Array.isArray(o.failedSeen)) for (const id of o.failedSeen) if (str(id)) seen.add(id)
  }
  return [...seen]
}

/** For a park output: the failures seen so far, so a step that runs again does not act on them twice. */
export const seenPart = (seen: readonly string[]): Data => (seen.length ? { failedSeen: [...seen] } : {})

/** For the output of a wait a failed message ended: that message, added to those seen. */
export const seenAfter = (d: Data, seen: readonly string[]): Data => ({ failedMessageId: str(d.messageId), failedSeen: [...new Set([...seen, str(d.messageId)])] })

export function isOurFailure(d: Data, s: FailureScope, seen: readonly string[]): boolean {
  const id = str(d.messageId)
  if (!id || seen.includes(id)) return false
  if (s.whatsappOnly && d.channel === 'sms') return false
  if (s.ids?.includes(id)) return true
  const runId = str(d.runId)
  if (runId ? runId !== s.runId : !s.unattributed) return false
  const sent = time(d.sentAt)
  if (s.sentAt?.some(t => sent >= time(t) - SLACK_MS && sent <= time(t) + SEND_MS)) return true
  if (s.from === undefined) return false
  const from = time(s.from)
  return Number.isNaN(from) || sent >= from - SLACK_MS
}

/** What a failure exit carries: the reason in words as `error` (the run log shows it), its key, and the message. */
export function failedOutput(d: Data, seen: readonly string[]): Data {
  return {
    error: str(d.reason) || 'not delivered',
    reasonKey: str(d.reasonKey) || 'not_delivered',
    ...seenAfter(d, seen),
    channel: d.channel ?? null,
    template: d.template ?? null,
    providerError: d.providerError ?? null,
    ...(d.undelivered ? { undelivered: true } : {}),
  }
}

/** A failure of ours that came in before the step parked: the inbox keeps an event nobody waited for only 15 minutes. */
export async function earlierFailure(ctx: Pick<NodeContext, 'contact'>, s: FailureScope, seen: readonly string[]): Promise<Data | null> {
  try {
    const from = time(s.from)
    const r = await outreachPool().query(
      `SELECT data FROM workflow_events
        WHERE kind = 'message.failed' AND subject_type = 'contact' AND subject_id = $1 AND created_at >= $2
        ORDER BY created_at DESC LIMIT 20`,
      [ctx.contact.id, new Date(Number.isNaN(from) ? 0 : from - SLACK_MS)]
    )
    const ours = (r.rows ?? []).map(row => (row.data && typeof row.data === 'object' ? (row.data as Data) : {})).filter(d => isOurFailure(d, s, seen))
    return ours.length ? ours[ours.length - 1] : null
  } catch {
    return null
  }
}

/** The message a reply-wait is about: the newest WhatsApp to them from this run (or from no run) since the run began. */
export async function lastSent(ctx: Pick<NodeContext, 'contact' | 'run'>): Promise<string | null> {
  try {
    const r = await outreachPool().query(
      `SELECT id FROM outreach_messages
        WHERE contact_id = $1 AND direction = 'out' AND (workflow_run_id IS NULL OR workflow_run_id::text = $2) AND created_at >= $3
          AND COALESCE(template_slug, '') NOT LIKE 'sms:%'
        ORDER BY created_at DESC LIMIT 1`,
      [ctx.contact.id, ctx.run.id, ctx.run.started_at]
    )
    const id = r.rows?.[0]?.id
    return id ? String(id) : null
  } catch {
    return null
  }
}

/** A wait that listens for any failed message of ours: since the run began, from this run or from no run. */
export const runScope = (ctx: Pick<NodeContext, 'run'>): FailureScope => ({ runId: ctx.run.id, from: ctx.run.started_at ?? null, unattributed: true })

/** A wait that listens for events, woken by a failed message: is it ours, and the bookkeeping its output carries. */
export function heardFailure(ctx: Pick<NodeContext, 'run'>, d: Data): Data | null {
  const seen = seenFailures(ctx.run.context.nodes)
  return isOurFailure(d, runScope(ctx), seen) ? { ...d, ...seenAfter(d, seen) } : null
}

/** At park: a failed message of ours from before (null: none, or a dry run), and the bookkeeping the park output keeps. */
export async function failureBeforePark(ctx: Pick<NodeContext, 'run' | 'contact' | 'dry'>): Promise<{ early: Data | null; keep: Data }> {
  const seen = seenFailures(ctx.run.context.nodes)
  const early = ctx.dry ? null : await earlierFailure(ctx, runScope(ctx), seen)
  return { early: early ? { ...early, ...seenAfter(early, seen) } : null, keep: seenPart(seen) }
}
