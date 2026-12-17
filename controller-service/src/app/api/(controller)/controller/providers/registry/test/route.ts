import type { NextRequest } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { TeamError } from '@controller/lib/team-access/errors'
import { parseCreate, testProvider } from '@controller/lib/provider-registry/service'
import type { RegistryProviderView } from '@controller/lib/provider-registry/model'

export const dynamic = 'force-dynamic'

// Test an AI provider before it is saved: the gateway builds it from the draft and calls it with its own env keys.
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async () => {
    const w = parseCreate(await body(req))
    if (w.kind !== 'ai') throw new TeamError(400, 'Save the provider first, then test it')
    const draft: RegistryProviderView = {
      id: '', kind: w.kind, slug: w.slug, label: w.label, adapter: w.adapter, baseUrl: w.baseUrl, config: w.config, credentials: w.credentials,
      enabled: w.enabled, priority: w.priority, builtin: false, health: { status: null, detail: null, checkedAt: null }, models: w.models,
      secrets: [], updatedBy: null, updatedAt: '',
    }
    return testProvider(draft)
  })
}
