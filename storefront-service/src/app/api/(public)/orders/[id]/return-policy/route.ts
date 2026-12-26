import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { authenticateUser } from '@/lib/auth/jwt'
import { queryOne, queryMany } from '@/lib/shared/db'
import { getOrderItemsPolicy } from '@/lib/catalog/return-policy'
import { getTranslations } from 'next-intl/server'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const order = await queryOne<{
      id: string
      status: string
      delivered_at: Date | null
      updated_at: Date | null
    }>(
      `SELECT id, status, delivered_at, updated_at
       FROM orders
       WHERE id = $1 AND ${ownOrderSql('orders', '$2', false)}`,
      [id, authUser.userId]
    )

    if (!order) return NextResponse.json({ error: t('errors.orders.notFound') }, { status: 404 })

    // Digital lines are never returnable, so they drop out of the eligibility set entirely.
    const digital = await queryMany<{ product_id: string }>(
      `SELECT product_id::text FROM order_items WHERE order_id = $1 AND is_digital = TRUE`,
      [id]
    )
    const digitalIds = new Set(digital.map(d => d.product_id))
    const allItems = await getOrderItemsPolicy(id)
    const items = allItems.filter(p => !digitalIds.has(p.product_id))

    const isDelivered = order.status === 'delivered'
    const deliveredAt = order.delivered_at || order.updated_at
    const now = new Date()

    const computeEligibility = (kind: 'refund' | 'replacement') => {
      if (!isDelivered) return { allowed: false, reason: t('errors.orders.policyNotDelivered') }
      if (items.length === 0)
        return {
          allowed: false,
          reason: allItems.length > 0 ? t('errors.orders.policyDigital') : t('errors.orders.noItems'),
        }
      const blocked = items.find(p => (kind === 'refund' ? !p.return_allowed : !p.replacement_allowed))
      if (blocked) {
        return {
          allowed: false,
          reason:
            kind === 'refund'
              ? t('errors.orders.policyReturnsRefused', { name: blocked.product_name })
              : t('errors.orders.policyReplacementsRefused', { name: blocked.product_name }),
        }
      }
      const effectiveWindow = Math.min(
        ...items.map(p => (kind === 'refund' ? p.return_window_days : p.replacement_window_days))
      )
      if (!deliveredAt) return { allowed: false, reason: t('errors.orders.policyNoDeliveryDate') }
      const cutoff = new Date(new Date(deliveredAt).getTime() + effectiveWindow * 24 * 60 * 60 * 1000)
      if (now > cutoff) {
        return {
          allowed: false,
          reason:
            kind === 'refund'
              ? t('errors.orders.policyReturnWindowOver', { days: effectiveWindow })
              : t('errors.orders.policyReplacementWindowOver', { days: effectiveWindow }),
          windowDays: effectiveWindow,
          windowExpiredAt: cutoff.toISOString(),
        }
      }
      return {
        allowed: true,
        windowDays: effectiveWindow,
        windowExpiresAt: cutoff.toISOString(),
      }
    }

    return NextResponse.json({
      items,
      refund: computeEligibility('refund'),
      replacement: computeEligibility('replacement'),
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || t('errors.orders.failed') }, { status: 500 })
  }
}
