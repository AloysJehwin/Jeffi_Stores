import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { holdSession, releaseSession } from '@/lib/packing/flow'
import { readJson } from '@/lib/packing/http'
import { orderRef } from '@/lib/packing/session-core'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// POST { reason: short|damaged|wrong_item|address|other, note? }
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const b = await readJson(request)
    const session = await holdSession(id, admin.adminId, b.reason, typeof b.note === 'string' ? b.note : null)
    const { orderNumber } = await orderRef(session.orderId)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Packing on hold for ${orderNumber}: ${session.holdReason}`, request })
    return NextResponse.json({ session })
  } catch (e) {
    return packingFail(e)
  }
}

// DELETE: release the hold back to the bench
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const session = await releaseSession(id, admin.adminId)
    const { orderNumber } = await orderRef(session.orderId)
    await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Packing hold released for ${orderNumber}`, request })
    return NextResponse.json({ session })
  } catch (e) {
    return packingFail(e)
  }
}
