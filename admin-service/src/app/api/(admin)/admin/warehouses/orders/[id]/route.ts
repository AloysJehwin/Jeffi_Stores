import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { assignWarehouse, assignSuggested } from '@/lib/warehouses/routing'
import { getOrderRouting } from '@/lib/warehouses/order-routing'
import { loadRoutingSettings } from '@/lib/warehouses/routing-settings'
import { parseBody, zUuid } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const schema = z
  .object({ warehouseId: zUuid.optional(), suggested: z.boolean().optional() })
  .refine(v => !!v.warehouseId !== !!v.suggested, { message: 'Give a warehouseId or suggested, not both' })

/** The order's routing: assigned, suggested and per line who holds it. canWrite tells the card whether to show actions. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:read')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const { id } = await params
  try {
    const routing = await getOrderRouting(id)
    if (!routing) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    const settings = await loadRoutingSettings()
    return NextResponse.json({ routing, allowSplit: settings.allowSplit, canWrite: hasScope(admin.role, admin.scopes, 'warehouses:write') })
  } catch (err) {
    console.error('[warehouse order routing]', err)
    return NextResponse.json({ error: 'Failed to load the routing' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const { id } = await params
  const parsed = parseBody(schema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const counts = parsed.data.warehouseId ? await assignWarehouse([id], parsed.data.warehouseId) : await assignSuggested([id])
    if (!counts.assigned) return NextResponse.json({ error: 'The order could not be reassigned (already shipped or no change)' }, { status: 409 })
    return NextResponse.json({ routing: await getOrderRouting(id) })
  } catch (err) {
    console.error('[warehouse order reassign]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to reassign' }, { status: 500 })
  }
}
