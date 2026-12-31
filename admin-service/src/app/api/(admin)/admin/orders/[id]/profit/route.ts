import { NextRequest, NextResponse } from 'next/server'
import { isRecordId } from '@/lib/admin/record-id'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { withoutSuppliers } from '@/lib/orders/profit'
import { loadOrderProfit } from '@/lib/orders/profit-queries'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

/** What the order earned. Suppliers and receipts only for who may open the suppliers' pages. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, ['orders:read', 'financial:read'])
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const profit = isRecordId(id) ? await loadOrderProfit(id) : null
  if (!profit) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
  const suppliers = hasScope(admin.role, admin.scopes, 'inventory:read')
  return NextResponse.json({
    profit: suppliers ? profit : withoutSuppliers(profit),
    canEditProducts: hasScope(admin.role, admin.scopes, 'products:write'),
  })
}
