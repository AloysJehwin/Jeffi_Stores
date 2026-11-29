import type { NextRequest } from 'next/server'
import { assignableRoles, effectiveScopes } from '@/lib/controller-auth/roles'
import { listControllerUsers } from '@/lib/controller-auth/users'
import { inviteMember } from '@controller/lib/team-access/members'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// Controller members, and inviting one (team:write; only roles below the inviter's own).
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', async s => ({
    members: await listControllerUsers(),
    me: { id: s.userId, role: s.role, scopes: effectiveScopes(s) },
    assignableRoles: assignableRoles(s),
  }))
}

export async function POST(req: NextRequest) {
  return controllerRoute(req, 'team:write', async s => ({ member: await inviteMember(s, await body(req), req) }))
}
