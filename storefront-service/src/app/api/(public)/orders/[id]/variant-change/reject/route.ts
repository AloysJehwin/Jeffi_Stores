import { NextRequest, NextResponse } from 'next/server'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { queryOne, query } from '@/lib/shared/db'
import { logActivity } from '@/lib/shared/activity'
import { canAnswerForOrder } from '@/lib/orders/order-owner'
import { getTranslations } from 'next-intl/server'

export const dynamic = 'force-dynamic'

// POST /api/orders/[id]/variant-change/reject — customer declines the proposed swap.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id: orderId } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const vcr = await queryOne<any>(
      `SELECT vcr.id, vcr.status, o.user_id, o.order_number
       FROM variant_change_requests vcr JOIN orders o ON o.id = vcr.order_id
       WHERE vcr.order_id = $1 AND vcr.status IN ('pending_customer','awaiting_payment')
       ORDER BY vcr.created_at DESC LIMIT 1`,
      [orderId]
    )
    if (!vcr) return NextResponse.json({ error: t('errors.orders.noPendingVariant') }, { status: 404 })
    const business = authUser.isBusiness === true || request.headers.get('x-auth-portal') === 'business'
    if (!(await canAnswerForOrder(orderId, authUser.userId, business))) {
      return NextResponse.json({ error: t('errors.orders.notYourOrder') }, { status: 403 })
    }

    await query(`UPDATE variant_change_requests SET status = 'rejected', updated_at = NOW() WHERE id = $1`, [vcr.id])
    if (vcr.user_id) {
      logActivity({
        userId: vcr.user_id,
        kind: 'variant_change',
        referenceId: orderId,
        referenceType: 'orders',
        summary: `Customer declined the variant change on #${vcr.order_number}`,
        metadata: { vcrId: vcr.id, rejected: true },
      }).catch(() => {})
    }
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || t('errors.orders.variantRejectFailed') }, { status: 500 })
  }
}
