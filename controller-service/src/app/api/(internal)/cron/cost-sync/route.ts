import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { controlPlanePool } from '@/lib/tenant-registry'
import { syncCosts } from '@controller/lib/costs/sync'
import { fillCallPrices } from '@controller/lib/costs/call-prices'

export const dynamic = 'force-dynamic'

// Daily (CRON_JOBS cost_sync): pulls the real bills (AWS, Azure, Anthropic, Twilio, Razorpay fees) for the last 35 days
// into platform_costs. A source that isn't set up is skipped; one that fails answers 500 so the run shows as failed on
// the cron status page, and the others still sync. It then writes each ended outreach call's telephony cost.
export async function POST(req: NextRequest) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const results = await syncCosts()
  const failed = results.filter(r => r.error)
  if (failed.length) console.warn('[cost-sync] sources failed', failed.map(f => `${f.source}: ${f.error}`))
  let calls: Awaited<ReturnType<typeof fillCallPrices>> | { error: string }
  try {
    calls = await fillCallPrices(controlPlanePool())
  } catch (e) {
    calls = { error: e instanceof Error ? e.message : String(e) }
    console.warn('[cost-sync] call prices failed', calls.error)
  }
  return NextResponse.json({ results, calls }, { status: failed.length || 'error' in calls ? 500 : 200 })
}
