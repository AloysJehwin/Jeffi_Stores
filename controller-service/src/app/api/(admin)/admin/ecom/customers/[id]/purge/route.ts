import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { getTenant, purgeTenant } from '@/lib/tenant-registry'
import { controllerApi } from '@/lib/i18n/api-text'
import { purgeWouldErase } from '@controller/lib/customers/delete'

export const dynamic = 'force-dynamic'

// Hard-delete a dead tenant (purgeBlocker says which): its servers, backups, DB snapshot + secret, control-plane rows.
// IRREVERSIBLE — no restore. Platform-operator only, requires { confirm: true }. The owner's
// bank + Razorpay linked account are kept owner-scoped for re-onboarding. A customer without a store that holds invoices,
// payments, money or domains is refused: its Delete (../delete) keeps those.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const { id } = await params
  const tenant = await getTenant(id)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })

  const body = await request.json().catch(() => null)
  if (body?.confirm !== true) {
    return NextResponse.json({ error: 'Delete requires { confirm: true }' }, { status: 400 })
  }

  if (await purgeWouldErase(id)) {
    return NextResponse.json({ ok: false, error: 'This customer has invoices, payments, money or domains we keep: use Delete instead.' }, { status: 409 })
  }

  const result = await purgeTenant(id)
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 })
  }
  return NextResponse.json({ ok: true, deletedBackups: result.deletedBackups })
}
