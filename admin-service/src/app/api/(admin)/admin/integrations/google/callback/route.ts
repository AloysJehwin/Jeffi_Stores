import { NextRequest } from 'next/server'
import { saveIntegrationCredential } from '@/lib/tenant-registry'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { verifyAdminState, returnToAdmin } from '@/lib/shared/oauth-state'
import { oauthRedirectUri, tenantAdminBase, errorParam } from '@/lib/integrations/oauth'
import { appForSource, appFieldsForTokens } from '@/lib/integrations/own-apps'
import { completeGoogleAdsOAuth } from '@/lib/google-ads/oauth-callback'
import { reviewProvider } from '@/lib/auth/review-request'
import { emailFromIdToken, registerMerchantApi } from '@/lib/merchant/registration'

export const dynamic = 'force-dynamic'

// Google OAuth callback (Merchant Center; Google Ads is dispatched on the state's provider).
// Cross-site return to the platform OAuth host (no admin cookie): trust comes from the signed
// state. Stores the refresh token + merchant id on the state's tenant.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const rawState = params.get('state')
  const state = rawState ? verifyAdminState(rawState) : null
  // One Google redirect URI serves Merchant Center and Google Ads; the signed state says which.
  if (state?.provider === 'google_ads') return completeGoogleAdsOAuth(params, state)
  const backTo = `${await tenantAdminBase(state)}/merchant`
  const fail = (reason: string) => returnToAdmin(`${backTo}?connected=0&provider=google&error=${reason}`)

  const err = params.get('error')
  if (err) return fail(errorParam(err))
  if (!state || state.provider !== 'google_merchant' || !state.merchantId) return fail('bad_state')
  const code = params.get('code')
  if (!code) return fail('missing_params')

  // The app that opened the consent screen (the store's own or the platform's).
  const app = await appForSource(state.tenantId, 'google', state.app)
  if (!app) return fail('not_configured')

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: app.clientId,
        client_secret: app.clientSecret,
        redirect_uri: oauthRedirectUri('google_merchant'),
        grant_type: 'authorization_code',
      }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.refresh_token) {
      return fail(errorParam(data?.error_description || data?.error || 'no_refresh_token'))
    }
    if (typeof data.scope === 'string' && !data.scope.includes('auth/content')) return fail('scope_not_granted')

    await saveIntegrationCredential({
      tenantId: state.tenantId,
      // Review-ness comes only from the verified state (no admin cookie on this return).
      provider: reviewProvider('google_merchant', state.review === true),
      label: state.review ? 'Google Merchant Center (app review)' : 'Google Merchant Center',
      configEnc: encryptToken(
        JSON.stringify({ oauth_refresh_token: data.refresh_token, merchant_id: state.merchantId, ...appFieldsForTokens(app, state.app) })
      ),
      meta: { merchant_id: state.merchantId, connected_via: 'oauth' },
    })
    // The Merchant API needs our Cloud project registered with the account once; the admin who just
    // signed in can do it, so do it now. A failure does not undo the connection.
    const reg = data.access_token
      ? await registerMerchantApi(data.access_token, state.merchantId, emailFromIdToken(data.id_token)).catch(() => null)
      : null
    const regParam = reg && !reg.ok ? `&register_error=${encodeURIComponent(reg.message.slice(0, 200))}` : ''
    return returnToAdmin(`${backTo}?connected=google${regParam}`)
  } catch (e) {
    return fail(errorParam(e))
  }
}
