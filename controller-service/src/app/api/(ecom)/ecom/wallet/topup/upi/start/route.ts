import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { controllerApi } from '@/lib/i18n/api-text'
import { handleUpiStart } from '@/lib/payments/upi/handlers'
import { platformPay } from '@controller/lib/region/intl-billing'

export const dynamic = 'force-dynamic'

// Ecom wallet top-up by UPI, paid to the platform (its PhonePe, else its UPI ID).
export async function POST(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  if ((await platformPay(ctx.tenant.id)) !== 'india') return NextResponse.json({ error: await controllerApi('upiIndiaOnly') }, { status: 409 })
  return handleUpiStart(request, { kind: 'owner', ownerId: ctx.owner.id, tenant: ctx.tenant }, { returnPrefix: '/ecom' })
}
