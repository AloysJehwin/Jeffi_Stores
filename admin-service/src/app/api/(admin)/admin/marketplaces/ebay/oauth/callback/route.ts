import { NextRequest } from 'next/server'
import { verifyAdminState, returnToAdmin } from '@/lib/shared/oauth-state'
import { tenantAdminBase, errorParam } from '@/lib/integrations/oauth'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { resolveMarketplaceCreds, saveMarketplaceCreds } from '@/lib/integrations/resolve'
import { finishConnect } from '@/lib/marketplace/ebay/connect'
import { ebayKitAdapter } from '@/lib/marketplace/ebay/kit'
import { waitForChoice } from '@/lib/marketplace/ebay/store'

export const dynamic = 'force-dynamic'

// eBay consent callback, cookieless and trusted through the signed state. It lands on the store's own admin host
// (the store's RuName points here), so the state's store must be the host's. The refresh token is kept once a call
// with it works, and new products wait until staff choose them for eBay.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const rawState = params.get('state')
  const state = rawState ? verifyAdminState(rawState) : null
  const backTo = `${await tenantAdminBase(state)}/channels/ebay`
  const fail = (reason: string) => returnToAdmin(`${backTo}?connected=0&provider=ebay&error=${reason}`)
  // A refused consent comes back without a code.
  if (params.get('error') || params.get('isAuthSuccessful') === 'false') return fail('declined')
  if (!state || state.provider !== 'ebay_seller') return fail('bad_state')
  if (state.tenantId !== (await credentialOwnerId())) return fail('bad_state')
  const code = params.get('code')
  if (!code) return fail('missing_params')
  try {
    const current = await resolveMarketplaceCreds('ebay', state.tenantId)
    if (!current) return fail('keys_required')
    const creds = await finishConnect(current, code)
    const test = await ebayKitAdapter(creds).test()
    if (!test.ok) return fail(errorParam(test.message))
    await saveMarketplaceCreds('ebay', creds, state.tenantId)
    await waitForChoice()
    return returnToAdmin(`${backTo}?connected=1`)
  } catch (e) {
    return fail(errorParam(e))
  }
}
