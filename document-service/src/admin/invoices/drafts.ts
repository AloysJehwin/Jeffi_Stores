import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryMany, withTransaction } from '@jeffi/tenancy'
import { TYPED_ORDER_ACCOUNT } from '@jeffi/api-contracts'
import { isInterStateSupply, taxOrderRows, typedCountry, writeOrderBilling } from '@jeffi/gst'
import { roundStoreMoney } from '../../lib/doc-region'
import { getBusinessValues, getFeatureFlags } from '../../lib/site-controls'
import { parseBody } from '../../lib/validate'
import { billingOf, customerOf, draftInvoiceSchema, priceInvoiceLines } from '../../lib/invoice-line-items'
import { lockBadges, lockNewDraft } from '../../lib/draft-locks'
import { lineUnitJoinSql } from '../../lib/selling-unit'
import { addressCountry, getStoreRegion } from '../../lib/store-region'


export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    // For each draft, count how many of its line items are short on stock.
    // A line is "short" when the chosen sub_variant / variant / product has
    // less inventory than the requested qty. Each line-item is checked at the
    // most specific level it targets (sub_variant > variant > product).
    const rows = await queryMany<any>(
      `WITH item_stock AS (
         SELECT
           oi.order_id,
           oi.product_name,
           oi.variant_name,
           oi.buy_unit,
           oi.quantity::numeric                                     AS raw_qty,
           -- Factor of buy_unit, else sold_unit, else the default, in the line's set in force;
           -- sold_unit_factor only when the line has no units.
           (oi.quantity::numeric * COALESCE(
             CASE WHEN su.unit IS NULL THEN NULL WHEN su.dimension = 'count' THEN su.factor ELSE 1 END,
             oi.sold_unit_factor, 1
           ))                                                      AS req_qty,
           -- Target the most-specific stock level; do NOT fall through to a broader
           -- level — a sub-variant with 0 stock must not inherit variant/product stock.
           -- For perishable products, add batch quantity_remaining to inventory_quantity.
           CASE
             WHEN oi.sub_variant_id IS NOT NULL THEN COALESCE(psv.inventory_quantity, 0)
               + CASE WHEN p.perishable AND NOT p.serialized THEN COALESCE((SELECT SUM(pb.quantity_remaining) FROM product_batches pb WHERE pb.product_id = oi.product_id AND pb.variant_id = oi.variant_id AND pb.sub_variant_id = oi.sub_variant_id AND pb.quantity_remaining > 0), 0) ELSE 0 END
             WHEN oi.variant_id IS NOT NULL THEN COALESCE(pv.inventory_quantity, 0)
               + CASE WHEN p.perishable AND NOT p.serialized THEN COALESCE((SELECT SUM(pb.quantity_remaining) FROM product_batches pb WHERE pb.product_id = oi.product_id AND pb.variant_id = oi.variant_id AND pb.sub_variant_id IS NULL AND pb.quantity_remaining > 0), 0) ELSE 0 END
             ELSE COALESCE(p.inventory_quantity, 0)
               + CASE WHEN p.perishable AND NOT p.serialized THEN COALESCE((SELECT SUM(pb.quantity_remaining) FROM product_batches pb WHERE pb.product_id = oi.product_id AND pb.variant_id IS NULL AND pb.sub_variant_id IS NULL AND pb.quantity_remaining > 0), 0) ELSE 0 END
           END::numeric                                            AS avail_qty,
           oi.product_id IS NOT NULL                               AS tracked
         FROM order_items oi
         LEFT JOIN product_sub_variants psv  ON psv.id  = oi.sub_variant_id
         LEFT JOIN product_variants     pv   ON pv.id   = oi.variant_id
         LEFT JOIN products             p    ON p.id    = oi.product_id
         ${lineUnitJoinSql('su', 'oi', ['oi.buy_unit', 'oi.sold_unit'])}
       ),
       draft_stock AS (
         SELECT
           order_id,
           COUNT(*) FILTER (WHERE tracked)                         AS total_tracked_items,
           COUNT(*) FILTER (WHERE tracked AND avail_qty < req_qty) AS short_items,
           COUNT(*) FILTER (WHERE tracked AND avail_qty <= 0)      AS out_of_stock_items,
           COALESCE(
             json_agg(
               json_build_object(
                 'product_name', product_name,
                 'variant_name', variant_name,
                 'buy_unit',     buy_unit,
                 'raw_qty',      raw_qty,
                 'req_qty',      req_qty,
                 'avail_qty',    avail_qty,
                 'ok',           avail_qty >= req_qty
               ) ORDER BY product_name, variant_name
             ) FILTER (WHERE tracked),
             '[]'
           )                                                       AS stock_lines
         FROM item_stock
         GROUP BY order_id
       )
       SELECT
         o.id, o.order_number, o.customer_name, o.customer_phone,
         o.total_amount, o.source, o.created_at, o.updated_at,
         COALESCE(ds.total_tracked_items, 0)::int  AS total_items,
         COALESCE(ds.short_items, 0)::int          AS short_items,
         COALESCE(ds.out_of_stock_items, 0)::int   AS out_of_stock_items,
         COALESCE(ds.stock_lines, '[]'::json)      AS stock_lines
       FROM orders o
       LEFT JOIN draft_stock ds ON ds.order_id = o.id
       WHERE (o.status = 'draft' AND o.source != 'cash_sale')
          OR (o.status = 'confirmed' AND EXISTS (
               SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.status = 'draft'
             ))
          OR (o.status = 'processing' AND o.source IN ('business', 'offline') AND o.invoice_number IS NULL)
       ORDER BY o.updated_at DESC
       LIMIT 100`
    )

    const locks = await lockBadges(admin, 'invoice', (rows || []).map((r: any) => r.id))
    return NextResponse.json({ drafts: (rows || []).map((r: any) => (locks[r.id] ? { ...r, lock: locks[r.id] } : r)) })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const parsed = parseBody(draftInvoiceSchema, await request.json(), 'POST /api/admin/invoices/drafts')
    if (!parsed.ok) return parsed.response
    const {
      customerName,
      customerPhone,
      addressLine1,
      addressLine2,
      city,
      state,
      postalCode,
      buyerGstin,
      billTo,
      paymentMode,
      notes,
      items,
    } = parsed.data
    const buyer = customerOf(parsed.data)

    const sellerStateCode = (await getBusinessValues()).businessStateCode
    const { gstEnabled } = await getFeatureFlags()
    const region = await getStoreRegion()
    const orderIsIgst = isInterStateSupply({ shipTo: state, billTo: billTo && region.isIndia ? { gstin: buyerGstin } : null, store: sellerStateCode })
    const priced = priceInvoiceLines(items, { gstEnabled, orderIsIgst, taxRegime: region.taxRegime, currency: region.currency })
    const processedItems = priced.lines
    const { subtotal, taxAmount, totalAmount, totalTaxable, totalCgst, totalSgst, totalIgst } = priced

    const result = await withTransaction(async client => {
      const addrResult = await client.query(
        `INSERT INTO addresses (full_name, address_line1, address_line2, city, state, postal_code, phone, address_type, country, country_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'shipping', $8, $9)
         RETURNING id`,
        [
          customerName,
          addressLine1 || '',
          addressLine2 || null,
          city || '',
          state || '',
          postalCode || '',
          customerPhone || '',
          ...(typedCountry(region, parsed.data.country) ?? addressCountry(region)),
        ]
      )
      const addressId = addrResult.rows[0].id

      const ts = Date.now()
      const rand = Math.random().toString(36).substring(2, 8).toUpperCase()
      const orderNumber = `DFT-${ts}-${rand}`

      const orderResult = await client.query(
        `INSERT INTO orders (
          order_number, customer_name, customer_phone, customer_email,
          subtotal, tax_amount, total_amount, discount_amount, shipping_amount,
          taxable_amount, cgst_amount, sgst_amount, igst_amount, is_igst,
          buyer_gstin, payment_status, status, source,
          shipping_address_id, billing_address_id, notes, currency, paid_via
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, 0, 0,
          $8, $9, $10, $11, $12,
          $13, $14, 'draft', 'offline',
          $15, $15, $16, (SELECT public.store_currency()), $17
        ) RETURNING id, order_number`,
        [
          orderNumber,
          buyer.name,
          buyer.phone || '',
          buyer.email || '',
          subtotal,
          taxAmount,
          totalAmount,
          roundStoreMoney(totalTaxable, region.currency),
          roundStoreMoney(totalCgst, region.currency),
          roundStoreMoney(totalSgst, region.currency),
          roundStoreMoney(totalIgst, region.currency),
          orderIsIgst,
          buyerGstin || null,
          paymentMode === 'credit' ? 'unpaid' : 'paid',
          addressId,
          notes || null,
          paymentMode === 'credit' ? null : paymentMode,
        ]
      )
      const orderId = orderResult.rows[0].id
      await client.query(TYPED_ORDER_ACCOUNT, [orderId, parsed.data.customerId ?? null, buyer.email, buyer.phone])
      if (billTo) await writeOrderBilling(client, orderId, billingOf(billTo, region))

      for (const item of processedItems) {
        await client.query(
          `INSERT INTO order_items (
            order_id, product_id, product_name, product_sku, variant_id, sub_variant_id, variant_name, sub_variant_name,
            hsn_code, gst_rate, quantity, buy_unit, sold_unit, sold_unit_factor, base_quantity,
            unit_price, mrp, discount_pct, discount_amount, tax_amount,
            total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
          [
            orderId,
            item.product_id,
            item.product_name,
            item.product_sku,
            item.variant_id,
            item.sub_variant_id,
            item.variant_name,
            item.sub_variant_name ?? null,
            item.hsn_code,
            item.gst_rate,
            item.quantity,
            item.buy_unit,
            item.sold_unit,
            item.sold_unit_factor ?? null,
            item.base_quantity ?? null,
            item.unit_price,
            item.mrp,
            item.discount_pct,
            item.discount_amount,
            item.tax_amount,
            item.total_price,
            item.taxable_amount,
            item.cgst_amount,
            item.sgst_amount,
            item.igst_amount,
          ]
        )
      }

      await taxOrderRows(client, orderId, region)
      return { orderId, orderNumber: orderResult.rows[0].order_number }
    })
    await lockNewDraft(admin, 'invoice', result.orderId)

    return NextResponse.json({ success: true, draftId: result.orderId, orderNumber: result.orderNumber })
  } catch (err: any) {
    console.error('[admin/invoices/drafts POST] failed', err)
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
