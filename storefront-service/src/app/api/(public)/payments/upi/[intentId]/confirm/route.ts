import { NextRequest, NextResponse } from 'next/server'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { handleUpiConfirm } from '@/lib/payments/upi/handlers'
import { translateError } from '@storefront/lib/payment-messages'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { isIndiaStore } from '@/lib/region/country-policy'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ intentId: string }> }) {
  if (!isIndiaStore({ country: (await resolveTenant().catch(() => null))?.country ?? 'IN' })) return outsideIndia()
  const user = await authenticateUser(request)
  if (!user) return translateError(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
  return translateError(await handleUpiConfirm(request, (await params).intentId, { kind: 'customer', userId: user.userId }))
}

// UPI is Indian only: a store elsewhere refuses every UPI call (its tenants row gives the country).
const outsideIndia = () =>
  translateError(NextResponse.json({ error: 'UPI payments are not available', code: 'not_available_in_region' }, { status: 409 }))
