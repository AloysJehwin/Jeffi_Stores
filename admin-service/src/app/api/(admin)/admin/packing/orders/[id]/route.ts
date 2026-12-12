import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { packingFail } from '@/lib/packing/http'
import { orderPackingSummary } from '@/lib/packing/summary'

export const dynamic = 'force-dynamic'

// GET /api/admin/packing/orders/[id]: the order view's packing card. Packers and order readers both see it.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { role, scopes } = admin
  const allowed = hasScope(role, scopes, 'packing:read') || hasScope(role, scopes, 'orders:read')
  if (!allowed) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  try {
    const { id } = await params
    return NextResponse.json(await orderPackingSummary(id))
  } catch (e) {
    return packingFail(e)
  }
}
