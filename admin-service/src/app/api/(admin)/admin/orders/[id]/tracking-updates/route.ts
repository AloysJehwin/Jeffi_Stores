import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { adminApi } from '@/lib/i18n/api-text'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { SHIPMENT_STATUSES } from '@/lib/shipping/shipment-status'
import { MAX_LOCATION, MAX_NOTE } from '@/lib/shipping/manual-carriers'
import { recordTrackingUpdate } from '@/lib/shipping/manual-tracking'

const schema = z.object({
  status: z.enum(SHIPMENT_STATUSES),
  happenedAt: z.string().datetime({ offset: true }).nullish(),
  location: z.string().trim().max(MAX_LOCATION).nullish(),
  note: z.string().trim().max(MAX_NOTE).nullish(),
  // An exception kept at the current status, for staff to act on (D13).
  needsAttention: z.boolean().optional(),
})

// Adds a status update to an own-carrier shipment, applied like a courier's (order status, customer notices).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const refusal = await marketplaceRefusalFor(id, 'shipment_update')
    if (refusal) return NextResponse.json({ error: refusal }, { status: 409 })

    const parsed = parseBody(schema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const r = await recordTrackingUpdate(id, { ...parsed.data, source: 'merchant', createdByAdminId: admin.adminId })
    if (!r.ok) return NextResponse.json({ error: await adminApi(r.key, r.values) }, { status: r.status })
    return NextResponse.json({ success: true, id: r.id, orderStatus: r.orderStatus })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
