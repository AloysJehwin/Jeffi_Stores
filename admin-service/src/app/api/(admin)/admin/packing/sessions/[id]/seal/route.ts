import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { sealSession } from '@/lib/packing/packages'
import { orderRef } from '@/lib/packing/session-core'

export const dynamic = 'force-dynamic'

// POST /api/admin/packing/sessions/[id]/seal
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const { session, problems } = await sealSession(id, admin.adminId)
    const { orderNumber } = await orderRef(session.orderId)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Packed and sealed ${orderNumber}`, request })
    return NextResponse.json({ session, problems })
  } catch (e) {
    return packingFail(e)
  }
}
