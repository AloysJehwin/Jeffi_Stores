import type { NextRequest } from 'next/server'
import { approvalView, decideLogin } from '@controller/lib/team-access/dev-credentials/devices'
import { requestIp } from '@controller/lib/team-access/dev-credentials/http'
import { devCredentialsEnabled } from '@controller/lib/team-access/dev-credentials/sets'
import { TeamError } from '@controller/lib/team-access/errors'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

const on = () => {
  if (!devCredentialsEnabled()) throw new TeamError(503, 'Dev credentials are not switched on for this controller.')
}

// A member answering their own terminal's sign-in: look the code up, then approve or refuse (needs a fresh step-up).
export async function GET(req: NextRequest) {
  return controllerRoute(req, null, async (s) => {
    on()
    return approvalView(s, req.nextUrl.searchParams.get('code'), requestIp(req))
  })
}

export async function POST(req: NextRequest) {
  return controllerRoute(req, null, async (s) => {
    on()
    return decideLogin(s, await body(req), requestIp(req), req)
  })
}
