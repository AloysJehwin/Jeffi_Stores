import { NextRequest, NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { adminApi } from '@/lib/i18n/api-text'

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const q = request.nextUrl.searchParams.get('q')?.trim()
  if (!q) return NextResponse.json({ error: 'q is required' }, { status: 400 })

  const order = await queryOne(
    'SELECT id, order_number, status, payment_status, customer_name, awb_number FROM orders WHERE order_number IN ($1::varchar, upper($1::varchar)) LIMIT 1',
    [q]
  )

  if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })

  return NextResponse.json({ order })
}
