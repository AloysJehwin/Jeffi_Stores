import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { cancelPickup, reschedulePickup } from '@/lib/warehouses/pickups'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const schema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'), slot: z.string().regex(/^\d{2}:\d{2}$/).nullish() })

async function gate(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:write') && !hasScope(admin.role, admin.scopes, 'delhivery:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return null
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const denied = await gate(request)
  if (denied) return denied
  const { id } = await params
  const parsed = parseBody(schema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const r = await reschedulePickup(id, parsed.data)
    if (!r.ok) return NextResponse.json({ error: r.error, details: r.details }, { status: r.status })
    return NextResponse.json(r)
  } catch (err) {
    console.error('[warehouse pickup reschedule]', err)
    return NextResponse.json({ error: 'Failed to reschedule the pickup' }, { status: 500 })
  }
}

/** Local cancel: the provider has no cancel API. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const denied = await gate(request)
  if (denied) return denied
  const { id } = await params
  try {
    const r = await cancelPickup(id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[warehouse pickup cancel]', err)
    return NextResponse.json({ error: 'Failed to cancel the pickup' }, { status: 500 })
  }
}
