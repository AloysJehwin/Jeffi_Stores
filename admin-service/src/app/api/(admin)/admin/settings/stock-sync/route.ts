import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { countProductsWithoutStockSync, enableStockSyncForAllProducts } from '@/lib/orders/inventory'
import { countRestorableStockSync, restoreForcedStockSync } from '@/lib/catalog/stock-controls'
import { stockFollowsInventory } from '@/lib/orders/placement'

export const dynamic = 'force-dynamic'

// Stock sync for every product (Site Controls › Orders): GET = how many physical products still have it off and how
// many a forced sync can be undone for; POST = switch it on for all of them; DELETE = restore what that changed.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const [withoutSync, restorable] = await Promise.all([countProductsWithoutStockSync(), countRestorableStockSync()])
  return NextResponse.json({ withoutSync, restorable })
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  return NextResponse.json(await enableStockSyncForAllProducts(admin))
}

export async function DELETE(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  if (await stockFollowsInventory()) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.controls.bulk.syncRequired') }, { status: 409 })
  }
  return NextResponse.json(await restoreForcedStockSync(admin))
}
