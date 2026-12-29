import { channelMemberIds, requireMember } from './channels'
import { publishScoped } from './events'
import { presignAttachments, selectSql, toMessage } from './messages'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type TeamMessage } from './types'

/** Any channel member can pin or unpin a message; members see it live. */
export async function setPin(adminId: string, messageId: string, pinned: boolean, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ pinnedAt: string | null; pinnedBy: string | null }> {
  const r = await s.db.queryOne<{ channel_id: string; deleted_at: string | null }>(`SELECT channel_id, deleted_at FROM ${s.tables.messages} WHERE id = $1`, [messageId])
  if (!r) throw new TeamHubError(404, 'Message not found')
  await requireMember(r.channel_id, adminId, s)
  if (r.deleted_at) throw new TeamHubError(404, 'Message not found')
  const row = await s.db.queryOne<{ pinned_at: string | null; pinned_by: string | null }>(
    `UPDATE ${s.tables.messages} SET pinned_at = CASE WHEN $2::boolean THEN now() ELSE NULL END, pinned_by = CASE WHEN $2::boolean THEN $3::uuid ELSE NULL END WHERE id = $1 RETURNING pinned_at, pinned_by`,
    [messageId, pinned, adminId]
  )
  const state = { pinnedAt: row?.pinned_at ?? null, pinnedBy: row?.pinned_by ?? null }
  await publishScoped(s, await channelMemberIds(r.channel_id, s), { type: 'pin', channelId: r.channel_id, messageId, ...state })
  return state
}

/** Newest pin first; deleted messages drop out. */
export async function listPins(adminId: string, channelId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamMessage[]> {
  await requireMember(channelId, adminId, s)
  const rows = await s.db.queryMany(`${selectSql(s)} WHERE x.channel_id = $1 AND x.pinned_at IS NOT NULL AND x.deleted_at IS NULL ORDER BY x.pinned_at DESC, x.id DESC LIMIT 100`, [channelId])
  return presignAttachments(rows.map(toMessage))
}
