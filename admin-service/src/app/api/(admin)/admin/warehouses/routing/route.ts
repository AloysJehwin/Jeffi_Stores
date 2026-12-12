import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { loadRoutingSettings, saveRoutingSettings } from '@/lib/warehouses/routing-settings'
import { routingSettingsSchema } from '@/lib/warehouses/schemas'
import { listMismatches } from '@/lib/warehouses/routing'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:read')
  if (admin instanceof NextResponse) return admin
  try {
    const [settings, mismatches] = await Promise.all([loadRoutingSettings(), listMismatches()])
    return NextResponse.json({ settings, mismatches })
  } catch (err) {
    console.error('[warehouses routing]', err)
    return NextResponse.json({ error: 'Failed to load routing settings' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:write')
  if (admin instanceof NextResponse) return admin
  const parsed = parseBody(routingSettingsSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ settings: await saveRoutingSettings(parsed.data) })
  } catch (err) {
    console.error('[warehouses routing save]', err)
    return NextResponse.json({ error: 'Failed to save routing settings' }, { status: 500 })
  }
}
