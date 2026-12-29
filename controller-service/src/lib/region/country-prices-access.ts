import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformAdmin } from '@/lib/auth/scopes'
import { controllerHostRefusal, controllerSessionOf } from '@/lib/controller-auth/gate'
import { isOwnerEmail } from '@/lib/controller-auth/users'
import type { Actor } from './country-prices'

// Who may read and change the country prices (api/admin/ecom/country-prices): platform staff with ecom_billing. Writes on
// the controller host need a fresh step-up first (controllerHostRefusal). Confirming a country's prices, ticking a
// currency to charge and the export invoices' LUT are the founder's alone (CONTROLLER_OWNER_EMAILS).
export async function countryPricesGate(
  request: NextRequest,
  need: 'read' | 'write',
  opts: { founder?: boolean } = {}
): Promise<Response | { actor: Actor; founder: boolean }> {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role) || !hasScope(admin.role, admin.scopes, `ecom_billing:${need}`)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  const session = await controllerSessionOf(request).catch(() => null)
  const actor = { id: session?.userId ?? null, email: session?.email ?? admin.email ?? null }
  const founder = isOwnerEmail(actor.email)
  if (opts.founder && !founder) return NextResponse.json({ error: 'founderOnly' }, { status: 403 })
  return { actor, founder }
}
