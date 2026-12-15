import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { parseRange } from '@/lib/google-ads/report'
import { ECOM_REPORT_TABS, loadEcomReport, type EcomReportTab } from '@controller/lib/marketing/google-ads/report'
import { ecomAdsError } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// One tab of ecom's report, read live from Google: overview (spend, clicks, sign-ups, cost per sign-up), campaigns,
// keywords and search terms, or the change log.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const sp = request.nextUrl.searchParams
  const tab = (sp.get('tab') || 'overview') as EcomReportTab
  if (!ECOM_REPORT_TABS.includes(tab)) return NextResponse.json({ error: 'Unknown tab' }, { status: 400 })
  try {
    const range = parseRange(sp.get('from'), sp.get('to'))
    return NextResponse.json({ tab, range, data: await loadEcomReport(tab, range, { fresh: sp.get('fresh') === '1' }) })
  } catch (e) {
    return ecomAdsError(e)
  }
}
