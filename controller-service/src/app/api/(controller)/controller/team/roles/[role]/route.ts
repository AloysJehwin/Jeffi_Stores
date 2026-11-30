import type { NextRequest } from 'next/server'
import { setRoleScopes } from '@controller/lib/team-access/roles'
import { TeamError } from '@controller/lib/team-access/errors'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ role: string }> }

// Edit a role: { scopes: [...] } (catalog scopes; the administrator role keeps Team & access) or { scopes: null } (the
// built-in preset). Administrators only. Answers with every role, as GET ../roles does.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { role } = await ctx.params
  return controllerRoute(req, 'team:write', async s => {
    const b = await body(req)
    if (b.scopes === undefined) throw new TeamError(400, 'Send the role’s scopes.')
    return setRoleScopes(s, role, b.scopes, req)
  })
}
