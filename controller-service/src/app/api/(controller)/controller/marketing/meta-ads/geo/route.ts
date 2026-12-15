import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { searchGeo } from '@/lib/meta-ads/campaigns'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { metaAdsError } from '@controller/lib/marketing/meta-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Countries, regions and cities for the builder's location search, from Meta's ad location search on ecom's account.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  if (q.length < 2) return NextResponse.json({ options: [] })
  try {
    return NextResponse.json({ options: await searchGeo(q, ECOM_SOCIAL_OWNER) })
  } catch (e) {
    return metaAdsError(e)
  }
}
