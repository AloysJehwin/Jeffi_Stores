import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listWarehouses, createWarehouse, getOrCreateOpenShelf } from '@/lib/catalog/shelf'
import { z } from 'zod'
import { parseBody, zNonEmpty } from '@/lib/shared/validate'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const postSchema = z.object({
  name: zNonEmpty,
  address: z.string().nullish(),
})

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

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'shelving:write'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const { name, code, address } = await request.json()
    if (!name?.trim()) return NextResponse.json({ error: await adminApi('nameRequired') }, { status: 400 })
    if (!code?.trim()) return NextResponse.json({ error: await adminApi('codeRequired') }, { status: 400 })

    const parsed = parseBody(postSchema, { name, address })
    if (!parsed.ok) return parsed.response

    const warehouse = await createWarehouse(name.trim(), code.trim(), address?.trim() || null)
    await getOrCreateOpenShelf(warehouse.id, warehouse.code)
    return NextResponse.json({ warehouse }, { status: 201 })
  } catch (e: any) {
    if (e.message?.includes('unique') || e.code === '23505') {
      return NextResponse.json({ error: 'Warehouse code already exists' }, { status: 409 })
    }
    return NextResponse.json({ error: e.message }, { status: 500 })
  }
}
