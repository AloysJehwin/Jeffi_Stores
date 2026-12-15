import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { EcomActionSchema, ecomCampaignAction } from '@controller/lib/marketing/google-ads/campaigns'
import { clearEcomReportCache } from '@controller/lib/marketing/google-ads/report'
import { actorOf, ecomAdsError, invalid } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Pause a campaign, change its daily budget, or enable it. Enabling names the daily budget the member confirmed; the
// server checks it against the campaign's budget in Google before sending.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const parsed = EcomActionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const result = await ecomCampaignAction(id, parsed.data, actorOf(me))
    clearEcomReportCache()
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    return ecomAdsError(e)
  }
}
