import { publishScoped } from './events'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type TeamChannel } from './types'

// Channels and who is in them. Only members read or post; only owners manage a group. Every function takes the scope
// last and defaults to the store admin's.

/** Display name SQL for an admin row `a` joined to its user `u`. */
export const NAME_SQL = ADMIN_TEAM_SCOPE.users.nameSql

export const dmKey = (a: string, b: string) => [a, b].sort().join(':')

export async function memberRole(channelId: string, adminId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ role: 'owner' | 'member'; kind: 'dm' | 'group' } | null> {
  const t = s.tables
  return s.db.queryOne(
    `SELECT m.role, c.kind FROM ${t.members} m JOIN ${t.channels} c ON c.id = m.channel_id
      WHERE m.channel_id = $1 AND m.admin_id = $2 AND c.archived_at IS NULL`,
    [channelId, adminId]
  )
}

export async function requireMember(channelId: string, adminId: string, s: TeamScope = ADMIN_TEAM_SCOPE) {
  const m = await memberRole(channelId, adminId, s)
  if (!m) throw new TeamHubError(404, 'Channel not found')
  return m
}

export async function channelMemberIds(channelId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<string[]> {
  const rows = await s.db.queryMany<{ admin_id: string }>(`SELECT admin_id FROM ${s.tables.members} WHERE channel_id = $1`, [channelId])
  return rows.map(r => r.admin_id)
}

export async function channelMembers(channelId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ adminId: string; name: string; email: string }[]> {
  const u = s.users
  const rows = await s.db.queryMany<{ admin_id: string; name: string; email: string }>(
    `SELECT m.admin_id, ${u.nameSql} AS name, COALESCE(${u.emailSql}, '') AS email
       FROM ${s.tables.members} m ${u.join('m.admin_id')} WHERE m.channel_id = $1 ORDER BY m.joined_at`,
    [channelId]
  )
  return rows.map(r => ({ adminId: r.admin_id, name: r.name, email: r.email }))
}

export async function listChannels(adminId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamChannel[]> {
  const t = s.tables
  const u = s.users
  const rows = await s.db.queryMany<any>(
    `SELECT c.id, c.kind, c.name, c.topic, c.created_by, c.last_message_at, m.muted, m.role,
            (SELECT COUNT(*) FROM ${t.messages} x
              WHERE x.channel_id = c.id AND x.deleted_at IS NULL AND x.author_id IS DISTINCT FROM $1
                AND x.created_at > m.last_read_at) AS unread,
            lm.body AS lm_body, lm.author_name AS lm_author, lm.created_at AS lm_at
       FROM ${t.channels} c
       JOIN ${t.members} m ON m.channel_id = c.id AND m.admin_id = $1
       LEFT JOIN LATERAL (
         SELECT x.body, ${u.nameSql} AS author_name, x.created_at
           FROM ${t.messages} x ${u.join('x.author_id', 'LEFT')}
          WHERE x.channel_id = c.id AND x.deleted_at IS NULL ORDER BY x.created_at DESC, x.id DESC LIMIT 1
       ) lm ON true
      WHERE c.archived_at IS NULL
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC`,
    [adminId]
  )
  if (!rows.length) return []
  const mem = await s.db.queryMany<{ channel_id: string; admin_id: string; name: string }>(
    `SELECT m.channel_id, m.admin_id, ${u.nameSql} AS name
       FROM ${t.members} m ${u.join('m.admin_id')} WHERE m.channel_id = ANY($1::uuid[])`,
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

async function activeMember(id: string, s: TeamScope): Promise<boolean> {
  return !!(await s.db.queryOne(`SELECT 1 FROM ${s.users.from} WHERE a.id = $1 AND ${s.users.activeSql}`, [id]))
}

/** The DM between two members, made on first use. */
export async function openDm(adminId: string, otherId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<{ channelId: string; created: boolean }> {
  const t = s.tables
  if (adminId === otherId) throw new TeamHubError(400, 'Pick someone else')
  if (!(await activeMember(otherId, s))) throw new TeamHubError(404, 'Member not found')
  const key = dmKey(adminId, otherId)
  const made = await s.db.queryOne<{ id: string }>(
    `INSERT INTO ${t.channels} (kind, dm_key, created_by) VALUES ('dm', $1, $2) ON CONFLICT (dm_key) DO NOTHING RETURNING id`,
    [key, adminId]
  )
  const id = made?.id ?? (await s.db.queryOne<{ id: string }>(`SELECT id FROM ${t.channels} WHERE dm_key = $1`, [key]))!.id
  await s.db.query(`INSERT INTO ${t.members} (channel_id, admin_id, role) VALUES ($1, $2, 'member'), ($1, $3, 'member') ON CONFLICT DO NOTHING`, [id, adminId, otherId])
  if (made) await publishScoped(s, [adminId, otherId], { type: 'channel', channelId: id })
  return { channelId: id, created: !!made }
}

export async function createGroup(adminId: string, input: { name: string; topic?: string | null; memberIds: string[] }, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<string> {
  const t = s.tables
  const name = input.name.trim().slice(0, 120)
  if (!name) throw new TeamHubError(400, 'A group needs a name')
  const ids = [...new Set(input.memberIds.filter(id => id !== adminId))]
  const valid = ids.length ? await s.db.queryMany<{ id: string }>(`SELECT a.id FROM ${s.users.from} WHERE a.id = ANY($1::uuid[]) AND ${s.users.memberSql}`, [ids]) : []
  const ch = await s.db.queryOne<{ id: string }>(`INSERT INTO ${t.channels} (kind, name, topic, created_by) VALUES ('group', $1, $2, $3) RETURNING id`, [name, input.topic?.trim() || null, adminId])
  const id = ch!.id
  await s.db.query(`INSERT INTO ${t.members} (channel_id, admin_id, role) VALUES ($1, $2, 'owner')`, [id, adminId])
  if (valid.length) {
    await s.db.query(`INSERT INTO ${t.members} (channel_id, admin_id, role) SELECT $1, x, 'member' FROM unnest($2::uuid[]) AS x ON CONFLICT DO NOTHING`, [id, valid.map(v => v.id)])
  }
  await publishScoped(s, [adminId, ...valid.map(v => v.id)], { type: 'channel', channelId: id })
  return id
}

async function requireOwnerOfGroup(channelId: string, adminId: string, s: TeamScope) {
  const m = await requireMember(channelId, adminId, s)
  if (m.kind !== 'group') throw new TeamHubError(400, 'Direct messages have no members to manage')
  if (m.role !== 'owner') throw new TeamHubError(403, 'Only a group owner can do that')
}

export async function addMembers(channelId: string, actorId: string, adminIds: string[], s: TeamScope = ADMIN_TEAM_SCOPE): Promise<void> {
  await requireOwnerOfGroup(channelId, actorId, s)
  const valid = await s.db.queryMany<{ id: string }>(`SELECT a.id FROM ${s.users.from} WHERE a.id = ANY($1::uuid[]) AND ${s.users.memberSql}`, [adminIds])
  if (!valid.length) return
  await s.db.query(`INSERT INTO ${s.tables.members} (channel_id, admin_id, role) SELECT $1, x, 'member' FROM unnest($2::uuid[]) AS x ON CONFLICT DO NOTHING`, [channelId, valid.map(v => v.id)])
  await publishScoped(s, [...(await channelMemberIds(channelId, s))], { type: 'channel', channelId })
}

/** An owner removes anyone; a member may remove themselves. The last owner can't leave an occupied group. */
export async function removeMember(channelId: string, actorId: string, targetId: string, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<void> {
  const m = await requireMember(channelId, actorId, s)
  if (m.kind !== 'group') throw new TeamHubError(400, 'Direct messages have no members to manage')
  if (actorId !== targetId && m.role !== 'owner') throw new TeamHubError(403, 'Only a group owner can do that')
  const before = await channelMemberIds(channelId, s)
  if (m.role === 'owner' && actorId === targetId) {
    const owners = await s.db.queryOne<{ n: string }>(`SELECT COUNT(*) AS n FROM ${s.tables.members} WHERE channel_id = $1 AND role = 'owner'`, [channelId])
    if (Number(owners?.n) <= 1 && before.length > 1) throw new TeamHubError(400, 'Make another member an owner before leaving')
  }
  await s.db.query(`DELETE FROM ${s.tables.members} WHERE channel_id = $1 AND admin_id = $2`, [channelId, targetId])
  await publishScoped(s, before, { type: 'channel', channelId })
}

export async function updateGroup(
  channelId: string,
  actorId: string,
  patch: { name?: string; topic?: string | null; archived?: boolean; muted?: boolean },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<void> {
  const t = s.tables
  if (patch.muted !== undefined) {
    await requireMember(channelId, actorId, s)
    await s.db.query(`UPDATE ${t.members} SET muted = $3 WHERE channel_id = $1 AND admin_id = $2`, [channelId, actorId, patch.muted])
  }
  if (patch.name === undefined && patch.topic === undefined && patch.archived === undefined) return
  await requireOwnerOfGroup(channelId, actorId, s)
  if (patch.name !== undefined && !patch.name.trim()) throw new TeamHubError(400, 'A group needs a name')
  await s.db.query(
    `UPDATE ${t.channels} SET name = COALESCE($2, name), topic = CASE WHEN $3::boolean THEN $4 ELSE topic END,
            archived_at = CASE WHEN $5::boolean IS NULL THEN archived_at WHEN $5 THEN now() ELSE NULL END WHERE id = $1`,
    [channelId, patch.name?.trim().slice(0, 120) ?? null, patch.topic !== undefined, patch.topic?.trim() || null, patch.archived ?? null]
  )
  await publishScoped(s, await channelMemberIds(channelId, s), { type: 'channel', channelId })
}
