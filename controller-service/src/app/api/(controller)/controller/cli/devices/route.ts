import type { NextRequest } from 'next/server'
import { listDevices } from '@controller/lib/team-access/dev-credentials/devices'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// The member's own signed-in terminals.
export async function GET(req: NextRequest) {
  return controllerRoute(req, null, async (s) => ({ devices: await listDevices(s.userId) }))
}
