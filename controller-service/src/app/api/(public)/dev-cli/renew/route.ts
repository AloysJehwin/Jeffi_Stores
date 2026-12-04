import type { NextRequest } from 'next/server'
import { authenticateDevice, renewDevice } from '@controller/lib/team-access/dev-credentials/devices'
import { terminalRoute } from '@controller/lib/team-access/dev-credentials/http'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  return terminalRoute(req, async ({ signed, authorization }) => renewDevice(await authenticateDevice(authorization, signed)))
}
