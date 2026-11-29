import type { NextRequest } from 'next/server'
import { profileOverview, renameSelf } from '@controller/lib/team-access/profile'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// My profile: any active member, about themselves only.
export async function GET(req: NextRequest) {
  return controllerRoute(req, null, s => profileOverview(req, s))
}

export async function PATCH(req: NextRequest) {
  return controllerRoute(req, null, async s => renameSelf(req, s, (await body(req)).name))
}
