import type { NextRequest } from 'next/server'
import { TeamError } from '@controller/lib/team-access/errors'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { reconcileAll, reconcileMember } from '@controller/lib/team-access/provisioning/reconcile'

export const dynamic = 'force-dynamic'

// { userId? }: bring one member (or everyone) in line with their role now. Dry-run systems only report the plan.
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'team:write', async s => {
    const { userId } = await body(req)
    if (userId === undefined || userId === null) return { summary: await reconcileAll('manual', s, req) }
    if (typeof userId !== 'string') throw new TeamError(400, 'Pick a member.')
    const result = await reconcileMember(userId, { trigger: 'manual', actor: s, req })
    if (!result) throw new TeamError(404, 'Member not found.')
    return { result }
  })
}
