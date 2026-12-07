import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { sendPaymentRetryEmail } from '@/lib/email'
import { askAboutOrder } from '@/lib/replies/ask'
import { marketplaceRefusal } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'orders:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const order = await queryOne<{
    id: string
    order_number: string
    customer_email: string
    customer_name: string
    payment_status: string
    total_amount: number
    created_at: string
    source: string | null
  }>(
    'SELECT id, order_number, customer_email, customer_name, payment_status, total_amount, created_at, source FROM orders WHERE id = $1',
    [id]
  )

  if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })

  const refused = marketplaceRefusal(order.source, 'customer_mail')
  if (refused) return NextResponse.json({ error: refused }, { status: 409 })

  if (order.payment_status !== 'failed' && order.payment_status !== 'unpaid') {
    return NextResponse.json({ error: 'Order payment status is not failed or unpaid' }, { status: 400 })
  }

  const ageHours = (Date.now() - new Date(order.created_at).getTime()) / 3600000
  if (ageHours > 24) {
    return NextResponse.json({ error: 'Order is older than 24 hours' }, { status: 400 })
  }

  const result = await askAboutOrder('payment_failed', order.id, () =>
    sendPaymentRetryEmail(order.customer_email, order.customer_name, order.order_number, Number(order.total_amount), order.id)
  )

  if (!result.success) {
    return NextResponse.json({ error: await adminApi('failedToSendEmail') }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
