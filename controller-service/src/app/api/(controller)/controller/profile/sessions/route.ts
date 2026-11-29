import { NextResponse, type NextRequest } from 'next/server'
import { CONTROLLER_SID } from '@/lib/controller-auth/gate'
import { listControllerSessions, revokeAllControllerSessions } from '@/lib/controller-auth/sessions'
import { audit } from '@controller/lib/team-access/profile'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  return controllerRoute(req, null, async s => ({ sessions: (await listControllerSessions(s.userId)).map(x => ({ ...x, current: x.id === s.sessionId })) }))
}

// Sign out everywhere else; { includeThis: true } signs this browser out too.
export async function DELETE(req: NextRequest) {
  return controllerRoute(req, null, async s => {
    const all = (await body(req)).includeThis === true
    const n = await revokeAllControllerSessions(s.userId, 'signed_out_everywhere', all ? null : s.sessionId)
    void audit(s, 'sessions_revoked', all ? 'Signed out everywhere' : 'Signed out of every other session', req, { revoked: n })
    const res = NextResponse.json({ ok: true, revoked: n, signedOut: all })
    if (all) res.cookies.delete(CONTROLLER_SID)
    return res
  })
}
