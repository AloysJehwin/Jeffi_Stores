import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { PROVIDER_IDS, defaultProvider, getProvider, providerStates } from '@/lib/shipping/providers'

export const dynamic = 'force-dynamic'

// The carriers and how each is connected for this store (own account, platform account, or not connected).
// Settings (default carrier, courier rule, webhook token) are managed in the controller.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'delhivery:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const tenantId = await billingTenantId()
  const [states, fallback] = await Promise.all([providerStates(tenantId), defaultProvider(tenantId)])
  const providers = PROVIDER_IDS.map(id => {
    const p = getProvider(id)
    return { id, label: p.label, state: states[id], capabilities: p.capabilities }
  })
  return NextResponse.json({ providers, defaultProvider: fallback.id })
}
