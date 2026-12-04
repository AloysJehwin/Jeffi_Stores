import type { NextRequest } from 'next/server'
import { TeamError } from '@controller/lib/team-access/errors'
import { reactivateMember, removeMember, resendInvite, setMemberGithubLogin, setMemberScopes, suspendMember, updateMember } from '@controller/lib/team-access/members'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// Change a member: { action: 'resend' | 'suspend' | 'reactivate' }, { scopes: [...] | null } (custom scopes; null = the role's),
// { githubLogin } (empty removes it), or { role?, name?, accessExpiresAt? }.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, 'team:write', async s => {
    const b = await body(req)
    if (b.action === 'resend') return { member: await resendInvite(s, id, req) }
    if (b.action === 'suspend') return { member: await suspendMember(s, id, req) }
    if (b.action === 'reactivate') return { member: await reactivateMember(s, id, req) }
    if (b.action !== undefined) throw new TeamError(400, 'Unknown action.')
    if (b.githubLogin !== undefined) return { member: await setMemberGithubLogin(s, id, b.githubLogin, req) }
    if (b.scopes !== undefined) return { member: await setMemberScopes(s, id, b.scopes, req) }
    return { member: await updateMember(s, id, { role: b.role, name: b.name, accessExpiresAt: b.accessExpiresAt }, req) }
  })
}

// Offboarding: removes the member, ends their controller sessions and revokes every cloud grant.
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, 'team:write', async s => removeMember(s, id, req))
}
