import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { assignWarehouse, assignSuggested } from '@/lib/warehouses/routing'
import { parseBody, zUuid } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

const schema = z
  .object({ orderIds: z.array(zUuid).min(1).max(500), warehouseId: zUuid.optional(), suggested: z.boolean().optional() })
  .refine(v => !!v.warehouseId !== !!v.suggested, { message: 'Give a warehouseId or suggested, not both' })

/** Bulk assign from the orders list: to one warehouse, or each order to its own suggestion. */
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const parsed = parseBody(schema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const { orderIds, warehouseId } = parsed.data
    const counts = warehouseId ? await assignWarehouse(orderIds, warehouseId) : await assignSuggested(orderIds)
    return NextResponse.json(counts)
  } catch (err) {
    console.error('[warehouses assign]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to assign' }, { status: 500 })
  }
}
