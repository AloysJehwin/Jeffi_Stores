import { query, queryMany, queryOne } from '@/lib/shared/db'
import { publishTeamEvent } from './events'
import { TeamHubError, type TeamChannel } from './types'

// Channels and who is in them. Only members read or post; only owners manage a group.

/** Display name SQL for an admin row `a` joined to its user `u`. */
export const NAME_SQL = `COALESCE(NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), ''), u.email, 'Member')`
const ADMIN_JOIN = `admins a JOIN users u ON u.id = a.user_id`

export const dmKey = (a: string, b: string) => [a, b].sort().join(':')

export async function memberRole(channelId: string, adminId: string): Promise<{ role: 'owner' | 'member'; kind: 'dm' | 'group' } | null> {
  return queryOne(
    `SELECT m.role, c.kind FROM team_channel_members m JOIN team_channels c ON c.id = m.channel_id
      WHERE m.channel_id = $1 AND m.admin_id = $2 AND c.archived_at IS NULL`,
    [channelId, adminId]
  )
}

export async function requireMember(channelId: string, adminId: string) {
  const m = await memberRole(channelId, adminId)
  if (!m) throw new TeamHubError(404, 'Channel not found')
  return m
}

export async function channelMemberIds(channelId: string): Promise<string[]> {
  const rows = await queryMany<{ admin_id: string }>(`SELECT admin_id FROM team_channel_members WHERE channel_id = $1`, [channelId])
  return rows.map(r => r.admin_id)
}

export async function channelMembers(channelId: string): Promise<{ adminId: string; name: string; email: string }[]> {
  const rows = await queryMany<{ admin_id: string; name: string; email: string }>(
    `SELECT m.admin_id, ${NAME_SQL} AS name, COALESCE(u.email, '') AS email
       FROM team_channel_members m JOIN ${ADMIN_JOIN} ON a.id = m.admin_id WHERE m.channel_id = $1 ORDER BY m.joined_at`,
    [channelId]
  )
  return rows.map(r => ({ adminId: r.admin_id, name: r.name, email: r.email }))
}

export async function listChannels(adminId: string): Promise<TeamChannel[]> {
  const rows = await queryMany<any>(
    `SELECT c.id, c.kind, c.name, c.topic, c.created_by, c.last_message_at, m.muted, m.role,
            (SELECT COUNT(*) FROM team_messages x
              WHERE x.channel_id = c.id AND x.deleted_at IS NULL AND x.author_id IS DISTINCT FROM $1
                AND x.created_at > m.last_read_at) AS unread,
            lm.body AS lm_body, lm.author_name AS lm_author, lm.created_at AS lm_at
       FROM team_channels c
       JOIN team_channel_members m ON m.channel_id = c.id AND m.admin_id = $1
       LEFT JOIN LATERAL (
         SELECT x.body, ${NAME_SQL} AS author_name, x.created_at
           FROM team_messages x LEFT JOIN admins a ON a.id = x.author_id LEFT JOIN users u ON u.id = a.user_id
          WHERE x.channel_id = c.id AND x.deleted_at IS NULL ORDER BY x.created_at DESC, x.id DESC LIMIT 1
       ) lm ON true
      WHERE c.archived_at IS NULL
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC`,
    [adminId]
  )
  if (!rows.length) return []
  const mem = await queryMany<{ channel_id: string; admin_id: string; name: string }>(
    `SELECT m.channel_id, m.admin_id, ${NAME_SQL} AS name
       FROM team_channel_members m JOIN ${ADMIN_JOIN} ON a.id = m.admin_id WHERE m.channel_id = ANY($1::uuid[])`,
    [rows.map(r => r.id)]
  )
  return rows.map(r => {
    const members = mem.filter(m => m.channel_id === r.id).map(m => ({ adminId: m.admin_id, name: m.name }))
    const other = members.find(m => m.adminId !== adminId)
    return {
      id: r.id,
      kind: r.kind,
      name: r.kind === 'dm' ? (other?.name ?? 'Direct message') : (r.name ?? 'Group'),
      topic: r.topic ?? null,
      createdBy: r.created_by ?? null,
      lastMessageAt: r.last_message_at ?? null,
      unread: Number(r.unread) || 0,
      muted: !!r.muted,
      role: r.role,
      members,
      lastMessage: r.lm_at ? { body: r.lm_body ?? '', authorName: r.lm_author ?? '', createdAt: r.lm_at } : null,
    }
  })
}

async function activeAdmin(id: string): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 FROM admins WHERE id = $1 AND is_active IS NOT FALSE AND role IS DISTINCT FROM 'service_account'`, [id]))
}

/** The DM between two members, made on first use. */
export async function openDm(adminId: string, otherId: string): Promise<{ channelId: string; created: boolean }> {
  if (adminId === otherId) throw new TeamHubError(400, 'Pick someone else')
  if (!(await activeAdmin(otherId))) throw new TeamHubError(404, 'Member not found')
  const key = dmKey(adminId, otherId)
  const made = await queryOne<{ id: string }>(
    `INSERT INTO team_channels (kind, dm_key, created_by) VALUES ('dm', $1, $2) ON CONFLICT (dm_key) DO NOTHING RETURNING id`,
    [key, adminId]
  )
  const id = made?.id ?? (await queryOne<{ id: string }>(`SELECT id FROM team_channels WHERE dm_key = $1`, [key]))!.id
  await query(
    `INSERT INTO team_channel_members (channel_id, admin_id, role) VALUES ($1, $2, 'member'), ($1, $3, 'member') ON CONFLICT DO NOTHING`,
    [id, adminId, otherId]
  )
  if (made) await publishTeamEvent([adminId, otherId], { type: 'channel', channelId: id })
  return { channelId: id, created: !!made }
}

export async function createGroup(adminId: string, input: { name: string; topic?: string | null; memberIds: string[] }): Promise<string> {
  const name = input.name.trim().slice(0, 120)
  if (!name) throw new TeamHubError(400, 'A group needs a name')
  const ids = [...new Set(input.memberIds.filter(id => id !== adminId))]
  const valid = ids.length ? await queryMany<{ id: string }>(`SELECT id FROM admins WHERE id = ANY($1::uuid[]) AND is_active IS NOT FALSE`, [ids]) : []
  const ch = await queryOne<{ id: string }>(
    `INSERT INTO team_channels (kind, name, topic, created_by) VALUES ('group', $1, $2, $3) RETURNING id`,
    [name, input.topic?.trim() || null, adminId]
  )
  const id = ch!.id
  await query(`INSERT INTO team_channel_members (channel_id, admin_id, role) VALUES ($1, $2, 'owner')`, [id, adminId])
  if (valid.length) {
    await query(
      `INSERT INTO team_channel_members (channel_id, admin_id, role) SELECT $1, x, 'member' FROM unnest($2::uuid[]) AS x ON CONFLICT DO NOTHING`,
      [id, valid.map(v => v.id)]
    )
  }
  await publishTeamEvent([adminId, ...valid.map(v => v.id)], { type: 'channel', channelId: id })
  return id
}

async function requireOwnerOfGroup(channelId: string, adminId: string) {
  const m = await requireMember(channelId, adminId)
  if (m.kind !== 'group') throw new TeamHubError(400, 'Direct messages have no members to manage')
  if (m.role !== 'owner') throw new TeamHubError(403, 'Only a group owner can do that')
}

export async function addMembers(channelId: string, actorId: string, adminIds: string[]): Promise<void> {
  await requireOwnerOfGroup(channelId, actorId)
  const valid = await queryMany<{ id: string }>(`SELECT id FROM admins WHERE id = ANY($1::uuid[]) AND is_active IS NOT FALSE`, [adminIds])
  if (!valid.length) return
  await query(
    `INSERT INTO team_channel_members (channel_id, admin_id, role) SELECT $1, x, 'member' FROM unnest($2::uuid[]) AS x ON CONFLICT DO NOTHING`,
    [channelId, valid.map(v => v.id)]
  )
  await publishTeamEvent([...(await channelMemberIds(channelId))], { type: 'channel', channelId })
}

/** An owner removes anyone; a member may remove themselves. The last owner can't leave an occupied group. */
export async function removeMember(channelId: string, actorId: string, targetId: string): Promise<void> {
  const m = await requireMember(channelId, actorId)
  if (m.kind !== 'group') throw new TeamHubError(400, 'Direct messages have no members to manage')
  if (actorId !== targetId && m.role !== 'owner') throw new TeamHubError(403, 'Only a group owner can do that')
  const before = await channelMemberIds(channelId)
  if (m.role === 'owner' && actorId === targetId) {
    const owners = await queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM team_channel_members WHERE channel_id = $1 AND role = 'owner'`, [channelId])
    if (Number(owners?.n) <= 1 && before.length > 1) throw new TeamHubError(400, 'Make another member an owner before leaving')
  }
  await query(`DELETE FROM team_channel_members WHERE channel_id = $1 AND admin_id = $2`, [channelId, targetId])
  await publishTeamEvent(before, { type: 'channel', channelId })
}

export async function updateGroup(channelId: string, actorId: string, patch: { name?: string; topic?: string | null; archived?: boolean; muted?: boolean }): Promise<void> {
  if (patch.muted !== undefined) {
    await requireMember(channelId, actorId)
    await query(`UPDATE team_channel_members SET muted = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, actorId, patch.muted])
  }
  if (patch.name === undefined && patch.topic === undefined && patch.archived === undefined) return
  await requireOwnerOfGroup(channelId, actorId)
  if (patch.name !== undefined && !patch.name.trim()) throw new TeamHubError(400, 'A group needs a name')
  await query(
    `UPDATE team_channels SET name = COALESCE($2, name), topic = CASE WHEN $3::boolean THEN $4 ELSE topic END,
            archived_at = CASE WHEN $5::boolean IS NULL THEN archived_at WHEN $5 THEN now() ELSE NULL END WHERE id = $1`,
    [channelId, patch.name?.trim().slice(0, 120) ?? null, patch.topic !== undefined, patch.topic?.trim() || null, patch.archived ?? null]
  )
  await publishTeamEvent(await channelMemberIds(channelId), { type: 'channel', channelId })
}
