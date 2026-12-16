import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { trafficPeriod } from '@/lib/traffic/period'
import { controllerApi } from '@/lib/i18n/api-text'
import { ecomTrafficReport } from '@controller/lib/marketing/ecom-traffic/report'
import { ECOM_TRAFFIC_TABS, type EcomTrafficTab } from '@controller/lib/marketing/ecom-traffic/types'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Ecom's own traffic (ecom.jeffistores.in): GET ?tab=overview|acquisition|behaviour|funnel|audience|realtime&from&to (IST days).
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const sp = request.nextUrl.searchParams
  const tab = (sp.get('tab') || 'overview') as EcomTrafficTab
  if (!ECOM_TRAFFIC_TABS.includes(tab)) return NextResponse.json({ error: 'Unknown tab' }, { status: 400 })
  try {
    const data = await ecomTrafficReport(tab, trafficPeriod(sp.get('from'), sp.get('to')), {
      selfHosts: [new URL(ecomOrigin()).hostname],
      tabHref: t => `/marketing/traffic?tab=${t}`,
    })
    return NextResponse.json({ tab, ...data })
  } catch (err) {
    console.error('[controller/marketing/traffic]', err)
    return NextResponse.json({ error: await controllerApi('failedToLoadAnalytics') }, { status: 500 })
  }
}
