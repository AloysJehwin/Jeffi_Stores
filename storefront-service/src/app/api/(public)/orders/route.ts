import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { orderAddressSql } from '@jeffi/gst'
import { queryMany, queryCount } from '@/lib/shared/db'
import { soldUnitPriceSql } from '@/lib/orders/unit-price'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { fromPortal } from '@/lib/orders/order-owner'
import { getTranslations } from 'next-intl/server'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { localizeOrderGroups } from '@/lib/i18n/content/entities/catalog-read'

const PAGE_SIZE = 10

export async function GET(request: NextRequest) {
  const t = await getTranslations('account')
  try {
    const auth = await authenticateUser(request)
    if (!auth) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })
    const userId = auth.userId

    const { searchParams } = new URL(request.url)
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10))
    const limit = PAGE_SIZE
    const offset = (page - 1) * limit

    const mine = `WHERE ${ownOrderSql('o', '$1', fromPortal(auth, request))}`

    const [orders, total] = await Promise.all([
      queryMany(
        `
        SELECT
          o.id, o.order_number, o.created_at, o.status, o.payment_status, o.payment_mode,
          o.total_amount, o.subtotal, o.shipping_address_id,
          o.razorpay_qr_image_url, o.awb_number,
          CASE WHEN o.estimated_delivery_date IS NOT NULL
            THEN to_char(o.estimated_delivery_date, 'YYYY-MM-DD')
            ELSE NULL
          END AS estimated_delivery_date,
          ${orderAddressSql('o')} AS addresses,
          COALESCE(
            (SELECT json_agg(
              json_build_object(
                'id', oi.id, 'product_id', oi.product_id, 'product_name', oi.product_name, 'variant_name', oi.variant_name,
                'quantity', oi.quantity, 'unit_price', ${soldUnitPriceSql()}, 'total_price', oi.total_price,
                'buy_mode', oi.buy_mode, 'buy_unit', oi.buy_unit,
                'products', json_build_object(
                  'slug', pr.slug,
                  'extra_delivery_days', pr.extra_delivery_days,
                  'product_images', COALESCE(
                    (SELECT json_agg(json_build_object('thumbnail_url', COALESCE(pi.thumbnail_url, pi.image_url), 'is_primary', pi.is_primary))
                     FROM product_images pi WHERE pi.product_id = pr.id),
                    '[]'::json
                  )
                )
              ) ORDER BY oi.created_at, oi.id
            )
            FROM order_items oi
            LEFT JOIN products pr ON oi.product_id = pr.id
            WHERE oi.order_id = o.id),
            '[]'::json
          ) AS order_items
        FROM orders o
        ${mine}
        ORDER BY o.created_at DESC
        LIMIT $2 OFFSET $3
      `,
        [userId, limit, offset]
      ),
      queryCount(`SELECT COUNT(*) FROM orders o ${mine}`, [userId]),
    ])

    const locale = await contentLocaleForRequest(new URL(request.url).searchParams.get('locale'))
    const local = await localizeOrderGroups(orders, locale)
    return NextResponse.json({ orders: local, total, page, pageSize: PAGE_SIZE })
  } catch {
    return NextResponse.json({ error: t('errors.orders.internal') }, { status: 500 })
  }
}
