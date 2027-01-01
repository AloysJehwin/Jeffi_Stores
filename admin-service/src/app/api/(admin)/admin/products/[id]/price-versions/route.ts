import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getPriceVersions } from '@/lib/catalog/price-versions'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Every version of the product's prices. ?item= 'product', a variant's or a sub-variant's id. Suppliers' prices only for who may see purchasing.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const data = await getPriceVersions(id, { item: req.nextUrl.searchParams.get('item'), suppliers: hasScope(admin.role, admin.scopes, 'inventory:read') })
  if (!data) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 404 })
  return NextResponse.json(data)
}
