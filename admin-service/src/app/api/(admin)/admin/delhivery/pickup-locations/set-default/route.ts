import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getProvider } from '@/lib/shipping/providers'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'delhivery:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  const name = String(body?.name || '').trim()
  if (!name) return NextResponse.json({ error: await adminApi('warehouseNameIsRequired') }, { status: 400 })

  const tenantId = await billingTenantId()
  const result = await getProvider(body?.provider).pickupLocations.setDefault(name, tenantId)
  if (!result.ok) return NextResponse.json({ error: result.error || 'Could not set default.' }, { status: 400 })

  return NextResponse.json({ ok: true, name })
}
