import 'server-only'
import { outreachPool } from '@controller/lib/outreach/db'
import { currentRunLog } from '@controller/lib/outreach/workflows/run-log'
import type { ReplyMedia } from '@controller/lib/outreach/reply-media'
import { contactByPhone, hasTeamNumber, phoneOf, WINDOW_HOURS } from './store'
import type { TeamWaDirection, TeamWaKind, TeamWaMedia, TeamWaMessageStatus, TeamWaSender } from './types'

// One support timeline per lead (team_wa_conversations by phone): what workflows, the AI and the team send them on
// WhatsApp, what they write to any platform number, and the AI calls. Store owners (owner inbox) and shoppers are not.
// The writers never throw: the send, inbound or call they mirror has already happened.

// The outreach pool: the same flagship DB as the control plane, and the one the outreach code (and its tests) use.
const pool = () => outreachPool()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null)
const STATUSES: readonly TeamWaMessageStatus[] = ['queued', 'sent', 'delivered', 'read', 'failed', 'received', 'captured']

export interface TimelineEntry {
  phone: string
  contactId?: string | null
  contactName?: string | null
  direction: TeamWaDirection
  kind: TeamWaKind
  body?: string | null
  templateSlug?: string | null
  media?: { kind: TeamWaMedia['kind']; mime: string | null; name: string | null; size: number | null; ref: string } | null
  provider?: string | null
  providerMessageId?: string | null
  status?: string | null
  error?: string | null
  sender: TeamWaSender
  workflowId?: string | null
  runId?: string | null
  callId?: string | null
  outreachMessageId?: string | null
  meta?: Record<string, unknown> | null
  authorId?: string | null
  authorName?: string | null
  at?: Date | string | null
}

const previewOf = (e: TimelineEntry): string | null => {
  const text = (e.body ?? '').trim()
  if (text) return text.slice(0, 160)
  if (e.media) return `[${e.media.kind}]`
  return e.kind === 'call' ? '[call]' : e.templateSlug ? `[${e.templateSlug}]` : null
}

/**
 * Adds one entry to the lead's timeline, creating it on first contact: a thread an automated send starts is pending, an
 * inbound message opens it (24h window, unread). A provider id, outreach message or call seen before is skipped. The
 * entry's id, or null when skipped or the write failed.
 */
export async function recordTimeline(e: TimelineEntry): Promise<string | null> {
  try {
    const phone = phoneOf(e.phone)
    if (!phone) return null
    const seen = await pool().query(
      `SELECT id, outreach_message_id FROM team_wa_messages
        WHERE provider_message_id = $1 OR outreach_message_id = $2::uuid OR call_id = $3::uuid LIMIT 1`,
      [e.providerMessageId ?? null, uuid(e.outreachMessageId), uuid(e.callId)]
    )
    if (seen.rows[0]) {
      // The team number's handler stored it first: link the outreach row the mirror brings.
      if (uuid(e.outreachMessageId) && !seen.rows[0].outreach_message_id) {
        await pool().query(`UPDATE team_wa_messages SET outreach_message_id = $2::uuid WHERE id = $1 AND outreach_message_id IS NULL`, [seen.rows[0].id, e.outreachMessageId])
      }
      return null
    }
    const contact = e.contactId !== undefined ? { id: e.contactId, name: e.contactName ?? null } : await contactByPhone(phone)
    const inbound = e.direction === 'in' && e.kind !== 'system' && e.kind !== 'note'
    const at = e.at ? new Date(e.at) : new Date()
    const conv = await pool().query(
      `INSERT INTO team_wa_conversations (phone, contact_id, contact_name, status, wa_window_expires_at, last_inbound_at, unread)
       VALUES ($1, $2::uuid, $3, CASE WHEN $4::boolean THEN 'open' ELSE 'pending' END,
               CASE WHEN $4::boolean THEN $5::timestamptz + interval '${WINDOW_HOURS} hours' END, CASE WHEN $4::boolean THEN $5::timestamptz END,
               CASE WHEN $4::boolean THEN 1 ELSE 0 END)
       ON CONFLICT (phone) DO UPDATE SET
         contact_id = COALESCE(team_wa_conversations.contact_id, EXCLUDED.contact_id),
         contact_name = COALESCE(team_wa_conversations.contact_name, EXCLUDED.contact_name),
         status = CASE WHEN $4::boolean THEN 'open' ELSE team_wa_conversations.status END,
         wa_window_expires_at = CASE WHEN $4::boolean THEN GREATEST(COALESCE(team_wa_conversations.wa_window_expires_at, EXCLUDED.wa_window_expires_at), EXCLUDED.wa_window_expires_at) ELSE team_wa_conversations.wa_window_expires_at END,
         last_inbound_at = CASE WHEN $4::boolean THEN GREATEST(COALESCE(team_wa_conversations.last_inbound_at, EXCLUDED.last_inbound_at), EXCLUDED.last_inbound_at) ELSE team_wa_conversations.last_inbound_at END,
         unread = team_wa_conversations.unread + CASE WHEN $4::boolean THEN 1 ELSE 0 END,
         updated_at = now()
       RETURNING id`,
      [phone, uuid(contact?.id), contact?.name ?? null, inbound, at]
    )
    const conversationId = conv.rows[0].id
    const status = e.status && (STATUSES as readonly string[]).includes(e.status) ? e.status : e.direction === 'in' ? 'received' : e.status ? 'sent' : null
    const r = await pool().query(
      `INSERT INTO team_wa_messages (conversation_id, direction, kind, sender_kind, body, template_slug, media, provider, provider_message_id, status, error,
                                     author_id, author_name, workflow_id, run_id, call_id, outreach_message_id, meta, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::uuid, $13, $14::uuid, $15::uuid, $16::uuid, $17::uuid, $18, $19)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        conversationId, e.direction, e.kind, e.sender, e.body ?? null, e.templateSlug ?? null, e.media ? JSON.stringify(e.media) : null, e.provider ?? null,
        e.providerMessageId ?? null, status, e.error ? String(e.error).slice(0, 500) : null, uuid(e.authorId), e.authorName ?? null, uuid(e.workflowId),
        uuid(e.runId), uuid(e.callId), uuid(e.outreachMessageId), e.meta ? JSON.stringify(e.meta) : null, at,
      ]
    )
    const id = r.rows[0]?.id ?? null
    if (id && e.kind !== 'note') {
      await pool().query(
        `UPDATE team_wa_conversations SET last_preview = CASE WHEN last_message_at IS NULL OR last_message_at <= $2 THEN $3 ELSE last_preview END,
                last_message_at = GREATEST(COALESCE(last_message_at, $2), $2), updated_at = now()
          WHERE id = $1`,
        [conversationId, at, previewOf(e)]
      )
    }
    return id
  } catch (err) {
    console.error('[team-whatsapp] timeline write failed', (err as Error)?.message)
    return null
  }
}

// ---- who sent it ----

/** The timeline sender for an outreach actor: workflow:<id>, the AI (agent, WhatsApp turns, calls), a controller member, else the platform. */
export function senderOfActor(actor: string | null | undefined): { sender: TeamWaSender; workflowId: string | null; authorId: string | null } {
  const a = String(actor ?? '')
  if (a.startsWith('workflow:')) return { sender: 'workflow', workflowId: uuid(a.slice(9)), authorId: null }
  if (/^(controller|team|user):/.test(a)) return { sender: 'team', workflowId: null, authorId: uuid(a.slice(a.indexOf(':') + 1)) }
  if (a === 'voice' || a.startsWith('outreach:') || a.startsWith('agent')) return { sender: 'ai', workflowId: null, authorId: null }
  return { sender: 'system', workflowId: null, authorId: null }
}

/** A team member's sends are never held by a takeover. */
export const isTeamActor = (actor: string | null | undefined) => senderOfActor(actor).sender === 'team'

interface LeadLike {
  id: string
  phone: string
  kind?: string | null
  owner_name?: string | null
  business_name?: string | null
}

/** Showcase leads only: store owners have the owner inbox, a store's shoppers the store's numbers. */
const isLeadKind = (kind: string | null | undefined) => kind !== 'owner' && kind !== 'shopper'
const leadName = (c: LeadLike) => c.owner_name?.trim() || c.business_name?.trim() || null

export interface OutreachSendMirror {
  outreachMessageId: string | null
  slug?: string | null
  body: string | null
  providerMessageId?: string | null
  status: string
  error?: string | null
  actor: string
  runId?: string | null
  media?: TimelineEntry['media']
  meta?: Record<string, unknown> | null
  /** The one reply to a STOP: the platform's, not the AI's. */
  system?: boolean
}

/** A WhatsApp the outreach code sent a lead, right after its outreach_messages row. Owners are skipped. */
export async function mirrorOutreachSend(c: LeadLike, o: OutreachSendMirror): Promise<void> {
  if (!isLeadKind(c.kind)) return
  const who = senderOfActor(o.actor)
  const run = currentRunLog()
  const sender: TeamWaSender = o.system ? 'system' : who.sender
  await recordTimeline({
    phone: c.phone,
    contactId: c.id,
    contactName: leadName(c),
    direction: 'out',
    kind: o.media ? 'media' : o.slug ? 'template' : 'text',
    body: o.body,
    templateSlug: o.slug ?? null,
    media: o.media ?? null,
    providerMessageId: o.providerMessageId ?? null,
    status: o.status,
    error: o.error ?? null,
    sender,
    workflowId: who.workflowId ?? (sender === 'workflow' ? run?.workflowId ?? null : null),
    runId: o.runId ?? (sender === 'workflow' || sender === 'ai' ? run?.runId ?? null : null),
    outreachMessageId: o.outreachMessageId,
    authorId: who.authorId,
    meta: o.meta ?? null,
  })
}

/** What a lead wrote to any platform number, right after its outreach_messages row. Owners are skipped. */
export async function mirrorOutreachInbound(
  c: LeadLike,
  m: { outreachMessageId: string; text: string; providerMessageId: string | null; hasMedia?: boolean; media?: ReplyMedia[]; at?: Date }
): Promise<void> {
  if (!isLeadKind(c.kind)) return
  const base = { phone: c.phone, contactId: c.id, contactName: leadName(c), direction: 'in' as const, status: 'received', sender: 'customer' as const, at: m.at ?? null }
  const kept = (m.media ?? []).filter(f => f.kept && f.fileId)
  if (!kept.length) {
    await recordTimeline({
      ...base,
      kind: 'text',
      body: m.text.trim() || (m.hasMedia ? '[attachment]' : null),
      providerMessageId: m.providerMessageId,
      outreachMessageId: m.outreachMessageId,
      meta: m.hasMedia ? { hasMedia: true } : null,
    })
    return
  }
  // Each kept file from our copy (drive:<id>), the words with the first; later files keep the provider id unique with a suffix.
  for (const [i, f] of kept.entries()) {
    await recordTimeline({
      ...base,
      kind: 'media',
      body: i === 0 ? m.text.trim() || null : null,
      media: { kind: f.kind === 'voice' ? 'audio' : f.kind, mime: f.mime, name: f.name ?? null, size: f.size ?? null, ref: `drive:${f.fileId}` },
      providerMessageId: m.providerMessageId ? (i === 0 ? m.providerMessageId : `${m.providerMessageId}:${i}`) : null,
      ...(i === 0 ? { outreachMessageId: m.outreachMessageId } : {}),
    })
  }
}

// ---- the number and the takeover gate ----

/** The number a lead's WhatsApp goes from when no "Send from" is chosen: the Team WhatsApp number once one is active. */
export async function leadAudience(): Promise<'team' | 'customer'> {
  return (await hasTeamNumber()) ? 'team' : 'customer'
}

/** A team member has taken this phone's lead over: automated WhatsApp waits (workflows) or is refused (AI). */
export async function takenOver(phone: string | null | undefined): Promise<boolean> {
  const p = phone ? phoneOf(phone) : null
  if (!p) return false
  try {
    const r = await pool().query(`SELECT true AS taken_over FROM team_wa_conversations WHERE phone = $1 AND taken_over_at IS NOT NULL LIMIT 1`, [p])
    return r.rows?.[0]?.taken_over === true
  } catch {
    return false
  }
}

// ---- calls ----

/**
 * An ended outreach call on the lead's timeline (kind call, sender ai): the summary as its body, duration, outcome and
 * flags in meta. Run again when the flags land later, it refreshes the same entry.
 */
export async function recordCallEntry(callId: string): Promise<void> {
  try {
    if (!uuid(callId)) return
    const r = await pool().query(
      `SELECT oc.id, oc.contact_id, oc.duration_s, oc.outcome, oc.summary, oc.flags, oc.status, oc.ended_at, oc.workflow_run_id,
              c.phone, c.kind, c.owner_name, c.business_name, w.workflow_id
         FROM outreach_calls oc JOIN outreach_contacts c ON c.id = oc.contact_id
         LEFT JOIN workflow_runs w ON w.id = oc.workflow_run_id
        WHERE oc.id = $1 AND oc.ended_at IS NOT NULL`,
      [callId]
    )
    const call = r.rows[0]
    if (!call || !isLeadKind(call.kind) || !call.phone) return
    const meta = {
      durationS: call.duration_s == null ? null : Number(call.duration_s),
      outcome: call.outcome ?? null,
      status: call.status ?? null,
      flags: call.flags && typeof call.flags === 'object' ? call.flags : {},
    }
    const body = typeof call.summary === 'string' && call.summary.trim() ? call.summary.trim().slice(0, 4000) : null
    const upd = await pool().query(`UPDATE team_wa_messages SET body = COALESCE($2, body), meta = $3 WHERE call_id = $1::uuid RETURNING id`, [callId, body, JSON.stringify(meta)])
    if ((upd.rows ?? []).length) return
    await recordTimeline({
      phone: call.phone,
      contactId: call.contact_id,
      contactName: leadName(call),
      direction: 'out',
      kind: 'call',
      body,
      sender: 'ai',
      callId,
      workflowId: call.workflow_id ?? null,
      runId: call.workflow_run_id ?? null,
      meta,
      at: call.ended_at,
    })
  } catch (err) {
    console.error('[team-whatsapp] call entry failed', (err as Error)?.message)
  }
}
