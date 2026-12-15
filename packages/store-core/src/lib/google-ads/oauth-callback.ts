import type { NextResponse } from 'next/server'
import { returnToAdmin, type AdminOAuthState } from '@/lib/shared/oauth-state'
import { oauthRedirectUri, tenantAdminBase, errorParam } from '@/lib/integrations/oauth'
import { appForSource, appFieldsForTokens } from '@/lib/integrations/own-apps'
import { readAdsConfig, saveAdsConfig, ownAdsAuth, type GoogleAdsConfig } from './credentials'
import { GoogleAdsClient } from './client'
import { verifyAccount } from './accounts'
import { resilientFetch } from '@jeffi/resilience'

// Google Ads leg of the shared Google OAuth callback (/api/admin/integrations/google/callback,
// dispatched on state.provider), so Ads needs no redirect URI of its own. Trust comes from the
// signed state; the refresh token is stored as a pending connection and the owner then picks the
// account on the Google Ads page. A reconnect (state.keepAccount) keeps the account it had when
// the new sign-in can still read it, so adding the Data Manager scope needs no re-pick.
export async function completeGoogleAdsOAuth(params: URLSearchParams, state: AdminOAuthState): Promise<NextResponse> {
  // Review-ness comes only from the verified state (no admin cookie on this return).
  const review = state.review === true
  const backTo = `${await tenantAdminBase(state)}/google-ads`
  const fail = (reason: string) => returnToAdmin(`${backTo}?connected=0&provider=google_ads&error=${reason}`)

  const err = params.get('error')
  if (err) return fail(errorParam(err))
  const code = params.get('code')
  if (!code) return fail('missing_params')

  // The app that opened the consent screen (the store's own or the platform's).
  const app = await appForSource(state.tenantId, 'google', state.app)
  if (!app) return fail('not_configured')

  try {
    const got = await exchangeAdsCode(code, app, oauthRedirectUri('google_ads'))
    if ('error' in got) return fail(got.error)
    const { refreshToken, scopes } = got
    // The token belongs to the client that signed in: the store's own app is stored with it, any other
    // client is dropped. The store's own developer token is kept only where the platform has none
    // (that is what enabled sign-in).
    const ownToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN
      ? undefined
      : (await readAdsConfig(state.tenantId, review).catch(() => null))?.developer_token
    const base: GoogleAdsConfig = {
      oauth_refresh_token: refreshToken,
      connected_via: 'oauth',
      ...(scopes ? { scopes } : {}),
      ...(ownToken ? { developer_token: ownToken } : {}),
      ...appFieldsForTokens(app, state.app),
    }

    if (state.keepAccount && (await keepAccount(state.tenantId, base, review))) {
      return returnToAdmin(`${backTo}?connected=google_ads&tab=conversions`)
    }
    await saveAdsConfig(state.tenantId, base, {}, review)
    return returnToAdmin(`${backTo}?connected=google_ads&pick=1`)
  } catch (e) {
    return fail(errorParam(e))
  }
}

async function keepAccount(tenantKey: string, base: GoogleAdsConfig, review: boolean): Promise<boolean> {
  const prev = await readAdsConfig(tenantKey, review).catch(() => null)
  if (!prev?.customer_id || (prev.connected_via !== 'oauth' && prev.connected_via !== 'manual')) return false
  try {
    const info = await verifyAccount(
      new GoogleAdsClient({
        refreshToken: base.oauth_refresh_token,
        customerId: prev.customer_id,
        loginCustomerId: prev.login_customer_id,
        retryDelays: [],
        ...ownAdsAuth(base),
      })
    )
    await saveAdsConfig(
      tenantKey,
      { ...base, customer_id: prev.customer_id, login_customer_id: prev.login_customer_id },
      { account_name: info.descriptive_name },
      review
    )
    return true
  } catch {
    return false
  }
}

/** Trade a Google sign-in code for an Ads refresh token. The error is already an error param. */
export async function exchangeAdsCode(
  code: string,
  app: { clientId: string; clientSecret: string },
  redirectUri: string
): Promise<{ refreshToken: string; scopes: string[] | undefined } | { error: string }> {
  const res = await resilientFetch('google:oauth', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.refresh_token) return { error: errorParam(data?.error_description || data?.error || 'no_refresh_token') }
  if (typeof data.scope === 'string' && !data.scope.includes('auth/adwords')) return { error: 'scope_not_granted' }
  // Granular consent can drop the Data Manager scope; Google Ads still works, uploads ask again.
  const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/).filter(Boolean) : undefined
  return { refreshToken: data.refresh_token, scopes }
}
