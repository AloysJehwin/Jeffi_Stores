import 'server-only'
import { z } from 'zod'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { InboxError } from '@/lib/support/inbox/errors'
import type { WaQuickReply } from '@/lib/support/inbox-types'

// The team's saved replies, typed as /shortcut in the composer.

export const MAX_QUICK_REPLIES = 200

const shortcut = z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,32}$/, 'Use 1 to 32 letters, digits, - or _')
const body = z.string().trim().min(1).max(4096)

export const quickReplyCreateSchema = z.object({ shortcut, body })
export const quickReplyUpdateSchema = z.object({ shortcut: shortcut.optional(), body: body.optional() }).refine(v => v.shortcut !== undefined || v.body !== undefined, 'Nothing to change')

interface Row {
  id: string
  shortcut: string
  body: string
  created_by: string | null
  updated_at: string | Date
}

const COLS = 'id, shortcut, body, created_by, updated_at'
const toDto = (r: Row): WaQuickReply => ({ id: r.id, shortcut: r.shortcut, body: r.body, createdBy: r.created_by, updatedAt: new Date(r.updated_at).toISOString() })
const taken = () => new InboxError('That shortcut is taken', 409, 'shortcut_taken')
const isUnique = (e: unknown) => (e as { code?: string })?.code === '23505'

export async function listQuickReplies(): Promise<WaQuickReply[]> {
  const rows = await queryMany<Row>(`SELECT ${COLS} FROM wa_quick_replies ORDER BY lower(shortcut) LIMIT ${MAX_QUICK_REPLIES}`)
  return rows.map(toDto)
}

export async function createQuickReply(input: z.infer<typeof quickReplyCreateSchema>, adminId: string | null): Promise<WaQuickReply> {
  try {
    const row = await queryOne<Row>(`INSERT INTO wa_quick_replies (shortcut, body, created_by) VALUES ($1, $2, $3::uuid) RETURNING ${COLS}`, [input.shortcut, input.body, adminId])
    return toDto(row!)
  } catch (e) {
    if (isUnique(e)) throw taken()
    throw e
  }
}

export async function updateQuickReply(id: string, input: z.infer<typeof quickReplyUpdateSchema>): Promise<WaQuickReply> {
  try {
    const row = await queryOne<Row>(
      `UPDATE wa_quick_replies SET shortcut = COALESCE($2, shortcut), body = COALESCE($3, body), updated_at = NOW() WHERE id = $1 RETURNING ${COLS}`,
      [id, input.shortcut ?? null, input.body ?? null]
    )
    if (!row) throw new InboxError('Quick reply not found', 404)
    return toDto(row)
  } catch (e) {
    if (isUnique(e)) throw taken()
    throw e
  }
}

export async function deleteQuickReply(id: string): Promise<void> {
  const r = await query(`DELETE FROM wa_quick_replies WHERE id = $1`, [id])
  if (!r.rowCount) throw new InboxError('Quick reply not found', 404)
}
