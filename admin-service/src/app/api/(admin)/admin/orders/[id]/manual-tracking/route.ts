import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { adminApi } from '@/lib/i18n/api-text'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { MAX_CARRIER_NAME, MAX_TRACKING_NUMBER } from '@/lib/shipping/manual-carriers'
import { removeManualTracking, setManualTracking } from '@/lib/shipping/manual-tracking'

const schema = z.object({
  carrier: z.string().trim().min(1).max(MAX_CARRIER_NAME),
  trackingNumber: z.string().trim().min(1).max(MAX_TRACKING_NUMBER),
  trackingUrl: z.string().trim().max(1000).nullish(),
  shippedAt: z.string().datetime({ offset: true }).nullish(),
})

type Ctx = { params: Promise<{ id: string }> }

async function writer(request: NextRequest, orderId: string) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const refusal = await marketplaceRefusalFor(orderId, 'shipment_update')
  if (refusal) return NextResponse.json({ error: refusal }, { status: 409 })
  return admin
}

// Marks the order shipped with the store's own carrier, or corrects the carrier, number and link.
export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const { id } = await params
    const admin = await writer(request, id)
    if (admin instanceof NextResponse) return admin
    const parsed = parseBody(schema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const r = await setManualTracking(id, { ...parsed.data, createdByAdminId: admin.adminId })
    if (!r.ok) return NextResponse.json({ error: await adminApi(r.key, r.values) }, { status: r.status })
    return NextResponse.json({ success: true, created: r.created })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

// Takes the own-carrier tracking off the order, updates included; the order status stays.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const { id } = await params
    const admin = await writer(request, id)
    if (admin instanceof NextResponse) return admin
    const r = await removeManualTracking(id)
    if (!r.ok) return NextResponse.json({ error: await adminApi(r.key, r.values) }, { status: r.status })
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
