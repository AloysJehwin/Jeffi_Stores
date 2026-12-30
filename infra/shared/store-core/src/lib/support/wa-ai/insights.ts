import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { publishSupportEvent } from '../events'
import type { AiInsight, CatalogMatch, ExtractedItem, InboxIntent, InsightStatus, PaymentReading } from '../inbox-types'

// support_ai_insights: what the inbox AI read from a message, one 'message' insight per message (re-analysing
// overwrites it), plus follow-up / acceptance cards. Every write publishes an 'insight' event for the open inbox.

export interface InsightPatch {
  intent?: InboxIntent | null
  confidence?: number | null
  lang?: string | null
  transcript?: string | null
  imageText?: string | null
  items?: ExtractedItem[]
  payment?: PaymentReading | null
  reply?: string | null
  replyProducts?: CatalogMatch[]
  entity?: { type: string; id: string } | null
  status?: InsightStatus
  error?: string | null
}

const COLUMN: Record<Exclude<keyof InsightPatch, 'entity'>, string> = {
  intent: 'intent',
  confidence: 'confidence',
  lang: 'lang',
  transcript: 'transcript',
  imageText: 'image_text',
  items: 'items',
  payment: 'payment',
  reply: 'reply',
  replyProducts: 'reply_products',
  status: 'status',
  error: 'error',
}
const JSONB = new Set(['items', 'payment', 'replyProducts'])

const iso = (v: unknown) => new Date(v as string).toISOString()

export function toInsightDto(r: any): AiInsight {
  const conf = r.confidence == null ? null : Number(r.confidence)
  return {
    id: r.id,
    sessionId: r.session_id,
    messageId: r.message_id ?? null,
    kind: r.kind,
    intent: r.intent ?? null,
    confidence: conf != null && Number.isFinite(conf) ? conf : null,
    lang: r.lang ?? null,
    transcript: r.transcript ?? null,
    imageText: r.image_text ?? null,
    items: Array.isArray(r.items) ? r.items : [],
    payment: r.payment ?? null,
    reply: r.reply ?? null,
    replyProducts: Array.isArray(r.reply_products) ? r.reply_products : [],
    entity: r.entity_type && r.entity_id ? { type: r.entity_type, id: r.entity_id } : null,
    status: r.status,
    error: r.error ?? null,
    createdAt: iso(r.created_at),
  }
}

/** Column list, casts and values for a patch (entity expands to two columns). */
export function patchColumns(patch: InsightPatch): { cols: string[]; vals: unknown[]; casts: string[] } {
  const cols: string[] = []
  const vals: unknown[] = []
  const casts: string[] = []
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    if (k === 'entity') {
      const e = v as InsightPatch['entity']
      cols.push('entity_type', 'entity_id')
      vals.push(e?.type ?? null, e?.id ?? null)
      casts.push('', '::uuid')
      continue
    }
    const col = COLUMN[k as keyof typeof COLUMN]
    if (!col) continue
    cols.push(col)
    casts.push(JSONB.has(k) ? '::jsonb' : '')
    vals.push(JSONB.has(k) && v != null ? JSON.stringify(v) : v)
  }
  return { cols, vals, casts }
}

async function emit(row: any): Promise<AiInsight> {
  const insight = toInsightDto(row)
  try {
    await publishSupportEvent({ kind: 'insight', sessionId: insight.sessionId, insight })
  } catch {
    // realtime is best effort
  }
  return insight
}

/** The message's insight: created, or overwritten when it is analysed again. */
export async function upsertMessageInsight(sessionId: string, messageId: string, patch: InsightPatch): Promise<AiInsight> {
  const { cols, vals, casts } = patchColumns(patch)
  const all = ['session_id', 'message_id', 'kind', ...cols]
  const ph = ['$1', '$2', `'message'`, ...cols.map((_, i) => `$${i + 3}${casts[i]}`)]
  const set = cols.map(c => `${c} = EXCLUDED.${c}`).join(', ')
  const row = await queryOne(
    `INSERT INTO support_ai_insights (${all.join(', ')}) VALUES (${ph.join(', ')})
     ON CONFLICT (message_id) WHERE message_id IS NOT NULL AND kind = 'message'
     DO UPDATE SET ${set ? `${set}, ` : ''}updated_at = now()
     RETURNING *`,
    [sessionId, messageId, ...vals]
  )
  return emit(row)
}

/** A card not tied to one message (follow-up, quotation accepted, summary). */
export async function insertInsight(sessionId: string, kind: 'followup' | 'summary' | 'message', patch: InsightPatch, messageId: string | null = null): Promise<AiInsight> {
  const { cols, vals, casts } = patchColumns(patch)
  const all = ['session_id', 'message_id', 'kind', ...cols]
  const ph = ['$1', '$2', '$3', ...cols.map((_, i) => `$${i + 4}${casts[i]}`)]
  const row = await queryOne(`INSERT INTO support_ai_insights (${all.join(', ')}) VALUES (${ph.join(', ')}) RETURNING *`, [sessionId, messageId, kind, ...vals])
  return emit(row)
}

export async function updateInsight(id: string, patch: InsightPatch): Promise<AiInsight | null> {
  const { cols, vals, casts } = patchColumns(patch)
  if (!cols.length) return getInsight(id)
  const row = await queryOne(
    `UPDATE support_ai_insights SET ${cols.map((c, i) => `${c} = $${i + 2}${casts[i]}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, ...vals]
  )
  return row ? emit(row) : null
}

/** Move an insight to a new status only from the given ones (a race-safe claim). Null when it wasn't in one. */
export async function claimInsight(id: string, from: InsightStatus[], to: InsightStatus): Promise<AiInsight | null> {
  const row = await queryOne(`UPDATE support_ai_insights SET status = $3, updated_at = now() WHERE id = $1 AND status = ANY($2::text[]) RETURNING *`, [id, from, to])
  return row ? emit(row) : null
}

export async function getInsight(id: string): Promise<AiInsight | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const row = await queryOne(`SELECT * FROM support_ai_insights WHERE id = $1`, [id])
  return row ? toInsightDto(row) : null
}

/** Newest first. */
export async function listInsights(sessionId: string, limit = 20): Promise<AiInsight[]> {
  const rows = await queryMany(`SELECT * FROM support_ai_insights WHERE session_id = $1 AND kind <> 'summary' ORDER BY created_at DESC, id DESC LIMIT $2`, [sessionId, Math.min(Math.max(limit, 1), 100)])
  return rows.map(toInsightDto)
}
