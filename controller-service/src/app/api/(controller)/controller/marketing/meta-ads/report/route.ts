import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { parseRange } from '@/lib/google-ads/report'
import { ECOM_META_REPORT_TABS, loadEcomMetaReport, type EcomMetaReportTab } from '@controller/lib/marketing/meta-ads/report'
import { metaAdsError } from '@controller/lib/marketing/meta-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// One tab of ecom's report, read live from Meta: overview, campaigns, ads, or the change log.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const sp = request.nextUrl.searchParams
  const tab = (sp.get('tab') || 'overview') as EcomMetaReportTab
  if (!ECOM_META_REPORT_TABS.includes(tab)) return NextResponse.json({ error: 'Unknown tab' }, { status: 400 })
  try {
    const range = parseRange(sp.get('from'), sp.get('to'))
    return NextResponse.json({ tab, range, data: await loadEcomMetaReport(tab, range, { fresh: sp.get('fresh') === '1' }) })
  } catch (e) {
    return metaAdsError(e)
  }
}
