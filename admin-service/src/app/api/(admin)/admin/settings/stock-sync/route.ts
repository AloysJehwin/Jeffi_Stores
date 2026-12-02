import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { countProductsWithoutStockSync, enableStockSyncForAllProducts } from '@/lib/orders/inventory'

export const dynamic = 'force-dynamic'

// Stock sync for every product (Site Controls › Orders): GET = how many physical products still have it off;
// POST = switch it on for all of them, so each one's storefront stock status follows its units.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'settings:read')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return NextResponse.json({ withoutSync: await countProductsWithoutStockSync() })
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return NextResponse.json(await enableStockSyncForAllProducts())
}
