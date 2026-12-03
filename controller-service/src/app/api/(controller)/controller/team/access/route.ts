import type { NextRequest } from 'next/server'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { controllerRoute } from '@controller/lib/team-access/http'
import { accessOverview } from '@controller/lib/team-access/provisioning/reconcile'

export const dynamic = 'force-dynamic'

// Role-driven access: each system's mode, the role → access matrix, and every member's state and plan per system.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', async s => ({
    ...(await accessOverview()),
    me: s.userId,
    canWrite: hasControllerScope(s, 'team:write'),
    canSetMode: hasControllerScope(s, 'access:approve'),
  }))
}
