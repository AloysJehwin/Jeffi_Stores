import { isOnline, lastSeen } from './presence'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import type { TeamMember } from './types'

/** Active staff with who is online now. Platform owners and service accounts are not team members. */
export async function listMembers(s: TeamScope = ADMIN_TEAM_SCOPE): Promise<TeamMember[]> {
  const u = s.users
  const rows = await s.db.queryMany<{ id: string; name: string; email: string; role: string }>(
    `SELECT a.id, ${u.nameSql} AS name, COALESCE(${u.emailSql}, '') AS email, ${u.roleSql} AS role
       FROM ${u.from}
      WHERE ${u.activeSql}
      ORDER BY name`
  )
  const seen = await lastSeen(rows.map(r => r.id), s)
  return rows.map(r => ({ adminId: r.id, name: r.name, email: r.email, role: r.role, online: isOnline(seen.get(r.id)), lastSeenAt: seen.get(r.id) ?? null }))
}
