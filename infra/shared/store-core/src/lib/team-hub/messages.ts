import { channelMemberIds, channelMembers, requireMember } from './channels'
import { publishScoped } from './events'
import { parseMentions } from './mentions'
import { kindArticle, kindLabel, requireReadable } from './records'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type AttachmentInput, type RecordRef, type TeamAttachment, type TeamMessage, type TeamViewer } from './types'
import { attachmentsFromInput, dropTeamUploads, MAX_ATTACHMENTS, normalizeAttachment, signAttachment, storedAttachment } from './uploads'

export const MAX_BODY = 4000
export { MAX_ATTACHMENTS }
const PAGE = 40
const AROUND = 20

export const selectSql = (s: TeamScope, extra: { cols?: string; joins?: string } = {}) => `SELECT x.id, x.channel_id, x.author_id, ${s.users.nameSql} AS author_name, x.body, x.thread_root_id, x.mentions,
                       x.attachments, x.reactions, x.edited_at, x.deleted_at, x.created_at, x.records, x.forwarded_from, x.pinned_at, x.pinned_by,
                       (SELECT ${s.users.nameSql} FROM ${s.tables.messages} f ${s.users.join('f.author_id', 'LEFT')} WHERE f.id = x.forwarded_from) AS forwarded_author,
                       (SELECT COUNT(*) FROM ${s.tables.messages} r WHERE r.thread_root_id = x.id AND r.deleted_at IS NULL) AS reply_count${extra.cols ? `, ${extra.cols}` : ''}
                  FROM ${s.tables.messages} x ${s.users.join('x.author_id', 'LEFT')}${extra.joins ? ` ${extra.joins}` : ''}`

/** Attachments sit in the bucket under their key; readers get short-lived signed links. */
export async function presignAttachments(list: TeamMessage[]): Promise<TeamMessage[]> {
  if (!list.some(m => m.attachments.length)) return list
  return Promise.all(list.map(async m => (m.attachments.length ? { ...m, attachments: await Promise.all(m.attachments.map(signAttachment)) } : m)))
}

export function toMessage(r: any): TeamMessage {
  return {
    id: r.id,
    channelId: r.channel_id,
    authorId: r.author_id ?? null,
    authorName: r.author_name ?? 'Member',
    body: r.deleted_at ? '' : r.body,
    threadRootId: r.thread_root_id ?? null,
    mentions: r.mentions ?? [],
    attachments: r.deleted_at ? [] : (r.attachments ?? []).map(normalizeAttachment),
    reactions: r.deleted_at ? {} : (r.reactions ?? {}),
    editedAt: r.edited_at ?? null,
    deletedAt: r.deleted_at ?? null,
    createdAt: r.created_at,
    replyCount: Number(r.reply_count) || 0,
    records: r.deleted_at ? [] : (r.records ?? []),
    forwarded: r.forwarded_from && !r.deleted_at ? { authorName: r.forwarded_author ?? 'Member' } : null,
    pinnedAt: r.pinned_at ?? null,
    pinnedBy: r.pinned_by ?? null,
  }
}

async function loadMessage(id: string, s: TeamScope): Promise<TeamMessage | null> {
  const r = await s.db.queryOne(`${selectSql(s)} WHERE x.id = $1`, [id])
  return r ? toMessage(r) : null
}

/** Newest page by default, oldest-first. `before` pages back, `after` catches up (a reconnect), `around` centres on one message. */
export async function listMessages(
  adminId: string,
  channelId: string,
  opts: { before?: string; after?: string; around?: string; limit?: number; threadRootId?: string } = {},
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<{ messages: TeamMessage[]; hasMore: boolean; hasNewer: boolean; nextCursor: string | null; gone?: boolean }> {
  await requireMember(channelId, adminId, s)
  const limit = Math.min(Math.max(opts.limit ?? PAGE, 1), 100)
  const params: unknown[] = [channelId]
  let where = `x.channel_id = $1`
  if (opts.threadRootId) {
    params.push(opts.threadRootId)
    where += ` AND (x.thread_root_id = $${params.length} OR x.id = $${params.length})`
  } else where += ` AND x.thread_root_id IS NULL`
  if (opts.around) {
    // A reply centres on its thread's first message, which is what the channel timeline shows.
    const target = await s.db.queryOne<{ id: string; thread_root_id: string | null }>(`SELECT id, thread_root_id FROM ${s.tables.messages} WHERE id = $1 AND channel_id = $2`, [opts.around, channelId])
    if (!target) throw new TeamHubError(404, 'Message not found')
    const centre = opts.threadRootId ? target.id : (target.thread_root_id ?? target.id)
    params.push(centre)
    const ref = `(SELECT created_at, id FROM ${s.tables.messages} WHERE id = $${params.length})`
    const [older, self, newer] = await Promise.all([
      s.db.queryMany(`${selectSql(s)} WHERE ${where} AND (x.created_at, x.id) < ${ref} ORDER BY x.created_at DESC, x.id DESC LIMIT ${AROUND + 1}`, params),
      s.db.queryOne(`${selectSql(s)} WHERE x.id = $1`, [centre]),
      s.db.queryMany(`${selectSql(s)} WHERE ${where} AND (x.created_at, x.id) > ${ref} ORDER BY x.created_at ASC, x.id ASC LIMIT ${AROUND + 1}`, params),
    ])
    const list = [...older.slice(0, AROUND).reverse(), ...(self ? [self] : []), ...newer.slice(0, AROUND)].map(toMessage)
    const hasMore = older.length > AROUND
    return { messages: await presignAttachments(list), hasMore, hasNewer: newer.length > AROUND, nextCursor: hasMore && list.length ? list[0].id : null }
  }
  const cursor = (op: '<' | '>', id: string) => {
    params.push(id)
    where += ` AND (x.created_at, x.id) ${op} (SELECT created_at, id FROM ${s.tables.messages} WHERE id = $${params.length})`
  }
  const forward = !!opts.after
  if (opts.before) cursor('<', opts.before)
  if (opts.after) cursor('>', opts.after)
  params.push(limit + 1)
  const rows = await s.db.queryMany(`${selectSql(s)} WHERE ${where} ORDER BY x.created_at ${forward ? 'ASC' : 'DESC'}, x.id ${forward ? 'ASC' : 'DESC'} LIMIT $${params.length}`, params)
  // The message to catch up from was deleted with the chat's content: the reader starts over.
  if (opts.after && !rows.length && !(await s.db.queryOne(`SELECT 1 FROM ${s.tables.messages} WHERE id = $1`, [opts.after]))) return { messages: [], hasMore: false, hasNewer: false, nextCursor: null, gone: true }
  const hasMore = rows.length > limit
  const page = rows.slice(0, limit).map(toMessage)
  if (!forward) page.reverse()
  // The history contract's cursor (lib/shared/chat-history): the oldest held; a catch-up pages forward, so none.
  return { messages: await presignAttachments(page), hasMore, hasNewer: false, nextCursor: hasMore && !forward && page.length ? page[0].id : null }
}

export interface NewMessage {
  body: string
  threadRootId?: string | null
  attachments?: TeamAttachment[]
  records?: RecordRef[]
  forwardedFrom?: string | null
}

/** The write itself: row, read marker, fan-out and notifications. Callers have already checked membership and content. */
export async function insertMessage(
  adminId: string,
  channelId: string,
  m: { kind: 'dm' | 'group' },
  data: NewMessage,
  s: TeamScope = ADMIN_TEAM_SCOPE,
  opts: { notifyShare?: boolean } = {}
): Promise<TeamMessage> {
  const t = s.tables
  const body = data.body
  const attachments = (data.attachments ?? []).map(storedAttachment)
  const records = data.records ?? []
  const members = await channelMembers(channelId, s)
  const mentions = parseMentions(body, members).filter(id => id !== adminId)
  const row = await s.db.queryOne<{ id: string }>(
    `INSERT INTO ${t.messages} (channel_id, author_id, body, thread_root_id, mentions, attachments, records, forwarded_from)
     VALUES ($1, $2, $3, $4, $5::uuid[], $6::jsonb, $7::jsonb, $8) RETURNING id`,
    [channelId, adminId, body, data.threadRootId ?? null, mentions, JSON.stringify(attachments), JSON.stringify(records), data.forwardedFrom ?? null]
  )
  await s.db.query(`UPDATE ${t.channels} SET last_message_at = now() WHERE id = $1`, [channelId])
  // Writing in a channel means you've read it up to here.
  await s.db.query(`UPDATE ${t.members} SET last_read_at = now(), last_read_message_id = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, adminId, row!.id])
  const message = (await presignAttachments([(await loadMessage(row!.id, s))!]))[0]
  await publishScoped(s, members.map(x => x.adminId), { type: 'message', channelId, message })

  if (!s.notify) return message
  const author = members.find(x => x.adminId === adminId)?.name ?? 'A teammate'
  const link = `${s.pagePath}?tab=chat&channel=${channelId}`
  const notified = new Set<string>()
  for (const id of mentions) {
    notified.add(id)
    await s.notify({ type: 'team_mention', title: `${author} mentioned you`, message: body.slice(0, 140), link, recipientId: id })
  }
  // A shared record in a DM tells the other side; a share from a record page tells everyone else. No record data in the text.
  const shareTo = records.length && (m.kind === 'dm' || opts.notifyShare) ? members.filter(x => x.adminId !== adminId && !notified.has(x.adminId)) : []
  for (const other of shareTo) {
    notified.add(other.adminId)
    await s.notify({ type: 'team_share', title: `${author} shared ${kindArticle(records[0].kind)} ${kindLabel(records[0].kind)} with you`, message: body.slice(0, 140) || 'Open Team hub to see it', link, recipientId: other.adminId })
  }
  if (m.kind === 'dm' && !data.threadRootId && !shareTo.length) {
    const n = await s.db.queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM ${t.messages} WHERE channel_id = $1`, [channelId])
    const other = members.find(x => x.adminId !== adminId)
    if (Number(n?.n) === 1 && other && !notified.has(other.adminId)) {
      await s.notify({ type: 'team_dm', title: `New message from ${author}`, message: body.slice(0, 140), link, recipientId: other.adminId })
    }
  }
  return message
}

export async function postMessage(
  adminId: string,
  channelId: string,
  input: { body: string; threadRootId?: string | null; attachments?: AttachmentInput[]; records?: RecordRef[]; viewer?: TeamViewer },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<TeamMessage> {
  const t = s.tables
  const m = await requireMember(channelId, adminId, s)
  const body = input.body.trim()
  const attachments = await attachmentsFromInput(adminId, input.attachments, s)
  const records = await requireReadable(input.viewer, input.records ?? [], s)
  if (!body && !attachments.length && !records.length) throw new TeamHubError(400, 'Write a message first')
  if (body.length > MAX_BODY) throw new TeamHubError(400, `Messages are limited to ${MAX_BODY} characters`)
  if (input.threadRootId) {
    const root = await s.db.queryOne<{ thread_root_id: string | null }>(`SELECT thread_root_id FROM ${t.messages} WHERE id = $1 AND channel_id = $2`, [input.threadRootId, channelId])
    if (!root) throw new TeamHubError(404, 'That thread is gone')
    if (root.thread_root_id) throw new TeamHubError(400, 'Reply to the first message of the thread')
  }
  return insertMessage(adminId, channelId, m, { body, threadRootId: input.threadRootId, attachments, records }, s)
}

async function ownMessage(adminId: string, messageId: string, s: TeamScope) {
  const r = await s.db.queryOne<{ channel_id: string; author_id: string | null; deleted_at: string | null; attachments: TeamAttachment[] }>(`SELECT channel_id, author_id, deleted_at, attachments FROM ${s.tables.messages} WHERE id = $1`, [messageId])
  if (!r) throw new TeamHubError(404, 'Message not found')
  await requireMember(r.channel_id, adminId, s)
  if (r.deleted_at) throw new TeamHubError(404, 'Message not found')
  return r
}

export async function editMessage(adminId: string, messageId: string, bodyIn: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamMessage> {
  const r = await ownMessage(adminId, messageId, s)
  if (r.author_id !== adminId) throw new TeamHubError(403, 'You can only edit your own messages')
  const body = bodyIn.trim()
  if (!body) throw new TeamHubError(400, 'A message can not be empty')
  if (body.length > MAX_BODY) throw new TeamHubError(400, `Messages are limited to ${MAX_BODY} characters`)
  const mentions = parseMentions(body, await channelMembers(r.channel_id, s)).filter(id => id !== adminId)
  await s.db.query(`UPDATE ${s.tables.messages} SET body = $2, mentions = $3::uuid[], edited_at = now() WHERE id = $1`, [messageId, body, mentions])
  const message = (await presignAttachments([(await loadMessage(messageId, s))!]))[0]
  await publishScoped(s, await channelMemberIds(r.channel_id, s), { type: 'message_edited', channelId: r.channel_id, message })
  return message
}

const EMPTIED = `deleted_at = now(), body = '', mentions = '{}'::uuid[], attachments = '[]'::jsonb, records = '[]'::jsonb, reactions = '{}'::jsonb, pinned_at = NULL, pinned_by = NULL`

/** `moderator`: the store's owner or a controller administrator, who may delete anyone's messages in their chats. */
export async function deleteMessage(adminId: string, messageId: string, s: TeamScope = ADMIN_TEAM_SCOPE, moderator = false): Promise<void> {
  const r = await ownMessage(adminId, messageId, s)
  if (r.author_id !== adminId && !moderator) {
    const m = await requireMember(r.channel_id, adminId, s)
    if (m.kind !== 'group' || m.role !== 'owner') throw new TeamHubError(403, 'You can only delete your own messages')
  }
  await s.db.query(`UPDATE ${s.tables.messages} SET ${EMPTIED} WHERE id = $1`, [messageId])
  await dropTeamUploads([r], s)
  await publishScoped(s, await channelMemberIds(r.channel_id, s), { type: 'message_deleted', channelId: r.channel_id, messageId })
}

/** Deletes a chat's content for good, its members stay: everyone's messages and files, or only the member's own. */
export async function clearChannel(adminId: string, channelId: string, what: 'mine' | 'all', s: TeamScope = ADMIN_TEAM_SCOPE, moderator = false): Promise<void> {
  const m = await requireMember(channelId, adminId, s)
  const all = what === 'all'
  if (all && !moderator && !(m.kind === 'group' && m.role === 'owner')) throw new TeamHubError(403, "Only the group's owner or an account owner can delete everyone's messages")
  const t = s.tables.messages
  const mine = `x.channel_id = $1${all ? '' : ' AND x.author_id = $2'}`
  const params = all ? [channelId] : [channelId, adminId]
  const files = await s.db.queryMany<{ attachments: TeamAttachment[] }>(`SELECT x.attachments FROM ${t} x WHERE ${mine} AND x.attachments <> '[]'::jsonb`, params)
  // Replies go with the message they hang under, so one that others replied to is emptied and keeps its place.
  if (!all)
    await s.db.query(`UPDATE ${t} x SET ${EMPTIED} WHERE ${mine} AND x.deleted_at IS NULL AND EXISTS (SELECT 1 FROM ${t} r WHERE r.thread_root_id = x.id AND r.author_id IS DISTINCT FROM $2)`, params)
  await s.db.query(`DELETE FROM ${t} x WHERE ${mine}${all ? '' : ` AND NOT EXISTS (SELECT 1 FROM ${t} r WHERE r.thread_root_id = x.id AND r.author_id IS DISTINCT FROM $2)`}`, params)
  await dropTeamUploads(files, s)
  await publishScoped(s, await channelMemberIds(channelId, s), { type: 'cleared', channelId, authorId: all ? null : adminId })
}

export async function toggleReaction(adminId: string, messageId: string, emojiIn: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<Record<string, string[]>> {
  const emoji = emojiIn.trim()
  if (!emoji || emoji.length > 16 || /\s/.test(emoji)) throw new TeamHubError(400, 'Pick an emoji')
  const r = await ownMessage(adminId, messageId, s)
  const cur = (await s.db.queryOne<{ reactions: Record<string, string[]> }>(`SELECT reactions FROM ${s.tables.messages} WHERE id = $1`, [messageId]))?.reactions ?? {}
  const who = new Set(cur[emoji] ?? [])
  if (who.has(adminId)) who.delete(adminId)
  else who.add(adminId)
  const next = { ...cur }
  if (who.size) next[emoji] = [...who]
  else delete next[emoji]
  await s.db.query(`UPDATE ${s.tables.messages} SET reactions = $2::jsonb WHERE id = $1`, [messageId, JSON.stringify(next)])
  await publishScoped(s, await channelMemberIds(r.channel_id, s), { type: 'reaction', channelId: r.channel_id, messageId, reactions: next })
  return next
}

export async function markRead(adminId: string, channelId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<void> {
  await requireMember(channelId, adminId, s)
  const last = await s.db.queryOne<{ id: string }>(`SELECT id FROM ${s.tables.messages} WHERE channel_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [channelId])
  await s.db.query(`UPDATE ${s.tables.members} SET last_read_at = now(), last_read_message_id = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, adminId, last?.id ?? null])
  await publishScoped(s, [adminId], { type: 'read', channelId, adminId, at: new Date().toISOString() })
}
