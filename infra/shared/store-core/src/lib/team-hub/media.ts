import { requireMember } from './channels'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import type { RecordRef, TeamAttachment } from './types'
import { kindFromType, normalizeAttachment, signAttachment } from './uploads'

export type MediaType = 'media' | 'files' | 'records'

interface Row {
  messageId: string
  createdAt: string
  authorName: string
}
export type MediaItem = Row & { attachment: TeamAttachment }
export type RecordItem = Row & { ref: RecordRef }

const LIMIT = 100
const KIND_SQL = `COALESCE(att->>'kind', CASE WHEN att->>'type' LIKE 'image/%' THEN 'image' WHEN att->>'type' LIKE 'video/%' THEN 'video' WHEN att->>'type' LIKE 'audio/%' THEN 'audio' ELSE 'file' END)`
const KINDS: Record<'media' | 'files', string[]> = { media: ['image', 'video'], files: ['file', 'audio', 'voice'] }

/** Newest 100 images/videos, files/audio, or shared records in a channel. */
export async function channelMedia(adminId: string, channelId: string, type: MediaType, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ items: MediaItem[] | RecordItem[] }> {
  await requireMember(channelId, adminId, s)
  const cond =
    type === 'records'
      ? `jsonb_array_length(x.records) > 0`
      : `EXISTS (SELECT 1 FROM jsonb_array_elements(x.attachments) att WHERE ${KIND_SQL} = ANY($2::text[]))`
  const params: unknown[] = [channelId]
  if (type !== 'records') params.push(KINDS[type])
  const rows = await s.db.queryMany<any>(
    `SELECT x.id, x.created_at, x.attachments, x.records, ${s.users.nameSql} AS author_name
       FROM ${s.tables.messages} x ${s.users.join('x.author_id', 'LEFT')}
      WHERE x.channel_id = $1 AND x.deleted_at IS NULL AND ${cond} ORDER BY x.created_at DESC, x.id DESC LIMIT ${LIMIT}`,
    params
  )
  const head = (r: any): Row => ({ messageId: r.id, createdAt: r.created_at, authorName: r.author_name ?? 'Member' })
  if (type === 'records') {
    const items: RecordItem[] = rows.flatMap(r => (r.records ?? []).map((ref: RecordRef) => ({ ...head(r), ref: { kind: ref.kind, id: ref.id } })))
    return { items: items.slice(0, LIMIT) }
  }
  const wanted = new Set(KINDS[type])
  const flat = rows.flatMap(r => (r.attachments ?? []).map(normalizeAttachment).filter((a: TeamAttachment) => wanted.has(a.kind ?? kindFromType(a.type))).map((attachment: TeamAttachment) => ({ ...head(r), attachment })))
  const items = await Promise.all(flat.slice(0, LIMIT).map(async i => ({ ...i, attachment: await signAttachment(i.attachment) })))
  return { items }
}
