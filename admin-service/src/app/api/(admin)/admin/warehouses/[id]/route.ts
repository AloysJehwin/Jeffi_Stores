import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getWarehouse, updateWarehouse, setWarehouseActive, removeWarehouse } from '@/lib/warehouses/warehouses'
import { warehousePatchSchemaFor } from '@/lib/warehouses/schemas'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// The postcode and phone rules are the store country's.
const patchSchemaFor = (country: string) => warehousePatchSchemaFor(country).extend({ is_active: z.boolean().optional() })

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'warehouses:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    const warehouse = await getWarehouse(id)
    if (!warehouse) return NextResponse.json({ error: 'Warehouse not found' }, { status: 404 })
    return NextResponse.json({ warehouse })
  } catch (err) {
    console.error('[warehouse get]', err)
    return NextResponse.json({ error: 'Failed to load the warehouse' }, { status: 500 })
  }
}

/** Field edits, plus is_active to activate or deactivate. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const parsed = parseBody(patchSchemaFor(region.country), await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const { is_active, ...fields } = parsed.data
    let r = Object.keys(fields).length ? await updateWarehouse(id, fields) : null
    if (is_active !== undefined && (!r || r.ok)) r = await setWarehouseActive(id, is_active)
    if (!r) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    recomputeOpenOrders().catch(() => {})
    return NextResponse.json({ warehouse: (await getWarehouse(id)) ?? r.warehouse })
  } catch (err) {
    console.error('[warehouse update]', err)
    return NextResponse.json({ error: 'Failed to update the warehouse' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    const r = await removeWarehouse(id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[warehouse delete]', err)
    return NextResponse.json({ error: 'Failed to remove the warehouse' }, { status: 500 })
  }
}
