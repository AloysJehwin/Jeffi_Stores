import { NextRequest, NextResponse } from 'next/server'
import { orderAddressSql } from '@jeffi/gst'
import { queryMany } from '@/lib/shared/db'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { generateBulkPackingSlipPDF, loadStoreSettings, PackingSlipOrder } from '@/lib/documents/packing-slip-pdf'
import { orderItemFactorSql, orderItemUnitSql } from '@/lib/orders/unit-conversion'
import { adminApi } from '@/lib/i18n/api-text'
import { localeColumns } from '@jeffi/i18n/documents'
import { storeDisposition } from '@/lib/documents/file-name'

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'packing_slips:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { order_ids } = await request.json()
  if (!Array.isArray(order_ids) || order_ids.length === 0) {
    return NextResponse.json({ error: await adminApi('orderIdsRequired') }, { status: 400 })
  }
  if (order_ids.length > 100) {
    return NextResponse.json({ error: 'Maximum 100 orders per bulk download' }, { status: 400 })
  }

  const [rows, store] = await Promise.all([
    queryMany(
      `SELECT o.id, o.order_number, o.created_at, o.customer_name, o.customer_phone,
              o.total_amount, o.discount_amount, o.shipping_amount,
              o.taxable_amount, o.cgst_amount, o.sgst_amount, o.igst_amount, o.is_igst,
              (SELECT COUNT(*) FROM order_items d WHERE d.order_id = o.id AND d.is_digital)::int AS digital_item_count,
              ${localeColumns('users.id = o.user_id')},
              ${orderAddressSql('o')} AS shipping_address,
              json_agg(json_build_object(
                'product_name', COALESCE(oi.product_name, p.name, 'Product'),
                'variant_name', oi.variant_name,
                'quantity', oi.quantity,
                'buy_mode', oi.buy_mode,
                'buy_unit', oi.buy_unit,
                'sell_unit', ${orderItemUnitSql()},
                'sell_unit_factor', ${orderItemFactorSql()},
                'unit_price', oi.unit_price,
                'total_price', oi.total_price,
                'mrp', oi.mrp,
                'discount_amount', oi.discount_amount,
                'hsn_code', COALESCE(oi.hsn_code, p.hsn_code),
                'gst_rate', COALESCE(oi.gst_rate, p.gst_percentage, 0),
                'taxable_amount', oi.taxable_amount,
                'cgst_amount', oi.cgst_amount,
                'sgst_amount', oi.sgst_amount,
                'igst_amount', oi.igst_amount,
                'image_url', pi.thumbnail_url
              ) ORDER BY oi.created_at, oi.id) AS items
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.is_digital IS NOT TRUE
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN product_images pi ON pi.product_id = p.id AND pi.is_primary = true
       WHERE o.id = ANY($1::uuid[])
       GROUP BY o.id
       ORDER BY o.created_at DESC`,
      [order_ids]
    ),
    loadStoreSettings(),
  ])

  if (!rows || rows.length === 0) {
    return NextResponse.json({ error: await adminApi('noOrdersFound') }, { status: 404 })
  }

  // Digital lines are excluded above; an all-digital order then has nothing to pack.
  const orders: PackingSlipOrder[] = rows
    .map((o: any) => ({ ...o, items: (o.items || []).filter(Boolean) }))
    .filter((o: any) => !(o.items.length === 0 && o.digital_item_count > 0))
  if (orders.length === 0) return NextResponse.json({ error: 'No orders with items to pack' }, { status: 404 })

  try {
    const pdfBuffer = await generateBulkPackingSlipPDF(orders, store)
    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': await storeDisposition('packing_slip', { title: 'Packing-slips' }),
        'Content-Length': String(pdfBuffer.length),
      },
    })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to generate PDF' }, { status: 500 })
  }
}
