import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { providerForOrder } from '@/lib/shipping/providers'
import { TrackingError } from '@/lib/shipping/tracking-types'
import { adminApi } from '@/lib/i18n/api-text'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const rr = await queryOne<{ rvp_awb_number: string | null; shipping_provider: string | null }>(
      `SELECT rr.rvp_awb_number, o.shipping_provider FROM return_requests rr
       LEFT JOIN orders o ON o.id = rr.order_id
       WHERE rr.order_id = $1 ORDER BY rr.created_at DESC LIMIT 1`,
      [id]
    )

    if (!rr?.rvp_awb_number) return NextResponse.json({ tracking: null })
    let tracking
    try {
      tracking = await providerForOrder(rr).trackReverse(rr.rvp_awb_number)
    } catch (e) {
      if (e instanceof TrackingError) {
        const key = e.status === 503 ? 'trackingServiceNotConfigured' : 'trackingUnavailable'
        return NextResponse.json({ error: await adminApi(key) }, { status: e.status })
      }
      throw e
    }
    if (!tracking) return NextResponse.json({ tracking: null })
    const { chargedWeightKg: _w, courierName: _c, isNdr: _n, ...plain } = tracking
    return NextResponse.json({ tracking: plain })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
