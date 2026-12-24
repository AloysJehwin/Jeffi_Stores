import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { createOrderUpiQr, UpiQrCurrencyError } from '@/lib/payments/upi-qr'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'quotations:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const { orderId, amountPaise, description } = await request.json()
    if (!orderId || !amountPaise) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.razorpay.orderAndAmountRequired') }, { status: 400 })
    }

    const order = await queryOne<{ id: string; order_number: string; currency: string | null }>(
      'SELECT id, order_number, currency FROM orders WHERE id = $1',
      [orderId]
    )
    if (!order) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.razorpay.orderNotFound') }, { status: 404 })
    }

    const { qrId, qrImageUrl } = await createOrderUpiQr({
      order,
      amountPaise,
      name: description || 'Invoice Payment',
      description: description || `${await currentBrandNameAsync()} Invoice`,
    })
    return NextResponse.json({ qrId, qrImageUrl })
  } catch (err: any) {
    if (err instanceof UpiQrCurrencyError) return NextResponse.json({ error: err.message }, { status: err.status })
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}
