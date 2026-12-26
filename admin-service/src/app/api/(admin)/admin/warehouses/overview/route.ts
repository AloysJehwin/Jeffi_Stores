import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { storePeriod } from '@/lib/overview/store-period'
import { getWarehousesOverview } from '@/lib/warehouses/overview'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'warehouses:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  try {
    return NextResponse.json(await getWarehousesOverview(await storePeriod(sp.get('from'), sp.get('to'))))
  } catch (err) {
    console.error('[warehouses overview]', err)
    return NextResponse.json({ error: await adminApi('failedToLoadOverview') }, { status: 500 })
  }
}
