import { triggersOfType } from '../graph'
import { parseInputs } from '../inputs'
import { currentRunLog } from '../run-log'
import { outreachPool } from '../../db'
import { readableInputs } from '../../notes-fields'
import { readNotes } from '../../notes-read'
import type { OutreachContact } from '../../types'
import type { NodeExecutor } from './types'

// A trigger hands its run's trigger data to the next node. With "Read the notes" on, what the notes say first fills the
// inputs still empty (address, hours, rating…), so every later step and the site see it as given.
const start: NodeExecutor = {
  async execute(ctx) {
    const data = { ...(ctx.run.context.trigger.data ?? {}) } as Record<string, unknown>
    const notes = typeof data.notes === 'string' ? data.notes : ''
    const on = ctx.config.readNotes === true || ctx.config.readNotes === 'true'
    const names = on && notes.trim() ? readableInputs(parseInputs(ctx.node.config?.inputs).map(i => i.name)) : []
    if (!names.length) return { kind: 'next', port: 'out', output: data }
    const r = await readNotes(notes, data, names)
    const fields = Object.keys(r.found)
    if (!fields.length && !r.dropped.length && !r.error) return { kind: 'next', port: 'out', output: data }
    currentRunLog()?.add({
      level: r.error ? 'warn' : 'info',
      kind: 'log',
      message: r.error ? 'The notes could not be read (the AI was not reached); the run goes on with the inputs as given' : fields.length ? `Read from the notes: ${fields.join(', ')}` : 'Nothing new in the notes',
      data: { found: r.found, dropped: r.dropped },
    })
    const notesRead = { found: r.found, dropped: r.dropped, ...(r.error ? { error: r.error } : {}) }
    return { kind: 'next', port: 'out', output: { ...data, ...r.found, notesRead }, input: r.found }
  },
}

export const TRIGGER_NODES: Record<string, NodeExecutor> = {
  'trigger.manual': start,
  'trigger.list': start,
  'trigger.event': start,
  'trigger.webhook': start,
  // schedule: { scheduledFor, firedAt, timezone }; message: { text, messageId, hasMedia, media, mediaUrl, mediaKind, buttonId, phone }.
  'trigger.schedule': start,
  'trigger.message': start,
}

// ---- trigger.message ----

export interface InboundMessage {
  text: string
  messageId: string | null
  hasMedia?: boolean
  buttonId?: string | null
  /** The kept files (reply-media.ts replyMediaFields), and a shared place or contact card. */
  media?: unknown[]
  mediaUrl?: string
  mediaKind?: string
  location?: unknown
  contacts?: unknown[]
}

/** Whether a message passes a trigger.message node's filter: a button reply (any, or one button id) when event is 'button'; else any, a keyword it contains or starts with (comma separated), or a regex (case ignored). */
export function messageMatches(config: Record<string, unknown> | undefined, text: string, buttonId?: string | null): boolean {
  if (config?.event === 'button') {
    const want = typeof config.button === 'string' ? config.button.trim() : ''
    return !!buttonId && (!want || want === buttonId)
  }
  const mode = config?.match
  const pattern = typeof config?.pattern === 'string' ? config.pattern.trim() : ''
  if (!mode || mode === 'any') return true
  const body = String(text ?? '').slice(0, 1000)
  if (mode === 'regex') {
    if (!pattern || pattern.length > 200) return false
    try {
      return new RegExp(pattern, 'i').test(body)
    } catch {
      return false
    }
  }
  const words = pattern.split(',').map(w => w.trim().toLowerCase()).filter(Boolean)
  const t = body.trim().toLowerCase()
  if (mode === 'starts_with') return words.some(w => t.startsWith(w))
  if (mode === 'contains') return words.some(w => t.includes(w))
  return false
}

/** Whether the sender's kind passes a trigger.message `from` filter: any (or unset), else the kind must equal it. */
export function messageFromMatches(config: Record<string, unknown> | undefined, kind: string | null | undefined): boolean {
  const from = config?.from
  return !from || from === 'any' || from === (kind ?? 'lead')
}

const MAX_MESSAGE_WORKFLOWS = 50

/**
 * Starts a run for every active workflow whose trigger.message accepts this inbound message (source 'message', source_ref
 * msg:<message id>, so a redelivery starts nobody twice). The caller makes it only when no waiting run of the contact took
 * the reply. Never throws; returns how many runs started.
 */
export async function startMessageTriggeredRuns(contact: OutreachContact, m: InboundMessage): Promise<number> {
  try {
    const r = await outreachPool().query(
      `SELECT w.id, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
        WHERE w.scope = 'outreach' AND w.status = 'active' AND w.archived_at IS NULL
          AND v.graph->'nodes' @> '[{"type": "trigger.message"}]'::jsonb LIMIT ${MAX_MESSAGE_WORKFLOWS}`
    )
    const { startRun } = await import('../runs')
    let started = 0
    for (const row of r.rows ?? []) {
      const trigger = triggersOfType(row.graph ?? { nodes: [], edges: [] }, 'trigger.message').find(t => messageMatches(t.config, m.text, m.buttonId) && messageFromMatches(t.config, contact.kind))
      if (!trigger) continue
      const res = await startRun({
        workflowId: row.id,
        startNodeId: trigger.id,
        subject: { type: 'contact', id: contact.id },
        source: 'message',
        sourceRef: m.messageId ? `msg:${m.messageId}` : null,
        triggerData: {
          text: m.text,
          messageId: m.messageId,
          hasMedia: !!m.hasMedia,
          media: m.media ?? [],
          mediaUrl: m.mediaUrl ?? '',
          mediaKind: m.mediaKind ?? '',
          ...(m.location ? { location: m.location } : {}),
          ...(m.contacts?.length ? { contacts: m.contacts } : {}),
          buttonId: m.buttonId ?? null,
          phone: contact.phone,
        },
      }).catch(() => null)
      if (res && 'run' in res) started++
    }
    return started
  } catch (e) {
    console.error('[workflow] message trigger failed:', (e as Error)?.message)
    return 0
  }
}
