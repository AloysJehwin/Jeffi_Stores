import { NextRequest, NextResponse } from 'next/server'
import { authenticateUser } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { providerForOrder } from '@/lib/shipping/providers'
import { TrackingError } from '@/lib/shipping/tracking-types'
import { getTranslations } from 'next-intl/server'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const t = await getTranslations('account')
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const rr = await queryOne<{ rvp_awb_number: string | null; shipping_provider: string | null }>(
      `SELECT rr.rvp_awb_number, o.shipping_provider FROM return_requests rr
       LEFT JOIN orders o ON o.id = rr.order_id
       WHERE rr.order_id = $1 AND rr.user_id = $2 ORDER BY rr.created_at DESC LIMIT 1`,
      [id, authUser.userId]
    )

    if (!rr?.rvp_awb_number) return NextResponse.json({ tracking: null })

    let tracking
    try {
      tracking = await providerForOrder(rr).trackReverse(rr.rvp_awb_number)
    } catch (e) {
      if (e instanceof TrackingError) {
        const key = e.status === 503 ? 'trackingNotConfigured' : 'trackingUnavailable'
        return NextResponse.json({ error: t(`errors.orders.${key}`) }, { status: e.status })
      }
      throw e
    }
    if (!tracking) return NextResponse.json({ tracking: null })
    const { chargedWeightKg: _w, courierName: _c, isNdr: _n, ...plain } = tracking
    return NextResponse.json({ tracking: plain })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: t('errors.orders.internal') }, { status: 500 })
  }
}
