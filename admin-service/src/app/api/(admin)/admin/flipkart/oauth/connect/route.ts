import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { signAdminState } from '@/lib/shared/oauth-state'
import { adminReturnBase, oauthRedirectUri } from '@/lib/integrations/oauth'
import { resolveOAuthApp } from '@/lib/integrations/own-apps'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { resolveEndpoints } from '@/lib/marketplace/endpoints'
import { flipkartAuthorizeUrl } from '@/lib/marketplace/flipkart-auth'

export const dynamic = 'force-dynamic'

// "Sign in with Flipkart": ?location=LOC…&mode=live|sandbox, with the store's own partner app when it
// saved one, else the platform's. The seller approves on Flipkart and returns to ../callback.
export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'flipkart:write'), 'flipkart:write', 'Flipkart')
  if (admin instanceof NextResponse) return admin
  const base = await adminReturnBase(request)
  const fail = (reason: string) => NextResponse.redirect(`${base}/flipkart?connected=0&provider=flipkart&error=${reason}`)
  const locationId = (request.nextUrl.searchParams.get('location') ?? '').trim().slice(0, 100)
  if (!locationId) return fail('location_required')
  const mode = request.nextUrl.searchParams.get('mode') === 'sandbox' ? 'sandbox' : 'live'
  const tenantId = await credentialOwnerId()
  const r = await resolveOAuthApp(tenantId, 'flipkart')
  if (!r || !process.env.CRON_SECRET) return fail('not_configured')
  const state = signAdminState({
    tenantId,
    provider: 'flipkart_seller',
    nonce: crypto.randomBytes(8).toString('hex'),
    returnBase: base,
    app: r.source,
    locationId,
    mode,
  })
  const current = await resolveMarketplaceCreds('flipkart').catch(() => null)
  const ep = resolveEndpoints('flipkart', { mode, endpoints: current?.endpoints })
  return NextResponse.redirect(flipkartAuthorizeUrl(ep, { clientId: r.app.clientId, redirectUri: oauthRedirectUri('flipkart_seller'), state }))
}
