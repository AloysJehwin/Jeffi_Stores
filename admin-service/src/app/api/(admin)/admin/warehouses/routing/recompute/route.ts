import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ recomputed: await recomputeOpenOrders() })
  } catch (err) {
    console.error('[warehouses recompute]', err)
    return NextResponse.json({ error: 'Failed to recompute suggestions' }, { status: 500 })
  }
}
