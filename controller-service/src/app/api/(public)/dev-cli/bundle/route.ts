import type { NextRequest } from 'next/server'
import { bundle } from '@controller/lib/team-access/dev-credentials/catalog'
import { authenticateDevice, countBundle } from '@controller/lib/team-access/dev-credentials/devices'
import { terminalRoute } from '@controller/lib/team-access/dev-credentials/http'
import { DEV_SET_NAMES, isDevSet } from '@controller/lib/team-access/dev-credentials/sets'
import { TeamError } from '@controller/lib/team-access/errors'

export const dynamic = 'force-dynamic'

// The development credentials a signed-in terminal may have, for the sets it asks. The only place values leave.
export async function POST(req: NextRequest) {
  return terminalRoute(req, async ({ body, signed, authorization, ip, userAgent }) => {
    const auth = await authenticateDevice(authorization, signed)
    const sets = Array.isArray(body.sets) && body.sets.length ? [...new Set(body.sets)] : ['app']
    if (sets.length > DEV_SET_NAMES.length || !sets.every(isDevSet)) throw new TeamError(400, `Sets are: ${DEV_SET_NAMES.join(', ')}.`)
    await countBundle(auth.tokenId)
    const out = await bundle(auth, sets.filter(isDevSet), { tokenId: auth.tokenId, machine: auth.machine, ip, userAgent })
    return { ...out, expires_at: auth.expiresAt, max_expires_at: auth.maxExpiresAt }
  })
}
