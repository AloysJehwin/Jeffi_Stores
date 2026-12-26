import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { fromPortal } from '@/lib/orders/order-owner'
import { queryOne } from '@/lib/shared/db'
import { trackOrder, TrackingError } from '@/lib/shipping/track'
import { getTranslations } from 'next-intl/server'
import { orderErrorText } from '../../_lib/order-error-text'

async function handle(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const t = await getTranslations('account')
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const order = await queryOne<{ awb_number: string | null; status: string; shipment_status: string | null; shipping_provider?: string | null }>(
      `SELECT awb_number, status, shipment_status, shipping_provider FROM orders
        WHERE id = $1 AND ${ownOrderSql('orders', '$2', fromPortal(authUser, request))}`,
      [id, authUser.userId]
    )

    if (!order) return NextResponse.json({ error: t('errors.orders.notFound') }, { status: 404 })
    try {
      return NextResponse.json({ tracking: await trackOrder({ id, ...order }) })
    } catch (e) {
      if (e instanceof TrackingError) return NextResponse.json({ error: await orderErrorText(e.message) }, { status: e.status })
      throw e
    }
  } catch (err) {
    return NextResponse.json({ error: t('errors.orders.internal') }, { status: 500 })
  }
}

// Whatever this writes comes from the courier, not the person viewing tracking.
export const GET = (request: NextRequest, ctx: { params: Promise<{ id: string }> }) =>
  runWithAuditActor('delhivery', () => handle(request, ctx))
