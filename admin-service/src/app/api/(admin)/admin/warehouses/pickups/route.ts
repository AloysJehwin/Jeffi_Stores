import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { eligibleOrders, listPickups, requestPickup } from '@/lib/warehouses/pickups'
import { parseBody, zUuid } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({
  warehouseId: zUuid,
  orderIds: z.array(zUuid).min(1).max(200),
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  slot: z.string().regex(/^\d{2}:\d{2}$/).nullish(),
  packageCount: z.number().int().min(1).max(1000).nullish(),
})

/** Pickup requests for a warehouse and the orders still waiting for one (?warehouseId=). */
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:read') && !hasScope(admin.role, admin.scopes, 'delhivery:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const warehouseId = request.nextUrl.searchParams.get('warehouseId')
  if (warehouseId && !zUuid.safeParse(warehouseId).success) return NextResponse.json({ error: 'Invalid warehouseId' }, { status: 400 })
  try {
    const [pickups, orders] = await Promise.all([listPickups(warehouseId), warehouseId ? eligibleOrders(warehouseId) : Promise.resolve([])])
    return NextResponse.json({ pickups, orders })
  } catch (err) {
    console.error('[warehouses pickups]', err)
    return NextResponse.json({ error: 'Failed to load pickups' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:write') && !hasScope(admin.role, admin.scopes, 'delhivery:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const parsed = parseBody(schema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const r = await requestPickup(parsed.data)
    if (!r.ok) return NextResponse.json({ error: r.error, details: r.details }, { status: r.status })
    return NextResponse.json(r)
  } catch (err) {
    console.error('[warehouses pickup request]', err)
    return NextResponse.json({ error: 'Failed to request the pickup' }, { status: 500 })
  }
}
