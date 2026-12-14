import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { channelError, withPlan } from '@/lib/channels/route'
import { searchGeo } from '@/lib/meta-ads/campaigns'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET ?q=Kochi: countries, states and cities to target.
export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'meta_ads_campaigns:write'), 'meta_ads_campaigns:write', 'Managing Meta Ads')
  if (admin instanceof NextResponse) return admin
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  if (q.length < 2) return NextResponse.json({ options: [] })
  try {
    return NextResponse.json({ options: await searchGeo(q) })
  } catch (e) {
    return channelError(e, 'Connect Meta Ads first.')
  }
}
