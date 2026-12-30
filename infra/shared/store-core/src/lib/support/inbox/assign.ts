import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import { getSessionDto, getSessionRow, updateSession } from '../sessions'
import { postMessage } from '../messages'
import type { SupportSession } from '../types'

export interface AgentOption {
  id: string
  name: string
}

/** Active team members of this store (service accounts excluded) who can work the inbox. */
export async function listAgents(): Promise<AgentOption[]> {
  const rows = await queryMany<{ id: string; role: string; scopes: unknown; first_name: string | null; last_name: string | null; email: string | null }>(
    `SELECT a.id, a.role, a.scopes, u.first_name, u.last_name, u.email
       FROM admins a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.is_active IS NOT FALSE AND a.role IS DISTINCT FROM 'service_account'
      ORDER BY COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email), a.created_at`
  )
  return rows
    .filter(r => hasScope(r.role, Array.isArray(r.scopes) ? (r.scopes as string[]) : [], 'customers:read'))
    .map(r => ({ id: r.id, name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.email || 'Team member' }))
}

/** Assign the chat to a team member, or unassign (it stays with people, never back to the assistant). */
export async function assignChat(sessionId: string, me: { adminId: string; name: string }, adminId: string | null): Promise<{ session: SupportSession | null } | { error: string }> {
  let target: AgentOption | null = null
  if (adminId) {
    target = (await listAgents()).find(a => a.id === adminId) ?? null
    if (!target) return { error: 'That team member cannot take this chat' }
  }
  const row = await updateSession(sessionId, { assigned_admin_id: adminId, admin_name: target?.name ?? null, handler: 'human' })
  const session = row ?? (await getSessionRow(sessionId))
  if (session) {
    await postMessage({
      session,
      sender: 'system',
      text: target ? `${me.name} assigned the chat to ${target.name}` : `${me.name} unassigned the chat`,
      lang: 'en',
      inbound: true,
    })
  }
  return { session: await getSessionDto(sessionId) }
}
