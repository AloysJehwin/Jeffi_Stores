import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { getTenantWallet } from '@/lib/payments/wallet'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Wallet balance + ledger for the pickup-page card. Lives under the topup prefix so it is reachable
// on delhivery:read (basic/growth), unlike the financial:* recharge GET.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const tenantId = await billingTenantId().catch(() => null)
  if (!tenantId) return NextResponse.json({ error: await adminApi('storeUnavailable') }, { status: 503 })

  const wallet = await getTenantWallet(tenantId)
  return NextResponse.json(wallet)
}
