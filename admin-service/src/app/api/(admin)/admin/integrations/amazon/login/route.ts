import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { verifyAdminState, returnToAdmin } from '@/lib/shared/oauth-state'
import { oauthRedirectUri, tenantAdminBase } from '@/lib/integrations/oauth'
import { appForSource } from '@/lib/integrations/own-apps'
import { AMAZON_STATE_COOKIE, AMAZON_STATE_COOKIE_PATH, amazonConsentUrl, isSellerCentralUrl } from '@/lib/amazon/authorize'

export const dynamic = 'force-dynamic'

// The Log-in URI of the SP-API app, on the platform OAuth host (no admin cookie there for a store):
// trust comes from the HMAC-signed state the admin-gated connect route issued.
// With ?state it starts the authorization: remembers the state in a cookie and opens consent.
// With ?amazon_callback_uri (Amazon calling back after consent) it returns the seller to Amazon with that state.

function sendTo(url: string): NextResponse {
  const res = NextResponse.redirect(url)
  res.headers.set('Referrer-Policy', 'no-referrer')
  return res
}

const startAgain = async () => {
  const t = await getTranslations('admin.core')
  return new NextResponse(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${t('api.integrations.amazonLogin.title')}</title></head>` +
      `<body><p>${t('api.integrations.amazonLogin.expired')}</p></body></html>`,
    { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } }
  )
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const callback = params.get('amazon_callback_uri')
  const raw = callback ? request.cookies.get(AMAZON_STATE_COOKIE)?.value : params.get('state')
  const state = raw ? verifyAdminState(raw) : null
  if (!raw || state?.provider !== 'amazon_seller') return startAgain()

  if (callback) {
    const amazonState = params.get('amazon_state')
    if (!amazonState || !isSellerCentralUrl(callback)) return startAgain()
    const url = new URL(callback)
    url.searchParams.set('amazon_state', amazonState)
    url.searchParams.set('state', raw)
    url.searchParams.set('redirect_uri', oauthRedirectUri('amazon_seller'))
    if (params.get('version') === 'beta') url.searchParams.set('version', 'beta')
    return sendTo(url.toString())
  }

  const app = await appForSource(state.tenantId, 'amazon_seller', state.app)
  if (!app?.applicationId) return returnToAdmin(`${await tenantAdminBase(state)}/amazon?connected=0&provider=amazon&error=not_configured`)

  const res = sendTo(amazonConsentUrl(app.applicationId, raw))
  res.cookies.set(AMAZON_STATE_COOKIE, raw, {
    httpOnly: true,
    secure: !oauthRedirectUri('amazon_seller').startsWith('http://'),
    // Lax: Amazon sends the seller here with a top-level navigation from another site.
    sameSite: 'lax',
    path: AMAZON_STATE_COOKIE_PATH,
    maxAge: 30 * 60,
  })
  return res
}
