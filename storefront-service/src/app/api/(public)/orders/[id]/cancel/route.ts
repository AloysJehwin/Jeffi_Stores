import { NextRequest, NextResponse } from 'next/server'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { fromPortal } from '@/lib/orders/order-owner'
import { cancelOrder } from '@/lib/orders/orders'
import { getTranslations } from 'next-intl/server'
import { orderErrorText } from '../../_lib/order-error-text'
import { cartFitNotice } from '@storefront/lib/cart-fit-notice'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const restoreToCart = body?.restoreToCart === true
    const autoCancelUnpaid = body?.autoCancelUnpaid === true

    const result = await cancelOrder(id, {
      reason: autoCancelUnpaid ? 'auto_cancel_unpaid' : 'user_request',
      restoreToCart,
      expectedUserId: authUser.userId,
      portal: fromPortal(authUser, request),
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error && (await orderErrorText(result.error)) }, { status: result.status })
    }

    if (!result.cartFit) return NextResponse.json(result)
    const { cartFit, ...rest } = result
    return NextResponse.json({ ...rest, notice: await cartFitNotice(cartFit), leftOut: cartFit.names })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: t('errors.orders.cancelFailed') }, { status: 500 })
  }
}
