import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { catalogMeta } from '@/lib/dashboards/catalog'
import { hasScope } from '@/lib/auth/scopes'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// The measures and dimensions the caller may put on a widget: each measure's own scope decides.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, null) // gate: catalogMeta filters by each measure's scope
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({
    catalog: catalogMeta(admin.role, admin.scopes, (await getStoreRegion()).isIndia),
    canShare: hasScope(admin.role, admin.scopes, 'dashboard:write'),
    canPublish: hasScope(admin.role, admin.scopes, 'page_defaults:write'),
  })
}
