import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getTenantWallet } from '@/lib/payments/wallet'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tenantId = await billingTenantId().catch(() => null)
  if (!tenantId) return NextResponse.json({ error: await adminApi('storeUnavailable') }, { status: 503 })

  const wallet = await getTenantWallet(tenantId)
  return NextResponse.json(wallet)
}

// Manual credits are a platform operation (/api/admin/ecom/[tenantId]/wallet). A tenant admin
// crediting its own wallet without paying would ship for free; paid top-ups go through /topup.
export async function POST() {
  return NextResponse.json(
    { error: 'Manual wallet credits are applied by the platform. Use Top up to add balance.' },
    { status: 403 }
  )
}
