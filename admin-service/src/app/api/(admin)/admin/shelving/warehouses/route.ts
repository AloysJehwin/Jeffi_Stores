import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listWarehouses } from '@/lib/catalog/shelf'
import { createWarehouse } from '@/lib/warehouses/warehouses'
import { warehouseSchema } from '@/lib/warehouses/schemas'
import { recomputeOpenOrders } from '@/lib/warehouses/routing'
import { parseBody } from '@/lib/shared/validate'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'shelving:read'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const warehouses = await listWarehouses()
    return NextResponse.json({ warehouses })
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}

// The same warehouse the Warehouses section makes, with its open shelf; here the code is required and exact.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'shelving:write'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const body = await request.json().catch(() => ({}))
    if (!body?.name?.trim()) return NextResponse.json({ error: await adminApi('nameRequired') }, { status: 400 })
    if (!body?.code?.trim()) return NextResponse.json({ error: await adminApi('codeRequired') }, { status: 400 })

    const parsed = parseBody(warehouseSchema, { name: body.name, code: body.code, address: body.address || null })
    if (!parsed.ok) return parsed.response

    const r = await createWarehouse(parsed.data, { exactCode: true })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    recomputeOpenOrders().catch(() => {})
    return NextResponse.json({ warehouse: r.warehouse }, { status: 201 })
  } catch (e: any) {
    if (e.code === '23505') return NextResponse.json({ error: 'Warehouse code already exists' }, { status: 409 })
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
