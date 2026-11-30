import { NextResponse, type NextRequest } from 'next/server'
import { CONTROLLER_SID } from '@/lib/controller-auth/gate'
import { revokeControllerSessionById } from '@/lib/controller-auth/sessions'
import { TeamError } from '@controller/lib/team-access/errors'
import { audit } from '@controller/lib/team-access/profile'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// Signs one of the member's own sessions out.
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, null, async s => {
    if (!(await revokeControllerSessionById(s.userId, id))) throw new TeamError(404, 'Session not found.')
    void audit(s, 'session_revoked', 'Signed a session out', req, { session_id: id })
    const res = NextResponse.json({ ok: true, signedOut: id === s.sessionId })
    if (id === s.sessionId) res.cookies.delete(CONTROLLER_SID)
    return res
  })
}
