import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { readJson } from '@/lib/packing/http'
import { openSession } from '@/lib/packing/sessions'

export const dynamic = 'force-dynamic'

// POST /api/admin/packing/sessions { orderId, warehouseId? }: opens the order on the bench, or resumes it
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const body = await readJson(request)
    if (typeof body.orderId !== 'string' || !body.orderId) return NextResponse.json({ error: 'orderId required' }, { status: 400 })
    const { session, created } = await openSession(body.orderId, admin.adminId, typeof body.warehouseId === 'string' ? body.warehouseId : null)
    return NextResponse.json({ session }, { status: created ? 201 : 200 })
  } catch (e) {
    return packingFail(e)
  }
}
