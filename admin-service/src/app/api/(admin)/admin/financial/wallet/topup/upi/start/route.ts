import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { requireStepUp } from '@/lib/auth/account-security'
import { adminApi } from '@/lib/i18n/api-text'
import { handleUpiStart } from '@/lib/payments/upi/handlers'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// Wallet top-up by UPI: paid to the platform (its PhonePe, else its UPI ID), like the Razorpay top-up.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'delhivery:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  if (!(await getStoreRegion()).isIndia) return NextResponse.json({ error: await adminApi('topUpInConsole') }, { status: 409 })
  const stepUp = await requireStepUp(request, admin, 'payouts')
  if (stepUp) return stepUp
  return handleUpiStart(request, { kind: 'admin', adminId: admin.adminId }, { returnPrefix: '/admin' })
}
