import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { controlPlanePool } from '@/lib/tenant-registry'
import { syncCosts } from '@controller/lib/costs/sync'
import { fillCallPrices } from '@controller/lib/costs/call-prices'
import { COST_SOURCES, type CostSource } from '@controller/lib/costs/types'

export const dynamic = 'force-dynamic'

// Billing → Profitability → Bills → Sync now: pulls one source, or every configured one, for the last 35 days, as the
// daily cost_sync cron does. Platform admin with ecom_billing:write.
export async function POST(req: NextRequest) {
  const admin = await requireAdminScope(req, 'ecom_billing:write')
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const source = body?.source as string | undefined
  if (source !== undefined && !COST_SOURCES.includes(source as CostSource)) return NextResponse.json({ error: 'Unknown bill source' }, { status: 400 })
  const results = await syncCosts(source ? { sources: [source as CostSource] } : {})
  if (source) return NextResponse.json({ results })
  let calls: Awaited<ReturnType<typeof fillCallPrices>> | { error: string }
  try {
    calls = await fillCallPrices(controlPlanePool())
  } catch (e) {
    calls = { error: e instanceof Error ? e.message : String(e) }
  }
  return NextResponse.json({ results, calls })
}
