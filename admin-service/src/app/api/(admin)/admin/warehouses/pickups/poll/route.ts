import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { pollPickupStatuses } from '@/lib/warehouses/pickups'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'warehouses:write') && !hasScope(admin.role, admin.scopes, 'delhivery:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  try {
    return NextResponse.json(await pollPickupStatuses())
  } catch (err) {
    console.error('[warehouses pickups poll]', err)
    return NextResponse.json({ error: 'Failed to refresh pickup statuses' }, { status: 500 })
  }
}
