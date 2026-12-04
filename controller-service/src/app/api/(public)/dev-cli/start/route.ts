import type { NextRequest } from 'next/server'
import { startLogin } from '@controller/lib/team-access/dev-credentials/devices'
import { terminalRoute } from '@controller/lib/team-access/dev-credentials/http'

export const dynamic = 'force-dynamic'

// A terminal asking to be signed in: it gets a code to type on controller.<root>/cli/approve.
export async function POST(req: NextRequest) {
  return terminalRoute(req, ({ body, ip }) => startLogin({ publicKey: body.publicKey, machine: body.machine, os: body.os, ip }))
}
