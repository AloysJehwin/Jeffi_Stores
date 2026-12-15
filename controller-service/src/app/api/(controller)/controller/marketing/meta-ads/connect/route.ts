import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomMetaAdsAuthorizeUrl, ecomMetaAdsPageUrl } from '@controller/lib/marketing/meta-ads/account'

export const dynamic = 'force-dynamic'

// "Continue with Facebook" for ecom's Meta ad account, with the platform's Meta app. A GET that sends the member to
// Meta, so it takes the write scope. The platform callback returns to the Meta Ads page.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const r = await ecomMetaAdsAuthorizeUrl()
  if ('error' in r) return NextResponse.redirect(`${ecomMetaAdsPageUrl()}?connected=0&error=${r.error}`)
  return NextResponse.redirect(r.url)
}
