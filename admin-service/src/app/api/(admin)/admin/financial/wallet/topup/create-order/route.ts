import { NextRequest, NextResponse } from 'next/server'
import { topupAmounts, topupNotes } from '@/lib/billing/topup'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { requireStepUp } from '@/lib/auth/account-security'
import { billingTenantId, resolveTenant } from '@/lib/tenancy/tenant-context'
import { getWalletBalance } from '@/lib/payments/wallet'
import { getCentralRazorpay, isRazorpayEnabled } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { adminApi } from '@/lib/i18n/api-text'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// A wallet top-up pays the platform for shared-Delhivery shipping cost, so it always runs on the
// central Razorpay account (getCentralRazorpay) — never the tenant's own keys. Outside India the owner tops up in the
// Jeffi console.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'delhivery:write')) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }
  if (!(await getStoreRegion()).isIndia) return NextResponse.json({ error: await adminApi('topUpInConsole') }, { status: 409 })
  // Confirm it's you first when the sign-in policy asks for it on payouts and top-ups.
  const stepUp = await requireStepUp(request, admin, 'payouts')
  if (stepUp) return stepUp

  const tenantId = await billingTenantId().catch(() => null)
  if (!tenantId) return NextResponse.json({ error: await adminApi('storeUnavailable') }, { status: 503 })
  const tenant = { tenantId, slug: (await resolveTenant())?.slug ?? 'platform' }
  if ((await getWalletBalance(tenantId)).unlimited) {
    return NextResponse.json({ error: 'This wallet is unlimited and never needs a top-up.' }, { status: 409 })
  }

  if (!(await isRazorpayEnabled())) {
    return NextResponse.json({ error: await adminApi('onlinePaymentsAreNotAvailable') }, { status: 400 })
  }

  const body = await request.json().catch(() => ({}))
  const amountInr = Number(body?.amountInr)
  if (!(amountInr > 0)) return NextResponse.json({ error: 'amountInr must be positive' }, { status: 400 })

  const a = topupAmounts(amountInr)
  const amountInPaise = Math.round(a.total * 100)
  try {
    const razorpay = await getCentralRazorpay()
    const receipt = `wtop-${tenant.tenantId.slice(0, 8)}-${Date.now().toString(36)}`.slice(0, 40)
    const order = await razorpay.orders.create({
      amount: amountInPaise,
      currency: 'INR',
      receipt,
      notes: topupNotes({ id: tenant.tenantId, slug: tenant.slug }, amountInr),
    })
    return NextResponse.json({
      razorpayOrderId: order.id,
      amount: amountInPaise,
      currency: 'INR',
      key_id: (await centralRazorpay())?.key_id,
      credit: a.credit,
      gst: a.gst,
      total: a.total,
    })
  } catch (error: any) {
    const msg = error?.error?.description || error?.message || 'Failed to create top-up order'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
