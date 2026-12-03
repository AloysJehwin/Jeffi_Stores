import type { NextRequest } from 'next/server'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { listCatalog, saveCredential } from '@controller/lib/team-access/dev-credentials/catalog'
import { listDevices } from '@controller/lib/team-access/dev-credentials/devices'
import { devCredentialsEnabled } from '@controller/lib/team-access/dev-credentials/sets'
import { keyVaultConfigured } from '@controller/lib/team-access/dev-credentials/vaults'
import { TeamError } from '@controller/lib/team-access/errors'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// Credential names, who receives them and who last did. Values are never returned by this or any controller API.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'devcreds:read', async (s) => {
    const enabled = devCredentialsEnabled()
    return {
      enabled,
      keyVault: keyVaultConfigured(),
      canWrite: hasControllerScope(s, 'devcreds:write'),
      canManage: hasControllerScope(s, 'team:write'),
      role: s.role,
      sets: enabled ? await listCatalog() : [],
      devices: await listDevices(hasControllerScope(s, 'team:read') ? undefined : s.userId),
    }
  })
}

// Adds or rotates a credential: the value is written to both secret stores and not kept or echoed.
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'devcreds:write', async (s) => {
    if (!devCredentialsEnabled()) throw new TeamError(503, 'Dev credentials are not switched on for this controller.')
    return saveCredential(s, await body(req), req)
  })
}
