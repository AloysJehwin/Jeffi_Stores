import { NextRequest } from 'next/server'
import { verifyAdminState, returnToAdmin } from '@/lib/shared/oauth-state'
import { oauthRedirectUri, tenantAdminBase, errorParam } from '@/lib/integrations/oauth'
import { appForSource, appFieldsForTokens } from '@/lib/integrations/own-apps'
import { resolveMarketplaceCreds, saveMarketplaceCreds, type MarketplaceCreds } from '@/lib/integrations/resolve'
import { resolveEndpoints } from '@/lib/marketplace/endpoints'
import { exchangeFlipkartCode } from '@/lib/marketplace/flipkart-auth'
import { getAdapter } from '@/lib/marketplace/registry'

export const dynamic = 'force-dynamic'

// Flipkart consent callback: cookieless and cross-site, trusted through the signed state. Stores the
// refresh token on the state's tenant once a Seller API call with it works.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const rawState = params.get('state')
  const state = rawState ? verifyAdminState(rawState) : null
  const backTo = `${await tenantAdminBase(state)}/flipkart`
  const fail = (reason: string) => returnToAdmin(`${backTo}?connected=0&provider=flipkart&error=${reason}`)
  const err = params.get('error_description') || params.get('error')
  if (err) return fail(errorParam(err))
  if (!rawState || !state || state.provider !== 'flipkart_seller') return fail('bad_state')
  const code = params.get('code')
  if (!code) return fail('missing_params')
  const app = await appForSource(state.tenantId, 'flipkart', state.app)
  if (!app) return fail('not_configured')
  try {
    const mode = state.mode === 'sandbox' ? 'sandbox' : 'live'
    const current = await resolveMarketplaceCreds('flipkart', state.tenantId)
    const ep = resolveEndpoints('flipkart', { mode, endpoints: current?.endpoints })
    const refreshToken = await exchangeFlipkartCode(ep, { id: app.clientId, secret: app.clientSecret }, { code, state: rawState, redirectUri: oauthRedirectUri('flipkart_seller') })
    const creds: MarketplaceCreds = {
      ...(current ?? {}),
      mode,
      fields: { refresh_token: refreshToken, location_id: state.locationId || current?.fields.location_id || '', ...appFieldsForTokens(app) } as Record<string, string>,
    }
    const test = await getAdapter('flipkart', creds).test()
    if (!test.ok) return fail(errorParam(test.message))
    await saveMarketplaceCreds('flipkart', creds, state.tenantId)
    return returnToAdmin(`${backTo}?connected=1`)
  } catch (e) {
    return fail(errorParam(e))
  }
}
