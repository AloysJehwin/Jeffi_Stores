import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { normalizeQuery } from '@jeffi/list-filters'
import { PRODUCTS_ENTITY } from '@/lib/filters/entities/products'
import { requireAdminScope } from '@/lib/auth/jwt'
import { bulkAssign, listAssignments, resolveRefs, unassign } from '@/lib/warehouses/assignments'
import { parseBody, zUuid } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

const assignSchema = z.object({
  warehouseId: zUuid,
  refs: z.array(z.string().max(80)).max(200).optional(),
  grains: z.array(z.object({ productId: zUuid, variantId: zUuid.nullish(), subVariantId: zUuid.nullish() })).max(200).optional(),
  primary: z.boolean().optional(),
  stock: z.number().int().min(0).nullish(),
})
const unassignSchema = z.object({ ids: z.array(zUuid).min(1).max(500) })

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  try {
    return NextResponse.json(
      await listAssignments({
        search: sp.get('q') ?? undefined,
        filters: normalizeQuery(PRODUCTS_ENTITY, sp),
        warehouseId: sp.get('warehouseId'),
        unassigned: sp.get('unassigned') === '1',
        page: Number(sp.get('page')) || 1,
        pageSize: Number(sp.get('pageSize')) || 25,
      })
    )
  } catch (err) {
    console.error('[warehouse products]', err)
    return NextResponse.json({ error: 'Failed to load the assignments' }, { status: 500 })
  }
}

/** Assign products (picker refs or explicit grains) to a warehouse. */
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const parsed = parseBody(assignSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const { warehouseId, refs, grains, primary, stock } = parsed.data
    const all = [...(grains ?? []), ...(await resolveRefs(refs ?? []))]
    if (!all.length) return NextResponse.json({ error: 'No products selected' }, { status: 400 })
    return NextResponse.json({ assigned: await bulkAssign(all, warehouseId, { primary, stock }) })
  } catch (err) {
    console.error('[warehouse assign products]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to assign' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const parsed = parseBody(unassignSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ removed: await unassign(parsed.data.ids) })
  } catch (err) {
    console.error('[warehouse unassign]', err)
    return NextResponse.json({ error: 'Failed to unassign' }, { status: 500 })
  }
}
