import { NextRequest, NextResponse } from 'next/server'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { handleUpiStart } from '@/lib/payments/upi/handlers'
import { translateError } from '@storefront/lib/payment-messages'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { isIndiaStore } from '@/lib/region/country-policy'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  if (!isIndiaStore({ country: (await resolveTenant().catch(() => null))?.country ?? 'IN' })) return outsideIndia()
  const user = await authenticateUser(request)
  if (!user) return translateError(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
  const isBusiness = user.isBusiness === true || request.headers.get('x-auth-portal') === 'business'
  return translateError(await handleUpiStart(request, { kind: 'customer', userId: user.userId, isBusiness }, { returnPrefix: isBusiness ? '/business' : '' }))
}

// UPI is Indian only: a store elsewhere refuses every UPI call (its tenants row gives the country).
const outsideIndia = () =>
  translateError(NextResponse.json({ error: 'UPI payments are not available', code: 'not_available_in_region' }, { status: 409 }))
