import type { NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { getProvider, recordHealth } from '@controller/lib/provider-registry/repo'
import { testProvider } from '@controller/lib/provider-registry/service'
import { afterWrite } from '@controller/lib/provider-registry/audit'

export const dynamic = 'force-dynamic'

// Test a saved provider and keep the result as its health.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return controllerRoute(req, 'providers:write', async s => {
    const p = await getProvider((await params).id)
    const out = await testProvider(p)
    await recordHealth(p.id, out.ok, out.message)
    await afterWrite(s, req, { action: 'test', kind: p.kind, id: p.id, slug: p.slug, summary: `Tested ${p.kind} provider ${p.label}: ${out.ok ? 'ok' : 'failed'}` })
    return out
  })
}
