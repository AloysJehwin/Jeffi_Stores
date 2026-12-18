import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getPriceHistory } from '@/lib/catalog/price-history'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// The product's 30-day price history and the prior price shoppers see next to a discount (rule 4(13)).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'products:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const data = await getPriceHistory(id)
  if (!data) return NextResponse.json({ error: await adminApi('productNotFound') }, { status: 404 })
  return NextResponse.json(data)
}
