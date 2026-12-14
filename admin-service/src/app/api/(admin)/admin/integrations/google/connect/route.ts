import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireAdminScope } from '@/lib/auth/jwt'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { signAdminState } from '@/lib/shared/oauth-state'
import { adminReturnBase, oauthRedirectUri } from '@/lib/integrations/oauth'
import { resolveOAuthApp } from '@/lib/integrations/own-apps'

export const dynamic = 'force-dynamic'

// openid email: the signed-in address becomes the account's API developer at registration.
const GMC_OAUTH_SCOPE = 'https://www.googleapis.com/auth/content openid email'

// Store-admin "Connect Google Merchant Center" with Google sign-in. The merchant id is chosen
// before consent and carried in the signed state; the callback stores a refresh token for it.
// Signs in with the store's own Google OAuth client when it saved one, else the platform's.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'merchant_sync:write')
  if (admin instanceof NextResponse) return admin
  const tenant = { tenantId: await credentialOwnerId() }

  const base = await adminReturnBase(request)
  const back = `${base}/merchant`
  const merchantId = (request.nextUrl.searchParams.get('merchant_id') || '').trim()
  if (!/^\d{5,20}$/.test(merchantId)) {
    return NextResponse.redirect(`${back}?connected=0&provider=google&error=invalid_merchant_id`)
  }
  const r = await resolveOAuthApp(tenant.tenantId, 'google')
  if (!r || !process.env.CRON_SECRET) {
    return NextResponse.redirect(`${back}?connected=0&provider=google&error=not_configured`)
  }

  const state = signAdminState({
    tenantId: tenant.tenantId,
    provider: 'google_merchant',
    nonce: crypto.randomBytes(8).toString('hex'),
    merchantId,
    returnBase: base,
    app: r.source,
    ...(admin.review ? { review: true } : {}),
  })

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', r.app.clientId)
  url.searchParams.set('redirect_uri', oauthRedirectUri('google_merchant'))
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', GMC_OAUTH_SCOPE)
  url.searchParams.set('access_type', 'offline')
  url.searchParams.set('prompt', 'select_account consent')
  url.searchParams.set('state', state)
  return NextResponse.redirect(url.toString())
}
