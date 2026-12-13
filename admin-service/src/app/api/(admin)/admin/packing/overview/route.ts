import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { defaultWarehouseId, packQueue } from '@/lib/packing/queue'
import { holdList } from '@/lib/packing/holds'
import { dispatchBoard } from '@/lib/packing/dispatch'

export const dynamic = 'force-dynamic'

// GET /api/admin/packing/overview?warehouseId=: the station at a glance (counts plus the oldest waiting and held rows)
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    const warehouseId = request.nextUrl.searchParams.get('warehouseId') || (await defaultWarehouseId())
    if (!warehouseId) return NextResponse.json({ warehouseId: null, counts: { toPack: 0, onHold: 0, packed: 0, awaitingPickup: 0, handedOver: 0, cod: 0 }, queue: [], holds: [] })
    const [queue, holds, board] = await Promise.all([packQueue(warehouseId), holdList(warehouseId), dispatchBoard(warehouseId)])
    const at = (s: string) => board.filter(r => r.stage === s).length
    return NextResponse.json({
      warehouseId,
      counts: {
        toPack: queue.length,
        onHold: holds.length,
        packed: at('packed') + at('labelled'),
        awaitingPickup: at('awaiting_pickup'),
        handedOver: at('handed_over'),
        cod: queue.filter(q => q.isCod).length,
      },
      queue: queue.slice(0, 5),
      holds: holds.slice(0, 5),
    })
  } catch (e) {
    return packingFail(e)
  }
}
