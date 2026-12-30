import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { attachmentUrl } from '@/lib/support/messages'
import type { SessionRow } from '@/lib/support/sessions'
import type { SupportAttachment, SupportSender, WaMediaItem } from '@/lib/support/types'
import { contactSessionIds } from './thread'

// The info pane's Media / Docs / Links tabs, paged newest first across the contact's whole thread.

export type MediaKind = 'media' | 'docs' | 'links'
export const MEDIA_KINDS: MediaKind[] = ['media', 'docs', 'links']
export const MAX_MEDIA = 60
const DEFAULT_MEDIA = 30

const URL_RE = /https?:\/\/[^\s<>"']+/gi

/** http(s) URLs in a text, trailing punctuation dropped, repeats removed. */
export function extractLinks(text: string): string[] {
  const found = (text.match(URL_RE) ?? []).map(u => u.replace(/[.,;:!?)\]}]+$/, ''))
  return [...new Set(found)]
}

const toAttachment = (a: any): SupportAttachment => ({
  id: a.id,
  kind: a.kind,
  mime: a.mime,
  name: a.name,
  size: Number(a.size ?? 0),
  width: a.width ?? null,
  height: a.height ?? null,
  duration: a.duration != null ? Number(a.duration) : null,
  url: attachmentUrl(a.id),
  thumbUrl: a.thumb ? attachmentUrl(a.id, true) : null,
  transcript: a.transcript ?? null,
})

const sender = (s: string) => (s === 'user' ? 'customer' : s) as SupportSender

export async function listChatMedia(
  session: Pick<SessionRow, 'id' | 'user_id' | 'contact_phone'>,
  opts: { kind: MediaKind; before?: string | null; limit?: number }
): Promise<{ items: WaMediaItem[]; nextBefore: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_MEDIA, 1), MAX_MEDIA)
  const ids = await contactSessionIds(session)
  const before = opts.before ? new Date(opts.before) : null
  const cutoff = before && !Number.isNaN(+before) ? before.toISOString() : null

  if (opts.kind === 'links') {
    const rows = await queryMany<{ id: string; sender: string; message: string; created_at: string }>(
      `SELECT id, sender, message, created_at FROM support_messages
        WHERE session_id = ANY($1::uuid[]) AND deleted_at IS NULL AND message ~* 'https?://'
          AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz)
        ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}`,
      [ids, cutoff]
    )
    const more = rows.length > limit
    const shown = more ? rows.slice(0, limit) : rows
    // A message with several links gives several items; the page is cut by message.
    const items = shown.flatMap(r => extractLinks(r.message).map(link => ({ messageId: r.id, at: new Date(r.created_at).toISOString(), sender: sender(r.sender), attachment: null, link, text: r.message })))
    return { items, nextBefore: more && shown.length ? new Date(shown[shown.length - 1].created_at).toISOString() : null }
  }

  const kinds = opts.kind === 'media' ? `('image', 'video')` : `('pdf', 'doc', 'other', 'audio')`
  const rows = await queryMany<any>(
    `SELECT m.id AS message_id, m.sender, m.message, m.created_at,
            json_build_object('id', a.id, 'kind', a.kind, 'mime', a.mime_type, 'name', a.name, 'size', a.size_bytes,
                              'width', a.width, 'height', a.height, 'duration', a.duration_seconds,
                              'thumb', df.thumbnail_key IS NOT NULL, 'transcript', a.transcript) AS att
       FROM support_message_attachments a
       JOIN support_messages m ON m.id = a.message_id
       LEFT JOIN drive_files df ON df.id = a.drive_file_id
      WHERE m.session_id = ANY($1::uuid[]) AND m.deleted_at IS NULL AND a.kind IN ${kinds}
        AND ($2::timestamptz IS NULL OR m.created_at < $2::timestamptz)
      ORDER BY m.created_at DESC, a.id DESC LIMIT ${limit + 1}`,
    [ids, cutoff]
  )
  const items: WaMediaItem[] = rows.map(r => ({ messageId: r.message_id, at: new Date(r.created_at).toISOString(), sender: sender(r.sender), attachment: toAttachment(r.att), link: null, text: r.message ?? '' }))
  return page(items, limit)
}

function page(items: WaMediaItem[], limit: number) {
  const more = items.length > limit
  const shown = more ? items.slice(0, limit) : items
  return { items: shown, nextBefore: more ? shown[shown.length - 1].at : null }
}
