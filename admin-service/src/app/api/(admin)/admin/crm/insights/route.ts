import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getCrmInsights } from '@/lib/shared/crm-insights'
import { localizeForStaff } from '@/lib/i18n/content/staff'
import { STAFF_PRODUCT_REF_NAMED } from '@/lib/i18n/content/staff-lists'
import { isCrmRange, isCrmSegment } from '@/lib/shared/crm-insights-sql'
import type { AnalyticsRange } from '@/lib/queries'
import { regionFormatters } from '@/lib/i18n/store-formatters'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

// The lifetime value bands' edges (crm-insights-sql.ts). Their labels name rupees, so a store abroad gets them in its own currency.
const BAND_EDGES = [1000, 5000, 25000, 100000]

function bandLabel(i: number, region: Pick<StoreRegion, 'currency' | 'timeZone'>): string {
  const f = regionFormatters('en', region)
  const short = (n: number) => f.number(n, { style: 'currency', currency: region.currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })
  if (i === 0) return `Under ${short(BAND_EDGES[0])}`
  if (i >= BAND_EDGES.length) return `${short(BAND_EDGES[BAND_EDGES.length - 1])} and above`
  return `${short(BAND_EDGES[i - 1])} to ${short(BAND_EDGES[i])}`
}

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'crm:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const rangeParam = req.nextUrl.searchParams.get('range')
  const segmentParam = req.nextUrl.searchParams.get('segment')
  const range: AnalyticsRange = isCrmRange(rangeParam) ? rangeParam : '30d'
  const segment = isCrmSegment(segmentParam) ? segmentParam : 'all'

  const insights = await getCrmInsights({ range, segment })
  const body = { ...insights, lowReviews: await localizeForStaff(insights.lowReviews, STAFF_PRODUCT_REF_NAMED) }
  if (body.economics?.buckets?.length) {
    const region = await getStoreRegion().catch(() => INDIA_REGION)
    if (!region.isIndia) body.economics = { ...body.economics, buckets: body.economics.buckets.map((b, i) => ({ ...b, label: bandLabel(i, region) })) }
  }
  return NextResponse.json(body)
}
