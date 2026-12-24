import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listWarehouses, createWarehouse } from '@/lib/warehouses/warehouses'
import { warehouseSchemaFor } from '@/lib/warehouses/schemas'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

// The Delhivery page reads this list for its pickup-address select, so delhivery:read opens it too.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:read') && !hasScope(admin.role, admin.scopes, 'delhivery:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  try {
    return NextResponse.json({ warehouses: await listWarehouses({ activeOnly: request.nextUrl.searchParams.get('active') === '1' }) })
  } catch (err) {
    console.error('[warehouses list]', err)
    return NextResponse.json({ error: 'Failed to load warehouses' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  // The postcode and phone rules are the store country's.
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const parsed = parseBody(warehouseSchemaFor(region.country), await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const r = await createWarehouse(parsed.data)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    recomputeOpenOrders().catch(() => {})
    return NextResponse.json({ warehouse: r.warehouse }, { status: 201 })
  } catch (err) {
    console.error('[warehouses create]', err)
    return NextResponse.json({ error: 'Failed to create the warehouse' }, { status: 500 })
  }
}
