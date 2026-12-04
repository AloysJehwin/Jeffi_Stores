import type { NextRequest } from 'next/server'
import { pollLogin } from '@controller/lib/team-access/dev-credentials/devices'
import { terminalRoute } from '@controller/lib/team-access/dev-credentials/http'

export const dynamic = 'force-dynamic'

// The waiting terminal: pending, denied, expired, or (once) its token.
export async function POST(req: NextRequest) {
  return terminalRoute(req, ({ body, signed }) => pollLogin(body.device_code, signed))
}
