import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { defaultWarehouseId, pickList } from '@/lib/packing/queue'

export const dynamic = 'force-dynamic'

// GET /api/admin/packing/pick-list?warehouseId=: the queue's units grouped by shelf bin
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    const warehouseId = request.nextUrl.searchParams.get('warehouseId') || (await defaultWarehouseId())
    return NextResponse.json({ bins: warehouseId ? await pickList(warehouseId) : [] })
  } catch (e) {
    return packingFail(e)
  }
}
