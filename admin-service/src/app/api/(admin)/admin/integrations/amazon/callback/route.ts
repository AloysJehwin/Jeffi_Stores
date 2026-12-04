import { NextRequest } from 'next/server'
import { saveIntegrationCredential, getIntegrationCredential } from '@/lib/tenant-registry'
import { encryptToken, decryptToken } from '@/lib/crypto/token-cipher'
import { verifyAdminState, returnToAdmin } from '@/lib/shared/oauth-state'
import { oauthRedirectUri, tenantAdminBase, errorParam } from '@/lib/integrations/oauth'
import { appForSource } from '@/lib/integrations/own-apps'
import { isPlatformClient } from '@/lib/integrations/platform-clients'
import { AMAZON_STATE_COOKIE, AMAZON_STATE_COOKIE_PATH } from '@/lib/amazon/authorize'

export const dynamic = 'force-dynamic'

// Amazon SP-API OAuth callback. Lands on the platform OAuth host, cross-site, so the SameSite=Strict
// admin cookie is absent: trust comes from the HMAC-signed state (issued only by the admin-gated
// connect route). Exchanges spapi_oauth_code for a refresh token and stores it on the state's tenant.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const rawState = params.get('state')
  const state = rawState ? verifyAdminState(rawState) : null
  const backTo = `${await tenantAdminBase(state)}/amazon`
  // The code is in this URL: send no referrer on, and drop the sign-in cookie.
  const done = (url: string) => {
    const res = returnToAdmin(url)
    res.headers.set('Referrer-Policy', 'no-referrer')
    res.cookies.set(AMAZON_STATE_COOKIE, '', { path: AMAZON_STATE_COOKIE_PATH, maxAge: 0 })
    return res
  }
  const fail = (reason: string) => done(`${backTo}?connected=0&provider=amazon&error=${reason}`)

  const err = params.get('error_description') || params.get('error')
  if (err) return fail(errorParam(err))
  if (!state || state.provider !== 'amazon_seller') return fail('bad_state')
  const code = params.get('spapi_oauth_code')
  if (!code) return fail('missing_params')

  // The app that opened the consent screen; its client id is stored with the token, the secret only for a store's own app.
  const app = await appForSource(state.tenantId, 'amazon_seller', state.app)
  if (!app) return fail('not_configured')
  const { clientId, clientSecret } = app

  try {
    const res = await fetch('https://api.amazon.com/auth/o2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: oauthRedirectUri('amazon_seller'),
        client_id: clientId,
        client_secret: clientSecret,
      }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.refresh_token) {
      return fail(errorParam(data?.error_description || data?.error || 'exchange_failed'))
    }

    // Amazon returns no marketplace; keep one the tenant set earlier, else India.
    let marketplaceId = 'A21TJRUUN4KGV'
    const existing = await getIntegrationCredential(state.tenantId, 'amazon_seller')
    if (existing) {
      try {
        marketplaceId = JSON.parse(decryptToken(existing.config_enc))?.marketplace_id || marketplaceId
      } catch {}
    }
    const sellerId = params.get('selling_partner_id') || ''
    await saveIntegrationCredential({
      tenantId: state.tenantId,
      provider: 'amazon_seller',
      label: 'Amazon Seller',
      configEnc: encryptToken(
        JSON.stringify({
          client_id: clientId,
          ...(isPlatformClient(clientId) ? {} : { client_secret: clientSecret }),
          refresh_token: data.refresh_token,
          seller_id: sellerId,
          marketplace_id: marketplaceId,
        })
      ),
      meta: { seller_id: sellerId, marketplace_id: marketplaceId, connected_via: 'oauth' },
    })
    return done(`${backTo}?connected=amazon`)
  } catch (e) {
    return fail(errorParam(e))
  }
}
