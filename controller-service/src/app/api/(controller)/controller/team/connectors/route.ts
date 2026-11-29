import type { NextRequest } from 'next/server'
import { connectorStatuses } from '@controller/lib/team-access/connectors'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// Each connector's configuration state (setting names only, never values) and the founder's setup steps.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', async () => ({ connectors: connectorStatuses() }))
}
