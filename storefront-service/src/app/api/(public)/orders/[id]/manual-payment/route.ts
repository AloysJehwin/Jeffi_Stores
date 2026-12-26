import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { fromPortal } from '@/lib/orders/order-owner'
import { handleManualPayGet, handleManualPayPost } from '@/lib/payments/manual-methods/handlers'

export const dynamic = 'force-dynamic'

async function unauthorized() {
  const t = await getTranslations('account')
  return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
}

// Where to pay and the payment record for the buyer's own manual-method order (storefront, business portal, app).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateAnyUser(request)
  if (!user) return unauthorized()
  return handleManualPayGet((await params).id, user.userId, fromPortal(user, request))
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateAnyUser(request)
  if (!user) return unauthorized()
  return handleManualPayPost(request, (await params).id, user.userId, fromPortal(user, request))
}
