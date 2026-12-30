import { openDm, requireMember } from './channels'
import { insertMessage } from './messages'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError } from './types'
import { normalizeAttachment } from './uploads'

export const MAX_FORWARD_TARGETS = 10

/** Copies a message (body, attachments by key, records) to other channels or DMs, each with the sender's optional note first. */
export async function forwardMessage(
  adminId: string,
  messageId: string,
  input: { channelIds?: string[]; adminIds?: string[]; note?: string | null },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<string[]> {
  const src = await s.db.queryOne<{ id: string; channel_id: string; body: string; attachments: any[]; records: any[]; deleted_at: string | null }>(
    `SELECT id, channel_id, body, attachments, records, deleted_at FROM ${s.tables.messages} WHERE id = $1`,
    [messageId]
  )
  if (!src) throw new TeamHubError(404, 'Message not found')
  await requireMember(src.channel_id, adminId, s)
  if (src.deleted_at) throw new TeamHubError(400, 'That message was deleted')
  const direct = [...new Set(input.adminIds ?? [])]
  const chosen = [...new Set(input.channelIds ?? [])]
  if (!chosen.length && !direct.length) throw new TeamHubError(400, 'Pick where to send it')
  if (chosen.length + direct.length > MAX_FORWARD_TARGETS) throw new TeamHubError(400, `Forward to up to ${MAX_FORWARD_TARGETS} places at a time`)
  for (const id of chosen) await requireMember(id, adminId, s)
  const channelIds = [...chosen]
  for (const id of direct) {
    const { channelId } = await openDm(adminId, id, s)
    if (!channelIds.includes(channelId)) channelIds.push(channelId)
  }
  const note = input.note?.trim()
  const attachments = (src.attachments ?? []).map(normalizeAttachment)
  for (const channelId of channelIds) {
    const m = await requireMember(channelId, adminId, s)
    if (note) await insertMessage(adminId, channelId, m, { body: note }, s)
    await insertMessage(adminId, channelId, m, { body: src.body, attachments, records: src.records ?? [], forwardedFrom: src.id }, s)
  }
  return channelIds
}
