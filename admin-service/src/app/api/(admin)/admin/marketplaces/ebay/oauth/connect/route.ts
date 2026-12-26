import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { signAdminState } from '@/lib/shared/oauth-state'
import { adminReturnBase } from '@/lib/integrations/oauth'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { connectUrl } from '@/lib/marketplace/ebay/connect'

export const dynamic = 'force-dynamic'

// "Sign in with eBay" with the store's own app keys (saved first on the settings page). The owner approves on eBay,
// which returns to ../callback, the address the store's RuName points at.
export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ebay:write'), 'ebay:write', 'eBay')
  if (admin instanceof NextResponse) return admin
  const base = await adminReturnBase(request)
  const fail = (reason: string) => NextResponse.redirect(`${base}/channels/ebay?connected=0&provider=ebay&error=${reason}`)
  if (!process.env.CRON_SECRET) return fail('not_configured')
  const creds = await resolveMarketplaceCreds('ebay').catch(() => null)
  if (!creds) return fail('keys_required')
  const tenantId = await credentialOwnerId()
  const state = signAdminState({ tenantId, provider: 'ebay_seller', nonce: crypto.randomBytes(8).toString('hex'), returnBase: base })
  try {
    return NextResponse.redirect(connectUrl(creds, state))
  } catch {
    return fail('keys_required')
  }
}
