export const maxDuration = 120

import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { hasService, listServiceApprovals, blockedServices } from '@/lib/tenant-registry'
import { enrichField, parseEnrichBody } from '@/lib/ai/enrich-field'
import { runBilledTo } from '@/lib/ai/billing'
import { enrichmentStatus, refuseWhenEnrichmentOff } from '@/lib/ai/enrichment-gate'
import { controllerApi } from '@/lib/i18n/api-text'

// "Enrich with AI" in the ecom console: any workspace with an approved Messaging or Documents service. Charged to that
// workspace's wallet (runBilledTo), since the console runs on the controller, outside the store's own scope.
async function writingOpen(tenant: Parameters<typeof hasService>[0] & { id: string }) {
  const blocked = blockedServices(await listServiceApprovals(tenant.id))
  return (['messaging', 'documents'] as const).some(s => hasService(tenant, s) && !blocked.has(s))
}

// GET: whether the buttons show; hidden where the POST would refuse.
export async function GET(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  if (!(await writingOpen(ctx.tenant))) return NextResponse.json({ enabled: false })
  return enrichmentStatus(ctx.tenant.id)
}

export async function POST(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  if (!(await writingOpen(ctx.tenant))) return NextResponse.json({ error: 'AI writing is available once your Messaging or Documents access is approved' }, { status: 403 })
  const off = await refuseWhenEnrichmentOff(ctx.tenant.id)
  if (off) return off
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: await controllerApi('invalidJson') }, { status: 400 })
  try {
    const result = await runBilledTo(ctx.tenant.id, () => enrichField({ store: `${ctx.tenant.display_name} (a business using Jeffi's Messaging API)`, ...parseEnrichBody(body) }))
    return NextResponse.json({ result })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'AI service error' }, { status: err?.status ?? 503 })
  }
}
