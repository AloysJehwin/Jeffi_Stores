import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { splitShipment, unsplit } from '@/lib/warehouses/routing'
import { getOrderRouting } from '@/lib/warehouses/order-routing'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    const r = await splitShipment(id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 409 })
    return NextResponse.json({ moved: r.moved, routing: await getOrderRouting(id) })
  } catch (err) {
    console.error('[warehouse split]', err)
    return NextResponse.json({ error: 'Failed to split the shipment' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    return NextResponse.json({ cleared: await unsplit(id), routing: await getOrderRouting(id) })
  } catch (err) {
    console.error('[warehouse unsplit]', err)
    return NextResponse.json({ error: 'Failed to undo the split' }, { status: 500 })
  }
}
