import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getWarehouse, updateWarehouse, setWarehouseActive, removeWarehouse } from '@/lib/warehouses/warehouses'
import { warehousePatchSchema } from '@/lib/warehouses/schemas'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

// Same rules as /api/admin/warehouses/[id]: the open shelf follows the warehouse and the code locks once labels use it.
const patchSchema = warehousePatchSchema.pick({ name: true, code: true, address: true }).extend({ is_active: z.boolean().optional() })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'shelving:write'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = parseBody(patchSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const { is_active, ...fields } = parsed.data
    let r = Object.keys(fields).length ? await updateWarehouse(id, fields) : null
    if (is_active !== undefined && (!r || r.ok)) r = await setWarehouseActive(id, is_active)
    if (!r) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    recomputeOpenOrders().catch(() => {})
    return NextResponse.json({ warehouse: (await getWarehouse(id)) ?? r.warehouse })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(_request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'shelving:write'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const r = await removeWarehouse(id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
