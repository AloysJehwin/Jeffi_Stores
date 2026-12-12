import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { reassignSession } from '@/lib/packing/flow'
import { readJson } from '@/lib/packing/http'
import { orderRef } from '@/lib/packing/session-core'

export const dynamic = 'force-dynamic'

// POST { warehouseId }: moves the order to another warehouse's queue
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const b = await readJson(request)
    if (typeof b.warehouseId !== 'string' || !b.warehouseId) return NextResponse.json({ error: 'warehouseId required' }, { status: 400 })
    const session = await reassignSession(id, admin.adminId, b.warehouseId)
    const { orderNumber } = await orderRef(session.orderId)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Warehouse reassigned for ${orderNumber}`, metadata: { warehouseId: b.warehouseId }, request })
    return NextResponse.json({ session })
  } catch (e) {
    return packingFail(e)
  }
}
