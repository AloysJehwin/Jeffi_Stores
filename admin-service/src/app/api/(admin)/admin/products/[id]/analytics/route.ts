import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getProductAnalyticsData } from '@/lib/shared/admin-product-analytics'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// ?days= 1 to 365, today included; ?item= the option whose prices are followed. Profit only for who may see finance, stock for who may see it.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const asked = parseInt(req.nextUrl.searchParams.get('days') || '30')
  const days = Math.min(Math.max(Number.isNaN(asked) ? 30 : asked, 1), 365)
  const see = { money: hasScope(admin.role, admin.scopes, 'financial:read'), stock: hasScope(admin.role, admin.scopes, 'inventory:read') }
  const data = await getProductAnalyticsData(id, days, see, req.nextUrl.searchParams.get('item'))
  if (!data) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 404 })
  return NextResponse.json(data)
}
