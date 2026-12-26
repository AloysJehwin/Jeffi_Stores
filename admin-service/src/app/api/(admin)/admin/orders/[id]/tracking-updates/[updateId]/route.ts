import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { adminApi } from '@/lib/i18n/api-text'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { SHIPMENT_STATUSES } from '@/lib/shipping/shipment-status'
import { MAX_LOCATION, MAX_NOTE } from '@/lib/shipping/manual-carriers'
import { deleteTrackingUpdate, editTrackingUpdate } from '@/lib/shipping/manual-tracking'

const schema = z.object({
  status: z.enum(SHIPMENT_STATUSES).optional(),
  happenedAt: z.string().datetime({ offset: true }).nullish(),
  location: z.string().trim().max(MAX_LOCATION).nullish(),
  note: z.string().trim().max(MAX_NOTE).nullish(),
  needsAttention: z.boolean().optional(),
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Ctx = { params: Promise<{ id: string; updateId: string }> }

async function writer(request: NextRequest, orderId: string, updateId: string) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  if (!UUID.test(updateId)) return NextResponse.json({ error: await adminApi('ownCarrier.updateNotFound') }, { status: 404 })
  const refusal = await marketplaceRefusalFor(orderId, 'shipment_update')
  if (refusal) return NextResponse.json({ error: refusal }, { status: 409 })
  return admin
}

// Fixes a status update of an own-carrier shipment; the timeline is applied again.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const { id, updateId } = await params
    const admin = await writer(request, id, updateId)
    if (admin instanceof NextResponse) return admin
    const parsed = parseBody(schema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const r = await editTrackingUpdate(id, updateId, parsed.data)
    if (!r.ok) return NextResponse.json({ error: await adminApi(r.key, r.values) }, { status: r.status })
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

// Deletes a wrong status update of an own-carrier shipment; the timeline is applied again.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const { id, updateId } = await params
    const admin = await writer(request, id, updateId)
    if (admin instanceof NextResponse) return admin
    const r = await deleteTrackingUpdate(id, updateId)
    if (!r.ok) return NextResponse.json({ error: await adminApi(r.key, r.values) }, { status: r.status })
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
