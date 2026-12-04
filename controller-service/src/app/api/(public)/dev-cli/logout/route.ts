import type { NextRequest } from 'next/server'
import { authenticateDevice, revokeDevice } from '@controller/lib/team-access/dev-credentials/devices'
import { terminalRoute } from '@controller/lib/team-access/dev-credentials/http'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  return terminalRoute(req, async ({ signed, authorization }) => {
    const auth = await authenticateDevice(authorization, signed)
    return revokeDevice(auth, auth.tokenId, auth.userId, req)
  })
}
