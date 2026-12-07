import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasPlanScope } from '@/lib/auth/plan-gate'
import { queryMany } from '@/lib/shared/db'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!(await hasPlanScope(admin.role, admin.scopes, 'inventory:read'))) {
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    }

    const onlyActive = request.nextUrl.searchParams.get('active') !== 'false'

    const suppliers = await queryMany<{ id: string; name: string; is_active: boolean }>(
      `SELECT id, name, is_active FROM suppliers
       ${onlyActive ? 'WHERE is_active = true' : ''}
       ORDER BY name`,
      []
    )

    return NextResponse.json(suppliers)
  } catch {
    return NextResponse.json({ error: await adminApi('internalServerError') }, { status: 500 })
  }
}
