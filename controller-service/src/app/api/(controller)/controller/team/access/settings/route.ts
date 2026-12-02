import type { NextRequest } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { setMode } from '@controller/lib/team-access/provisioning/settings'

export const dynamic = 'force-dynamic'

// { system, mode: 'off' | 'dry_run' | 'live' }: administrators only (access:approve), behind the step-up.
export async function PATCH(req: NextRequest) {
  return controllerRoute(req, 'team:write', async s => {
    const { system, mode } = await body(req)
    return { modes: await setMode(s, system, mode, req) }
  })
}
