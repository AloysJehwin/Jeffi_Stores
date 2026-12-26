import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { agreeForCustomer } from '@/lib/orders/adjustment-decision'
import { logAdminAudit } from '@/lib/shared/admin-audit'

export const dynamic = 'force-dynamic'

// POST — the customer agreed to the change outside the order page (by phone, in a reply): apply it for them.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; adjId: string }> }) {
  const { id: orderId, adjId } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const r = await agreeForCustomer(adjId, orderId, admin.adminId)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  const order = await queryOne<{ order_number: string }>(`SELECT order_number FROM orders WHERE id = $1`, [orderId])
  await logAdminAudit({
    adminId: admin.adminId,
    action: 'approve',
    entityType: 'order',
    entityId: orderId,
    summary: `The customer agreed to the changes to order ${order?.order_number ?? ''}`,
    i18n: { key: 'orderChangeAgreed', params: { number: order?.order_number ?? '' } },
    metadata: { adjustmentId: adjId, settlement: r.settlement },
    request,
  })
  return NextResponse.json({ ok: true, settlement: r.settlement })
}
