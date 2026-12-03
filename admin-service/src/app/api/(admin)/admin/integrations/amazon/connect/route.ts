import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireAdminScope } from '@/lib/auth/jwt'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { signAdminState } from '@/lib/shared/oauth-state'
import { adminReturnBase } from '@/lib/integrations/oauth'
import { resolveOAuthApp } from '@/lib/integrations/own-apps'
import { amazonLoginUri } from '@/lib/amazon/authorize'

export const dynamic = 'force-dynamic'

// Store-admin "Connect Amazon Seller" (SP-API website authorization). Signs a state carrying the
// tenant, then hands over to the platform Log-in URI, which opens Seller Central's consent page.
// The Log-in URI and redirect URI must be registered on the SP-API app. Uses the store's own SP-API
// app when it saved one, else the platform's.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'merchant_sync:write')
  if (admin instanceof NextResponse) return admin
  const tenant = { tenantId: await credentialOwnerId() }
  const base = await adminReturnBase(request)

  const r = await resolveOAuthApp(tenant.tenantId, 'amazon_seller')
  if (!r?.app.applicationId || !process.env.CRON_SECRET) {
    return NextResponse.redirect(`${base}/amazon?connected=0&provider=amazon&error=not_configured`)
  }

  const state = signAdminState({
    tenantId: tenant.tenantId,
    provider: 'amazon_seller',
    nonce: crypto.randomBytes(8).toString('hex'),
    returnBase: base,
    app: r.source,
  })

  return NextResponse.redirect(`${amazonLoginUri()}?state=${encodeURIComponent(state)}`)
}
