import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { cancelSession } from '@/lib/packing/flow'
import { orderRef } from '@/lib/packing/session-core'
import { loadBench } from '@/lib/packing/sessions'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET /api/admin/packing/sessions/[id]: the whole bench payload
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    return NextResponse.json(await loadBench(id))
  } catch (e) {
    return packingFail(e)
  }
}

// DELETE /api/admin/packing/sessions/[id]: drops the session; the order goes back to the queue
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const session = await cancelSession(id, admin.adminId)
    const { orderNumber } = await orderRef(session.orderId)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Packing cancelled for ${orderNumber}`, request })
    return NextResponse.json({ session })
  } catch (e) {
    return packingFail(e)
  }
}
