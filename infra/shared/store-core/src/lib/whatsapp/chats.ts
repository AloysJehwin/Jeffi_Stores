import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { SESSION_SELECT, closeSession, getSessionDto, getSessionRow, toSessionDto, updateSession } from '@/lib/support/sessions'
import type { SupportSession } from '@/lib/support/types'
import type { WaChatFilter, WaChatList } from '@/lib/support/inbox-types'
import { newestHits } from './search'
import { sameContactSql } from './thread'

// The WhatsApp page's chat list: support_sessions on the store's own Meta number, pinned first, then latest.

const META = `s.channel = 'whatsapp' AND s.wa_provider = 'meta'`
const UNREAD = `(EXISTS (SELECT 1 FROM support_messages um WHERE um.session_id = s.id AND um.sender = 'customer' AND um.read_at IS NULL) OR s.marked_unread_at IS NOT NULL)`
// One row per contact: a newer meta session of the same customer hides this one.
const NEWEST = `NOT EXISTS (SELECT 1 FROM support_sessions n WHERE n.channel = 'whatsapp' AND n.wa_provider = 'meta' AND n.id <> s.id AND (n.created_at, n.id) > (s.created_at, s.id) AND ${sameContactSql('s', 'n')})`
const LAST_AT = `COALESCE(s.last_message_at, s.created_at)`

export const WA_FILTERS: WaChatFilter[] = ['all', 'unread', 'mine', 'unassigned', 'archived']
export const MAX_LABELS = 10
export const MAX_LABEL_LENGTH = 24

export interface ListWaChatsOpts {
  filter: WaChatFilter
  label?: string | null
  q?: string | null
  cursor?: string | null
  adminId: string
  limit?: number
}

interface Cursor {
  /** pinned_at as Postgres printed it (microseconds), null for an unpinned chat. */
  p: string | null
  /** COALESCE(last_message_at, created_at), the same way. */
  t: string
  id: string
}

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url')
}

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (typeof c?.t !== 'string' || typeof c?.id !== 'string' || (c.p !== null && typeof c.p !== 'string')) return null
    return { p: c.p, t: c.t, id: c.id }
  } catch {
    return null
  }
}

/** The WHERE clause and params for a list request (kept apart from the query so the filters are testable). */
export function buildListWhere(opts: ListWaChatsOpts): { where: string; params: unknown[] } {
  const params: unknown[] = []
  const p = (v: unknown) => {
    params.push(v)
    return `$${params.length}`
  }
  const where: string[] = [META, NEWEST]
  where.push(opts.filter === 'archived' ? `s.archived_at IS NOT NULL` : `s.archived_at IS NULL`)
  if (opts.filter === 'unread') where.push(UNREAD)
  if (opts.filter === 'mine') where.push(`s.assigned_admin_id = ${p(opts.adminId)}`)
  if (opts.filter === 'unassigned') where.push(`s.assigned_admin_id IS NULL AND s.status = 'open'`)
  const label = opts.label?.trim()
  if (label) where.push(`${p(label)} = ANY(s.labels)`)
  const search = opts.q?.trim()
  if (search) {
    const q = p(`%${search.replace(/[\\%_]/g, '\\$&')}%`)
    where.push(
      `(s.contact_name ILIKE ${q} OR s.contact_phone ILIKE ${q} OR u.phone ILIKE ${q} OR u.email ILIKE ${q} OR s.contact_email ILIKE ${q}
        OR concat_ws(' ', u.first_name, u.last_name) ILIKE ${q} OR s.ticket_number ILIKE ${q} OR wc.name ILIKE ${q} OR wc.profile_name ILIKE ${q}
        OR EXISTS (SELECT 1 FROM support_sessions ss JOIN support_messages sm ON sm.session_id = ss.id
                    WHERE ss.channel = 'whatsapp' AND ss.wa_provider = 'meta' AND ${sameContactSql('s', 'ss')} AND sm.deleted_at IS NULL AND sm.message ILIKE ${q}))`
    )
  }
  const cur = decodeCursor(opts.cursor)
  if (cur) {
    const t = p(cur.t)
    const id = p(cur.id)
    const rest = `(${LAST_AT} < ${t}::timestamptz OR (${LAST_AT} = ${t}::timestamptz AND s.id < ${id}::uuid))`
    if (cur.p) {
      const pin = p(cur.p)
      where.push(`(s.pinned_at IS NULL OR s.pinned_at < ${pin}::timestamptz OR (s.pinned_at = ${pin}::timestamptz AND ${rest}))`)
    } else {
      where.push(`s.pinned_at IS NULL AND ${rest}`)
    }
  }
  return { where: where.join(' AND '), params }
}

export async function listWaChats(opts: ListWaChatsOpts): Promise<WaChatList> {
  const limit = Math.min(Math.max(opts.limit ?? 40, 1), 100)
  const { where, params } = buildListWhere(opts)
  const [rows, counts, labelRows] = await Promise.all([
    queryMany(
      `SELECT q.*, q.pinned_at::text AS cur_p, COALESCE(q.last_message_at, q.created_at)::text AS cur_t
         FROM (${SESSION_SELECT} WHERE ${where}) q
        ORDER BY q.pinned_at DESC NULLS LAST, COALESCE(q.last_message_at, q.created_at) DESC, q.id DESC
        LIMIT ${limit + 1}`,
      params
    ),
    queryOne<Record<string, string>>(
      `SELECT count(*) FILTER (WHERE s.archived_at IS NULL) AS all_n,
              count(*) FILTER (WHERE s.archived_at IS NULL AND ${UNREAD}) AS unread_n,
              count(*) FILTER (WHERE s.archived_at IS NULL AND s.assigned_admin_id = $1) AS mine_n,
              count(*) FILTER (WHERE s.archived_at IS NULL AND s.assigned_admin_id IS NULL AND s.status = 'open') AS unassigned_n,
              count(*) FILTER (WHERE s.archived_at IS NOT NULL) AS archived_n
         FROM support_sessions s WHERE ${META} AND ${NEWEST}`,
      [opts.adminId]
    ),
    queryMany<{ label: string }>(`SELECT DISTINCT unnest(s.labels) AS label FROM support_sessions s WHERE ${META} ORDER BY 1`),
  ])
  const more = rows.length > limit
  const page = more ? rows.slice(0, limit) : rows
  const last = page[page.length - 1]
  const hits = await newestHits(page.map(r => r.id), opts.q?.trim() ?? '').catch(() => new Map())
  return {
    chats: page.map(r => {
      const dto = toSessionDto(r)
      const hit = hits.get(r.id)
      return hit ? { ...dto, searchHit: hit } : dto
    }),
    counts: {
      all: Number(counts?.all_n ?? 0),
      unread: Number(counts?.unread_n ?? 0),
      mine: Number(counts?.mine_n ?? 0),
      unassigned: Number(counts?.unassigned_n ?? 0),
      archived: Number(counts?.archived_n ?? 0),
    },
    labels: labelRows.map(r => r.label),
    nextCursor: more && last ? encodeCursor({ p: last.cur_p ?? null, t: last.cur_t, id: last.id }) : null,
  }
}

/** Labels as stored: trimmed, no blanks or repeats, at most 10, each cut to 24 characters. */
export function cleanLabels(labels: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of labels) {
    const l = raw.trim().slice(0, MAX_LABEL_LENGTH).trim()
    if (!l || seen.has(l.toLowerCase())) continue
    seen.add(l.toLowerCase())
    out.push(l)
  }
  return out.slice(0, MAX_LABELS)
}

export interface WaChatPatch {
  pinned?: boolean
  archived?: boolean
  labels?: string[]
  aiEnabled?: boolean
  status?: 'open' | 'closed'
  /** Mark the chat unread (true) or clear the mark (false). */
  unread?: boolean
}

/** Pin, archive, label, switch the AI or close/reopen a chat. updateSession publishes the 'session' event. */
export async function updateWaChat(sessionId: string, patch: WaChatPatch): Promise<SupportSession | null> {
  const set: Record<string, unknown> = {}
  if (patch.pinned !== undefined) set.pinned_at = patch.pinned ? new Date() : null
  if (patch.archived !== undefined) set.archived_at = patch.archived ? new Date() : null
  if (patch.labels !== undefined) set.labels = cleanLabels(patch.labels)
  if (patch.aiEnabled !== undefined) set.ai_enabled = patch.aiEnabled
  if (patch.unread !== undefined) set.marked_unread_at = patch.unread ? new Date() : null
  if (patch.status === 'open') Object.assign(set, { status: 'open', closed_at: null })
  if (Object.keys(set).length) {
    if (!(await updateSession(sessionId, set))) return null
  } else if (!(await getSessionRow(sessionId))) return null
  if (patch.status === 'closed') await closeSession(sessionId)
  return getSessionDto(sessionId)
}
