import type { NextRequest } from 'next/server'
import { newRecoveryCodes } from '@controller/lib/team-access/profile'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// Ten new recovery codes, shown once; the old ones stop working.
export async function POST(req: NextRequest) {
  return controllerRoute(req, null, s => newRecoveryCodes(req, s))
}
