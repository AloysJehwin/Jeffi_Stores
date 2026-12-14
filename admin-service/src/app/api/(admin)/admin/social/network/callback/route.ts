import { NextRequest } from 'next/server'
import { verifyAdminState, returnToAdmin, stateProvider } from '@/lib/shared/oauth-state'
import { errorParam } from '@/lib/integrations/oauth'
import { socialCallbackPage } from '@/lib/social/owner'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { NETWORK_APP_FAMILY, appFieldsForTokens, appForSource } from '@/lib/integrations/own-apps'
import { saveNetworkAccount } from '@/lib/social/accounts'
import { NETWORKS, providerFor, type Network } from '@/lib/social/providers'
import { pkceVerifier, socialRedirectUri } from '@/lib/social/oauth'

export const dynamic = 'force-dynamic'

// One callback for every non-Meta network: cookieless and cross-site, trusted through the signed
// state. Exchanges the code with the app that opened the consent screen; a store's own app is kept
// with the tokens so refresh uses it too. Saves the tokens as pending; the admin then picks the
// page, board or channel. When the sign-in reaches exactly one target it is chosen straight away.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const rawState = params.get('state')
  const state = rawState ? verifyAdminState(rawState) : null
  const backTo = `${await socialCallbackPage(state)}?tab=accounts`
  // Name the network on every failure; an expired state still says which one it was.
  const named = (state ? state.provider : stateProvider(rawState))?.match(/^social:(.+)$/)?.[1]
  const network = named && (NETWORKS as readonly string[]).includes(named) ? (named as Network) : null
  const fail = (reason: string) => returnToAdmin(`${backTo}&connected=0${network ? `&network=${network}` : ''}&error=${reason}`)
  const err = params.get('error_description') || params.get('error')
  if (err) return fail(errorParam(err))
  if (!state || !network) return fail('bad_state')
  const oauth = providerFor(network).oauth
  const code = params.get('code')
  if (!oauth || !code) return fail('missing_params')
  const app = await appForSource(state.tenantId, NETWORK_APP_FAMILY[network as keyof typeof NETWORK_APP_FAMILY], state.app)
  if (!app) return fail('not_configured')
  try {
    const exchanged = await oauth.exchange(code, socialRedirectUri(), pkceVerifier(state.nonce), app)
    // A store's own app is kept with the tokens so refresh uses it.
    const tokens = appFieldsForTokens(app).client_id ? { ...exchanged, extra: { via: 'signin', clientId: app.clientId, clientSecret: app.clientSecret } } : exchanged
    const tenantId = state.tenantId === PLATFORM_TENANT_ID ? null : state.tenantId
    const targets = await oauth.listTargets(tokens.accessToken).catch(() => [])
    await saveNetworkAccount(tenantId, network, tokens, targets.length === 1 ? targets[0] : null, state.review === true)
    return returnToAdmin(`${backTo}&connected=1&network=${network}${targets.length === 1 ? '' : '&pick=1'}`)
  } catch (e) {
    return fail(errorParam(e))
  }
}
