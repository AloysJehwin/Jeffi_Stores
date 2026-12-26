import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { fromPortal } from '@/lib/orders/order-owner'
import { handleBankTransferGet, handleBankTransferPost } from '@/lib/payments/bank-transfer/handlers'

export const dynamic = 'force-dynamic'

async function unauthorized() {
  const t = await getTranslations('account')
  return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
}

// Bank details and proof status for the buyer's own bank transfer order (storefront, business portal, app).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateAnyUser(request)
  if (!user) return unauthorized()
  return handleBankTransferGet((await params).id, user.userId, fromPortal(user, request))
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await authenticateAnyUser(request)
  if (!user) return unauthorized()
  return handleBankTransferPost(request, (await params).id, user.userId, fromPortal(user, request))
}
