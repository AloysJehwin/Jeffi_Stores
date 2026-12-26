import { NextRequest, NextResponse } from 'next/server'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { rejectAdjustment } from '@/lib/orders/adjustment-decision'
import { getTranslations } from 'next-intl/server'
import { canAnswerForOrder } from '@/lib/orders/order-owner'

export const dynamic = 'force-dynamic'

// POST — the customer declines the proposed changes (nothing has been paid or refunded yet).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; adjId: string }> }) {
  const { id: orderId, adjId } = await params
  const user = await authenticateUser(request)
  const t = await getTranslations('account')
  if (!user) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
  const business = user.isBusiness === true || request.headers.get('x-auth-portal') === 'business'
  if (!(await canAnswerForOrder(orderId, user.userId, business))) return NextResponse.json({ error: t('errors.orders.notFound') }, { status: 404 })
  if (!(await rejectAdjustment(adjId, orderId, user.userId))) return NextResponse.json({ error: t('errors.orders.cannotDecline') }, { status: 409 })
  return NextResponse.json({ success: true })
}
