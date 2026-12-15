import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listPromotions } from '@/lib/meta-ads/promotions'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// GET: the owner's post promotions; live spend and results only for callers who can read Meta Ads.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  const metrics = hasScope(admin.role, admin.scopes, 'meta_ads:read')
  const promotions = await listPromotions(await socialOwner(admin), undefined, { metrics })
  return NextResponse.json({ promotions: metrics ? promotions : promotions.map(p => ({ ...p, spend: 0, impressions: 0, reach: 0, clicks: 0, results: 0, resultType: null, metricsAt: null })) })
}
