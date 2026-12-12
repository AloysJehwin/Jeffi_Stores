import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { readJson } from '@/lib/packing/http'
import { recordEvent } from '@/lib/packing/events'

export const dynamic = 'force-dynamic'

// POST /api/admin/packing/sessions/[id]/events { kind, orderItemId?, code?, quantity?, payload? }
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const b = await readJson(request)
    if (typeof b.kind !== 'string') return NextResponse.json({ error: 'kind required' }, { status: 400 })
    const event = await recordEvent(id, admin.adminId, {
      kind: b.kind as any,
      orderItemId: typeof b.orderItemId === 'string' ? b.orderItemId : null,
      code: typeof b.code === 'string' ? b.code : null,
      quantity: b.quantity == null ? undefined : Number(b.quantity),
      payload: b.payload && typeof b.payload === 'object' ? b.payload : null,
    })
    return NextResponse.json({ event }, { status: 201 })
  } catch (e) {
    return packingFail(e)
  }
}
