import type { NextRequest } from 'next/server'
import { TeamError } from '@controller/lib/team-access/errors'
import { approveGrant, rejectGrant, revokeGrant } from '@controller/lib/team-access/grants'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// { action: 'approve' | 'reject' } (administrators) or 'revoke'. Every write is behind the controller step-up.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, 'team:write', async s => {
    const { action } = await body(req)
    if (action === 'approve') return { grant: await approveGrant(s, id, req) }
    if (action === 'reject') return { grant: await rejectGrant(s, id, req) }
    if (action === 'revoke') return { grant: await revokeGrant(s, id, req) }
    throw new TeamError(400, 'Unknown action.')
  })
}
