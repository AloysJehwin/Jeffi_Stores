import type { NextRequest } from 'next/server'
import { listRoles } from '@controller/lib/team-access/roles'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// What each controller role may do, and whether this member may edit the roles (administrators only).
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', s => listRoles(s))
}
