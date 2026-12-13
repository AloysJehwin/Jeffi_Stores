import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { defaultWarehouseId, packQueue } from '@/lib/packing/queue'

export const dynamic = 'force-dynamic'

// GET /api/admin/packing/queue?warehouseId=
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    const warehouseId = request.nextUrl.searchParams.get('warehouseId') || (await defaultWarehouseId())
    if (!warehouseId) return NextResponse.json({ queue: [] })
    return NextResponse.json({ warehouseId, queue: await packQueue(warehouseId) })
  } catch (e) {
    return packingFail(e)
  }
}
