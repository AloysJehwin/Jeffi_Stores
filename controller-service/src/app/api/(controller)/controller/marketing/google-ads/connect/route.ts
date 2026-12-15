import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomAdsAuthorizeUrl, ecomAdsPageUrl } from '@controller/lib/marketing/google-ads/account'

export const dynamic = 'force-dynamic'

// "Sign in with Google" for ecom's Google Ads account, with the platform's Google client. A GET that sends the member to
// Google, so it takes the write scope.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const url = ecomAdsAuthorizeUrl(me.userId, me.email)
  if (!url) return NextResponse.redirect(`${ecomAdsPageUrl()}#ads_error=not_configured`)
  return NextResponse.redirect(url)
}
