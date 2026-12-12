import { queryMany } from '@/lib/shared/db'
import { NAME_SQL } from './channels'
import { isOnline, lastSeen } from './presence'
import type { TeamMember } from './types'

/** Active staff with who is online now. Platform owners and service accounts are not team members. */
export async function listMembers(): Promise<TeamMember[]> {
  const rows = await queryMany<{ id: string; name: string; email: string; role: string }>(
    `SELECT a.id, ${NAME_SQL} AS name, COALESCE(u.email, '') AS email, a.role
       FROM admins a JOIN users u ON u.id = a.user_id
      WHERE a.is_active IS NOT FALSE AND a.role IS DISTINCT FROM 'service_account'
      ORDER BY name`
  )
  const seen = await lastSeen(rows.map(r => r.id))
  return rows.map(r => ({ adminId: r.id, name: r.name, email: r.email, role: r.role, online: isOnline(seen.get(r.id)), lastSeenAt: seen.get(r.id) ?? null }))
}
