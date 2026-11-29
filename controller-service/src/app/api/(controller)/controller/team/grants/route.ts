import type { NextRequest } from 'next/server'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { listGrants, requestGrant } from '@controller/lib/team-access/grants'
import { connectorStatuses } from '@controller/lib/team-access/connectors'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// Cloud access grants and requesting one. Requests start as 'requested'; an administrator approves them.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', async s => ({
    grants: await listGrants(),
    connectors: connectorStatuses(),
    canApprove: hasControllerScope(s, 'access:approve'),
  }))
}

export async function POST(req: NextRequest) {
  return controllerRoute(req, 'team:write', async s => ({ grant: await requestGrant(s, await body(req), req) }))
}
