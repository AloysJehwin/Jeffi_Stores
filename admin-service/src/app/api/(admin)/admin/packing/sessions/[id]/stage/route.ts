import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { stageSession } from '@/lib/packing/flow'
import { readJson } from '@/lib/packing/http'
import { orderRef } from '@/lib/packing/session-core'

export const dynamic = 'force-dynamic'

const STAGES = ['labelled', 'awaiting_pickup', 'handed_over']

// POST { stage: labelled|awaiting_pickup|handed_over }
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const b = await readJson(request)
    if (!STAGES.includes(b.stage)) return NextResponse.json({ error: 'stage must be labelled, awaiting_pickup or handed_over' }, { status: 400 })
    const session = await stageSession(id, admin.adminId, b.stage)
    if (b.stage === 'handed_over') {
      const { orderNumber } = await orderRef(session.orderId)
      await logAdminAudit({ adminId: admin.adminId, action: 'update', entityType: 'order', entityId: session.orderId, summary: `Handed over to the courier: ${orderNumber}`, request })
    }
    return NextResponse.json({ session })
  } catch (e) {
    return packingFail(e)
  }
}
