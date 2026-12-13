import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { updateAssignment } from '@/lib/warehouses/assignments'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

const schema = z.object({ stock_quantity: z.number().int().min(0).nullable().optional(), is_primary: z.boolean().optional() })

/** Stock held at the warehouse for one assignment, or whether it is the primary one. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const parsed = parseBody(schema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    if (!(await updateAssignment(id, parsed.data))) return NextResponse.json({ error: 'Assignment not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[warehouse assignment update]', err)
    return NextResponse.json({ error: 'Failed to update the assignment' }, { status: 500 })
  }
}
