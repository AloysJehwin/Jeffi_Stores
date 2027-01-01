import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { getKyc, getOwnerById, getTenant } from '@/lib/tenant-registry'
import { isIndiaStore } from '@/lib/region/country-policy'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { setUpPayoutAccount } from '@controller/lib/payments/payout-setup'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Platform admin: set up a store's Razorpay Route account again (account, stakeholder, bank) after a part failed at
// approval. Safe to repeat; only for an approved application of a store in India.
export async function POST(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { tenantId } = await params
  const tenant = await getTenant(tenantId)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  const kyc = await getKyc(tenantId)
  const owner = kyc ? await getOwnerById(kyc.owner_id) : null
  if (!kyc || !owner || kyc.status !== 'approved') return NextResponse.json({ error: await controllerApi('payoutNeedsApproval') }, { status: 409 })
  const region = await readTenantRegion(tenantId).catch(() => null)
  if (region && !isIndiaStore(region)) return NextResponse.json({ error: await controllerApi('payoutIndiaOnly') }, { status: 409 })

  return NextResponse.json(await setUpPayoutAccount(tenant, kyc, owner))
}
