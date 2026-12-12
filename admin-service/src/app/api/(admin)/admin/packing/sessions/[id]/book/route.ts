import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { bookPackedSession } from '@/lib/packing/booking'
import { getSession, orderRef } from '@/lib/packing/session-core'

export const dynamic = 'force-dynamic'

// POST /api/admin/packing/sessions/[id]/book: books the shipment from the sealed packages
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const result = await bookPackedSession(id, admin.adminId)
    const session = await getSession(id)
    const { orderNumber } = await orderRef(session.orderId)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Shipment booked from the packing station for ${orderNumber}`, metadata: { awbs: result.awbs }, request })
    return NextResponse.json(result)
  } catch (e) {
    return packingFail(e)
  }
}
