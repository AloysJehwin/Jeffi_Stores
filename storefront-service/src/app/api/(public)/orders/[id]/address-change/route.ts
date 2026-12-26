import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { z } from 'zod'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { ORDER_ADDRESS_SELECT, submitAddressChange } from '@/lib/orders/address-change-request'
import { fromPortal } from '@/lib/orders/order-owner'
import { getTranslations } from 'next-intl/server'
import { orderErrorText } from '../../_lib/order-error-text'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ addressId: zUuid })

// POST /api/orders/[id]/address-change — customer asks to deliver a confirmed order elsewhere.
async function post(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id: orderId } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const parsed = parseBody(bodySchema, await request.json())
    if (!parsed.ok) return parsed.response
    const { addressId } = parsed.data

    // Whoever can open the order can ask to change it.
    const order = await queryOne<any>(
      `${ORDER_ADDRESS_SELECT} WHERE o.id = $1 AND ${ownOrderSql('o', '$2', fromPortal(authUser, request))}`,
      [orderId, authUser.userId]
    )
    if (!order) return NextResponse.json({ error: t('errors.orders.notFound') }, { status: 404 })

    const r = await submitAddressChange(order, addressId, authUser.userId)
    if (!r.ok) return NextResponse.json({ error: await orderErrorText(r.error), ...(r.unserviceable ? { unserviceable: true } : {}) }, { status: r.status })
    return NextResponse.json({ success: true, request: r.request })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || t('errors.orders.addressChangeFailed') }, { status: 500 })
  }
}

// DELETE /api/orders/[id]/address-change — customer withdraws their own pending request.
async function handleDelete(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id: orderId } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const withdrawn = await queryOne<{ id: string }>(
      `UPDATE address_change_requests SET status = 'cancelled', updated_at = NOW()
        WHERE order_id = $1 AND status = 'pending' AND requested_by_user_id = $2
        RETURNING id`,
      [orderId, authUser.userId]
    )
    if (!withdrawn)
      return NextResponse.json({ error: t('errors.orders.noPendingAddressChange') }, { status: 404 })

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || t('errors.orders.addressWithdrawFailed') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
export const DELETE = withApiErrors(handleDelete)
