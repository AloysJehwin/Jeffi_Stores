import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { setDefaultWarehouse } from '@/lib/warehouses/warehouses'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    const r = await setDefaultWarehouse(id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    recomputeOpenOrders().catch(() => {})
    return NextResponse.json({ warehouse: r.warehouse })
  } catch (err) {
    console.error('[warehouses default]', err)
    return NextResponse.json({ error: 'Failed to set the default' }, { status: 500 })
  }
}
