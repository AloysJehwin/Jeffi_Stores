import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { createProvider, getProvider } from '@controller/lib/provider-registry/repo'
import { parseCreate, registryPayload } from '@controller/lib/provider-registry/service'
import { kindOf } from '@controller/lib/provider-registry/validate'
import { afterWrite } from '@controller/lib/provider-registry/audit'

export const dynamic = 'force-dynamic'

// The provider registry (infra/docs/PROVIDER_REGISTRY.md): every provider per kind, coded or added here. Rows name the env
// var each key is read from; no key is accepted, stored or returned.

export async function GET(req: NextRequest) {
  return controllerRoute(req, 'providers:read', async () => {
    const k = req.nextUrl.searchParams.get('kind')
    return registryPayload(k ? kindOf(k) : undefined)
  })
}

export async function POST(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async s => {
    const w = parseCreate(await body(req))
    const id = await createProvider(w, s.email)
    await afterWrite(s, req, { action: 'create', kind: w.kind, id, slug: w.slug, summary: `Added ${w.kind} provider ${w.label} (${w.slug})`, metadata: { adapter: w.adapter, baseUrl: w.baseUrl } })
    return NextResponse.json({ provider: await getProvider(id) }, { status: 201 })
  })
}
