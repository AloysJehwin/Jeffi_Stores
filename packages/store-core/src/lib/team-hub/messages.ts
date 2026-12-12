import { query, queryMany, queryOne } from '@/lib/shared/db'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { channelMemberIds, channelMembers, NAME_SQL, requireMember } from './channels'
import { publishTeamEvent } from './events'
import { parseMentions } from './mentions'
import { TeamHubError, type TeamAttachment, type TeamMessage } from './types'

export const MAX_BODY = 4000
export const MAX_ATTACHMENTS = 5
const PAGE = 40

const SELECT = `SELECT x.id, x.channel_id, x.author_id, ${NAME_SQL} AS author_name, x.body, x.thread_root_id, x.mentions,
                       x.attachments, x.reactions, x.edited_at, x.deleted_at, x.created_at,
                       (SELECT COUNT(*) FROM team_messages r WHERE r.thread_root_id = x.id AND r.deleted_at IS NULL) AS reply_count
                  FROM team_messages x LEFT JOIN admins a ON a.id = x.author_id LEFT JOIN users u ON u.id = a.user_id`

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

async function loadMessage(id: string): Promise<TeamMessage | null> {
  const r = await queryOne(`${SELECT} WHERE x.id = $1`, [id])
  return r ? toMessage(r) : null
}

/** Newest page by default, oldest-first. `before` pages back, `after` catches up (a reconnect). */
export async function listMessages(
  adminId: string,
  channelId: string,
  opts: { before?: string; after?: string; limit?: number; threadRootId?: string } = {}
): Promise<{ messages: TeamMessage[]; hasMore: boolean }> {
  await requireMember(channelId, adminId)
  const limit = Math.min(Math.max(opts.limit ?? PAGE, 1), 100)
  const params: unknown[] = [channelId]
  let where = `x.channel_id = $1`
  if (opts.threadRootId) {
    params.push(opts.threadRootId)
    where += ` AND (x.thread_root_id = $${params.length} OR x.id = $${params.length})`
  } else where += ` AND x.thread_root_id IS NULL`
  const cursor = (op: '<' | '>', id: string) => {
    params.push(id)
    where += ` AND (x.created_at, x.id) ${op} (SELECT created_at, id FROM team_messages WHERE id = $${params.length})`
  }
  const forward = !!opts.after
  if (opts.before) cursor('<', opts.before)
  if (opts.after) cursor('>', opts.after)
  params.push(limit + 1)
  const rows = await queryMany(`${SELECT} WHERE ${where} ORDER BY x.created_at ${forward ? 'ASC' : 'DESC'}, x.id ${forward ? 'ASC' : 'DESC'} LIMIT $${params.length}`, params)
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
  input: { body: string; threadRootId?: string | null; attachments?: TeamAttachment[] }
): Promise<TeamMessage> {
  const m = await requireMember(channelId, adminId)
  const body = input.body.trim()
  const attachments = cleanAttachments(input.attachments)
  if (!body && !attachments.length) throw new TeamHubError(400, 'Write a message first')
  if (body.length > MAX_BODY) throw new TeamHubError(400, `Messages are limited to ${MAX_BODY} characters`)
  if (input.threadRootId) {
    const root = await queryOne<{ thread_root_id: string | null }>(`SELECT thread_root_id FROM team_messages WHERE id = $1 AND channel_id = $2`, [input.threadRootId, channelId])
    if (!root) throw new TeamHubError(404, 'That thread is gone')
    if (root.thread_root_id) throw new TeamHubError(400, 'Reply to the first message of the thread')
  }
  const members = await channelMembers(channelId)
  const mentions = parseMentions(body, members).filter(id => id !== adminId)
  const row = await queryOne<{ id: string }>(
    `INSERT INTO team_messages (channel_id, author_id, body, thread_root_id, mentions, attachments)
     VALUES ($1, $2, $3, $4, $5::uuid[], $6::jsonb) RETURNING id`,
    [channelId, adminId, body, input.threadRootId ?? null, mentions, JSON.stringify(attachments)]
  )
  await query(`UPDATE team_channels SET last_message_at = now() WHERE id = $1`, [channelId])
  // Writing in a channel means you've read it up to here.
  await query(`UPDATE team_channel_members SET last_read_at = now(), last_read_message_id = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, adminId, row!.id])
  const message = (await loadMessage(row!.id))!
  await publishTeamEvent(members.map(x => x.adminId), { type: 'message', channelId, message })

  const author = members.find(x => x.adminId === adminId)?.name ?? 'A teammate'
  const link = `/admin/team-hub?tab=chat&channel=${channelId}`
  const notified = new Set<string>()
  for (const id of mentions) {
    notified.add(id)
    await createAdminNotification({ type: 'team_mention', category: 'team', title: `${author} mentioned you`, message: body.slice(0, 140), link, recipientAdminId: id, scope: 'team_hub:read' })
  }
  if (m.kind === 'dm' && !input.threadRootId) {
    const n = await queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM team_messages WHERE channel_id = $1`, [channelId])
    const other = members.find(x => x.adminId !== adminId)
    if (Number(n?.n) === 1 && other && !notified.has(other.adminId)) {
      await createAdminNotification({ type: 'team_dm', category: 'team', title: `New message from ${author}`, message: body.slice(0, 140), link, recipientAdminId: other.adminId, scope: 'team_hub:read' })
    }
  }
  return message
}

async function ownMessage(adminId: string, messageId: string) {
  const r = await queryOne<{ channel_id: string; author_id: string | null; deleted_at: string | null }>(`SELECT channel_id, author_id, deleted_at FROM team_messages WHERE id = $1`, [messageId])
  if (!r) throw new TeamHubError(404, 'Message not found')
  await requireMember(r.channel_id, adminId)
  if (r.deleted_at) throw new TeamHubError(404, 'Message not found')
  return r
}

export async function editMessage(adminId: string, messageId: string, bodyIn: string): Promise<TeamMessage> {
  const r = await ownMessage(adminId, messageId)
  if (r.author_id !== adminId) throw new TeamHubError(403, 'You can only edit your own messages')
  const body = bodyIn.trim()
  if (!body) throw new TeamHubError(400, 'A message can not be empty')
  if (body.length > MAX_BODY) throw new TeamHubError(400, `Messages are limited to ${MAX_BODY} characters`)
  const mentions = parseMentions(body, await channelMembers(r.channel_id)).filter(id => id !== adminId)
  await query(`UPDATE team_messages SET body = $2, mentions = $3::uuid[], edited_at = now() WHERE id = $1`, [messageId, body, mentions])
  const message = (await loadMessage(messageId))!
  await publishTeamEvent(await channelMemberIds(r.channel_id), { type: 'message_edited', channelId: r.channel_id, message })
  return message
}

export async function deleteMessage(adminId: string, messageId: string): Promise<void> {
  const r = await ownMessage(adminId, messageId)
  if (r.author_id !== adminId) throw new TeamHubError(403, 'You can only delete your own messages')
  await query(`UPDATE team_messages SET deleted_at = now(), body = '', attachments = '[]'::jsonb, reactions = '{}'::jsonb WHERE id = $1`, [messageId])
  await publishTeamEvent(await channelMemberIds(r.channel_id), { type: 'message_deleted', channelId: r.channel_id, messageId })
}

export async function toggleReaction(adminId: string, messageId: string, emojiIn: string): Promise<Record<string, string[]>> {
  const emoji = emojiIn.trim()
  if (!emoji || emoji.length > 16 || /\s/.test(emoji)) throw new TeamHubError(400, 'Pick an emoji')
  const r = await ownMessage(adminId, messageId)
  const cur = (await queryOne<{ reactions: Record<string, string[]> }>(`SELECT reactions FROM team_messages WHERE id = $1`, [messageId]))?.reactions ?? {}
  const who = new Set(cur[emoji] ?? [])
  if (who.has(adminId)) who.delete(adminId)
  else who.add(adminId)
  const next = { ...cur }
  if (who.size) next[emoji] = [...who]
  else delete next[emoji]
  await query(`UPDATE team_messages SET reactions = $2::jsonb WHERE id = $1`, [messageId, JSON.stringify(next)])
  await publishTeamEvent(await channelMemberIds(r.channel_id), { type: 'reaction', channelId: r.channel_id, messageId, reactions: next })
  return next
}

export async function markRead(adminId: string, channelId: string): Promise<void> {
  await requireMember(channelId, adminId)
  const last = await queryOne<{ id: string }>(`SELECT id FROM team_messages WHERE channel_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [channelId])
  await query(`UPDATE team_channel_members SET last_read_at = now(), last_read_message_id = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, adminId, last?.id ?? null])
  await publishTeamEvent([adminId], { type: 'read', channelId, adminId, at: new Date().toISOString() })
}
