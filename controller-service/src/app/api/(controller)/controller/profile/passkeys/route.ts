import type { NextRequest } from 'next/server'
import { addPasskey } from '@controller/lib/team-access/profile'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// {} → registration options; { challengeId, response, name } → the passkey is saved.
export async function POST(req: NextRequest) {
  return controllerRoute(req, null, async s => addPasskey(req, s, await body(req)))
}
