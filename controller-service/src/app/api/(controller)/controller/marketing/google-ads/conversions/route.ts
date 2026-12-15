import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomAdsClient, ecomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import { conversionActionStatus, conversionQueueStats, setUpConversionActions } from '@controller/lib/marketing/google-ads/conversions'
import { actorOf, ecomAdsError } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Conversion tracking for ecom: the sign-up / Showcase / paid-plan upload queue, and whether the import actions exist
// in ecom's account.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const status = await ecomAdsStatus()
  const queue = await conversionQueueStats()
  if (!status.connected) return NextResponse.json({ queue, actions: null, writeMode: status.writeMode, dataManager: status.dataManager })
  try {
    const { ads } = await ecomAdsClient()
    return NextResponse.json({ queue, actions: await conversionActionStatus(ads), writeMode: status.writeMode, dataManager: status.dataManager })
  } catch (e) {
    return NextResponse.json({ queue, actions: null, writeMode: status.writeMode, dataManager: status.dataManager, error: String((e as any)?.message ?? e).slice(0, 300) })
  }
}

// Create the missing import actions (validated only in validate mode).
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ ok: true, ...(await setUpConversionActions(actorOf(me))) })
  } catch (e) {
    return ecomAdsError(e)
  }
}
