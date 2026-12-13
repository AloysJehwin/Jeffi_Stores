import { channelMemberIds, channelMembers, requireMember } from './channels'
import { publishScoped } from './events'
import { parseMentions } from './mentions'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type TeamAttachment, type TeamMessage } from './types'

export const MAX_BODY = 4000
export const MAX_ATTACHMENTS = 5
const PAGE = 40

const selectSql = (s: TeamScope) => `SELECT x.id, x.channel_id, x.author_id, ${s.users.nameSql} AS author_name, x.body, x.thread_root_id, x.mentions,
                       x.attachments, x.reactions, x.edited_at, x.deleted_at, x.created_at,
                       (SELECT COUNT(*) FROM ${s.tables.messages} r WHERE r.thread_root_id = x.id AND r.deleted_at IS NULL) AS reply_count
                  FROM ${s.tables.messages} x ${s.users.join('x.author_id', 'LEFT')}`

/** Attachments sit in the bucket under their key; readers get short-lived signed links. */
export async function presignAttachments(list: TeamMessage[]): Promise<TeamMessage[]> {
  if (!list.some(m => m.attachments.length)) return list
  const { presignStoredUrl } = await import('@/lib/shared/s3')
  return Promise.all(list.map(async m => (m.attachments.length ? { ...m, attachments: await Promise.all(m.attachments.map(async a => ({ ...a, url: await presignStoredUrl(a.url, 3600) }))) } : m)))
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
    attachments: r.deleted_at ? [] : (r.attachments ?? []),
    reactions: r.deleted_at ? {} : (r.reactions ?? {}),
    editedAt: r.edited_at ?? null,
    deletedAt: r.deleted_at ?? null,
    createdAt: r.created_at,
    replyCount: Number(r.reply_count) || 0,
  }
}

async function loadMessage(id: string, s: TeamScope): Promise<TeamMessage | null> {
  const r = await s.db.queryOne(`${selectSql(s)} WHERE x.id = $1`, [id])
  return r ? toMessage(r) : null
}

/** Newest page by default, oldest-first. `before` pages back, `after` catches up (a reconnect). */
export async function listMessages(
  adminId: string,
  channelId: string,
  opts: { before?: string; after?: string; limit?: number; threadRootId?: string } = {},
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<{ messages: TeamMessage[]; hasMore: boolean }> {
  await requireMember(channelId, adminId, s)
  const limit = Math.min(Math.max(opts.limit ?? PAGE, 1), 100)
  const params: unknown[] = [channelId]
  let where = `x.channel_id = $1`
  if (opts.threadRootId) {
    params.push(opts.threadRootId)
    where += ` AND (x.thread_root_id = $${params.length} OR x.id = $${params.length})`
  } else where += ` AND x.thread_root_id IS NULL`
  const cursor = (op: '<' | '>', id: string) => {
    params.push(id)
    where += ` AND (x.created_at, x.id) ${op} (SELECT created_at, id FROM ${s.tables.messages} WHERE id = $${params.length})`
  }
  const forward = !!opts.after
  if (opts.before) cursor('<', opts.before)
  if (opts.after) cursor('>', opts.after)
  params.push(limit + 1)
  const rows = await s.db.queryMany(`${selectSql(s)} WHERE ${where} ORDER BY x.created_at ${forward ? 'ASC' : 'DESC'}, x.id ${forward ? 'ASC' : 'DESC'} LIMIT $${params.length}`, params)
  const hasMore = rows.length > limit
  const page = rows.slice(0, limit).map(toMessage)
  return { messages: await presignAttachments(forward ? page : page.reverse()), hasMore }
}

function cleanAttachments(list: TeamAttachment[] | undefined): TeamAttachment[] {
  return (list ?? []).slice(0, MAX_ATTACHMENTS).map(a => ({
    url: String(a.url).slice(0, 2000),
    name: String(a.name).slice(0, 200),
    type: String(a.type).slice(0, 100),
    size: Math.max(0, Number(a.size) || 0),
  }))
}

export async function postMessage(
  adminId: string,
  channelId: string,
  input: { body: string; threadRootId?: string | null; attachments?: TeamAttachment[] },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<TeamMessage> {
  const t = s.tables
  const m = await requireMember(channelId, adminId, s)
  const body = input.body.trim()
  const attachments = cleanAttachments(input.attachments)
  if (!body && !attachments.length) throw new TeamHubError(400, 'Write a message first')
  if (body.length > MAX_BODY) throw new TeamHubError(400, `Messages are limited to ${MAX_BODY} characters`)
  if (input.threadRootId) {
    const root = await s.db.queryOne<{ thread_root_id: string | null }>(`SELECT thread_root_id FROM ${t.messages} WHERE id = $1 AND channel_id = $2`, [input.threadRootId, channelId])
    if (!root) throw new TeamHubError(404, 'That thread is gone')
    if (root.thread_root_id) throw new TeamHubError(400, 'Reply to the first message of the thread')
  }
  const members = await channelMembers(channelId, s)
  const mentions = parseMentions(body, members).filter(id => id !== adminId)
  const row = await s.db.queryOne<{ id: string }>(
    `INSERT INTO ${t.messages} (channel_id, author_id, body, thread_root_id, mentions, attachments)
     VALUES ($1, $2, $3, $4, $5::uuid[], $6::jsonb) RETURNING id`,
    [channelId, adminId, body, input.threadRootId ?? null, mentions, JSON.stringify(attachments)]
  )
  await s.db.query(`UPDATE ${t.channels} SET last_message_at = now() WHERE id = $1`, [channelId])
  // Writing in a channel means you've read it up to here.
  await s.db.query(`UPDATE ${t.members} SET last_read_at = now(), last_read_message_id = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, adminId, row!.id])
  const message = (await loadMessage(row!.id, s))!
  await publishScoped(s, members.map(x => x.adminId), { type: 'message', channelId, message })

  if (!s.notify) return message
  const author = members.find(x => x.adminId === adminId)?.name ?? 'A teammate'
  const link = `${s.pagePath}?tab=chat&channel=${channelId}`
  const notified = new Set<string>()
  for (const id of mentions) {
    notified.add(id)
    await s.notify({ type: 'team_mention', title: `${author} mentioned you`, message: body.slice(0, 140), link, recipientId: id })
  }
  if (m.kind === 'dm' && !input.threadRootId) {
    const n = await s.db.queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM ${t.messages} WHERE channel_id = $1`, [channelId])
    const other = members.find(x => x.adminId !== adminId)
    if (Number(n?.n) === 1 && other && !notified.has(other.adminId)) {
      await s.notify({ type: 'team_dm', title: `New message from ${author}`, message: body.slice(0, 140), link, recipientId: other.adminId })
    }
  }
  return message
}

async function ownMessage(adminId: string, messageId: string, s: TeamScope) {
  const r = await s.db.queryOne<{ channel_id: string; author_id: string | null; deleted_at: string | null }>(`SELECT channel_id, author_id, deleted_at FROM ${s.tables.messages} WHERE id = $1`, [messageId])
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
  const message = (await loadMessage(messageId, s))!
  await publishScoped(s, await channelMemberIds(r.channel_id, s), { type: 'message_edited', channelId: r.channel_id, message })
  return message
}

export async function deleteMessage(adminId: string, messageId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<void> {
  const r = await ownMessage(adminId, messageId, s)
  if (r.author_id !== adminId) throw new TeamHubError(403, 'You can only delete your own messages')
  await s.db.query(`UPDATE ${s.tables.messages} SET deleted_at = now(), body = '', attachments = '[]'::jsonb, reactions = '{}'::jsonb WHERE id = $1`, [messageId])
  await publishScoped(s, await channelMemberIds(r.channel_id, s), { type: 'message_deleted', channelId: r.channel_id, messageId })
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
