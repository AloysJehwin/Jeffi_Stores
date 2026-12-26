import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { theirInvoiceSql } from '../../lib/marketplace-guard'
import { queryOne, queryMany, presignStoredUrl } from '@jeffi/tenancy'
import { orderAddressJoinSql } from '@jeffi/gst'
import { buyerTaxId } from '@jeffi/list-filters'
import { lineUnitJoinSql } from '../../lib/selling-unit'


export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const order = await queryOne<any>(
      `SELECT
        o.id, o.order_number, o.invoice_number, o.invoice_date, o.created_at, o.updated_at,
        o.customer_name, o.customer_phone, o.customer_email,
        ${buyerTaxId('o')} AS buyer_gstin, o.is_igst,
        o.subtotal, o.tax_amount, o.taxable_amount,
        o.cgst_amount, o.sgst_amount, o.igst_amount, o.tax_lines, o.prices_include_tax,
        o.total_amount, o.discount_amount, o.business_discount_amount, o.shipping_amount, o.cod_fee_amount, o.addons_amount,
        o.payment_status, o.payment_mode, o.status, o.source, o.notes,
        COALESCE(NULLIF(o.tracking_number, ''), o.awb_number) AS tracking_number,
        COALESCE(CASE WHEN o.shipping_provider = 'manual' THEN o.courier_name END, o.shipping_method) AS shipping_method, o.shipped_at,
        o.irn, o.irn_status, o.eway_bill_no, o.draft_of_id,
        (SELECT json_build_object('id', a.id, 'invoice_number', a.invoice_number, 'invoice_date', a.invoice_date)
           FROM orders a WHERE a.id = o.draft_of_id) AS amends,
        o.razorpay_qr_id, o.razorpay_qr_image_url, o.needs_delivery,
        a.full_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.country, a.country_code, a.phone AS address_phone,
        inv.pdf_url,
        ${theirInvoiceSql('o')} AS ajio_invoice
      FROM orders o
      ${orderAddressJoinSql('a', 'o')}
      LEFT JOIN invoices inv ON inv.order_id = o.id
      WHERE o.id = $1`,
      [id]
    )

    if (!order) {
      const cashSale = await queryOne<{ id: string }>(`SELECT id FROM cash_sales WHERE id = $1`, [id])
      if (cashSale) return NextResponse.json({ redirect: `/admin/cash-sale/${cashSale.id}` }, { status: 200 })
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    }

    const items = await queryMany<any>(
      `SELECT oi.product_id, oi.product_name, oi.product_sku, oi.variant_name, oi.sub_variant_name, oi.hsn_code, oi.gst_rate,
              oi.quantity, oi.unit_price, oi.mrp, oi.total_price, oi.discount_amount, oi.discount_pct, oi.sold_unit_factor,
              oi.taxable_amount, oi.cgst_amount, oi.sgst_amount, oi.igst_amount, oi.tax_amount,
              oi.buy_unit, oi.buy_mode,
              su.factor AS sell_unit_factor, su.dimension AS sell_unit_dimension
       FROM order_items oi
       ${lineUnitJoinSql('su', 'oi', ['oi.buy_unit'])}
       WHERE oi.order_id = $1 ORDER BY oi.created_at, oi.id`,
      [id]
    )

    if (order.pdf_url) order.pdf_url = await presignStoredUrl(order.pdf_url)
    return NextResponse.json({ order, items: items || [] })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
