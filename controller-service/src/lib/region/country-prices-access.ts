import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformAdmin } from '@/lib/auth/scopes'
import { controllerHostRefusal, controllerSessionOf } from '@/lib/controller-auth/gate'
import type { Actor } from './country-prices'

// Who may read and change the country prices (api/admin/ecom/country-prices): platform staff with ecom_billing. Writes on
// the controller host need a fresh step-up first (controllerHostRefusal).
export async function countryPricesGate(request: NextRequest, need: 'read' | 'write'): Promise<Response | { actor: Actor }> {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role) || !hasScope(admin.role, admin.scopes, `ecom_billing:${need}`)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const session = await controllerSessionOf(request).catch(() => null)
  return { actor: { id: session?.userId ?? null, email: session?.email ?? admin.email ?? null } }
}
