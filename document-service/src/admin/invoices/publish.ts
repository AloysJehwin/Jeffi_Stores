import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { marketplaceRefusal } from '../../lib/marketplace-guard'
import { queryOne } from '@jeffi/tenancy'
import { draftLockResponse, epochFrom, withDraftWrite } from '../../lib/draft-locks'
import { assertCompleteLines, IncompleteLinesError } from '../../lib/invoice-line-items'


export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'invoices:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const draft = await queryOne<any>(
      `SELECT * FROM orders WHERE id = $1 AND status = 'draft' AND draft_of_id IS NOT NULL`,
      [id]
    )
    if (!draft) return NextResponse.json({ error: 'Amendment draft not found' }, { status: 404 })

    const original = await queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [draft.draft_of_id])
    if (!original) return NextResponse.json({ error: 'Original invoice not found' }, { status: 404 })
    const refused = marketplaceRefusal(original.source)
    if (refused) return NextResponse.json({ error: refused }, { status: 409 })

    const originalId = original.id

    await withDraftWrite(admin, 'invoice', id, async client => {
      // The amendment may have been saved with half-filled custom lines.
      const lines = await client.query(
        `SELECT product_id, product_name AS name, unit_price AS rate FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`,
        [id]
      )
      assertCompleteLines(lines.rows)
      await client.query(
        `UPDATE orders SET
          total_amount          = $1,
          subtotal              = $2,
          tax_amount            = $3,
          discount_amount       = $4,
          taxable_amount        = $5,
          cgst_amount           = $6,
          sgst_amount           = $7,
          igst_amount           = $8,
          notes                 = $9,
          customer_name         = $11,
          customer_phone        = $12,
          customer_email        = $13,
          buyer_gstin           = $14,
          is_igst               = $15,
          (tax_lines, prices_include_tax) = (SELECT d.tax_lines, d.prices_include_tax FROM orders d WHERE d.id = $16),
          -- An address change approved while the correction was open moved the original's link, and stays.
          (shipping_address_snapshot, billing_address_snapshot) = (
            SELECT CASE WHEN moved THEN orders.shipping_address_snapshot ELSE d.shipping_address_snapshot END,
                   CASE WHEN moved THEN orders.billing_address_snapshot ELSE d.billing_address_snapshot END
              FROM (SELECT x.*, x.shipping_address_id IS DISTINCT FROM orders.shipping_address_id AS moved FROM orders x WHERE x.id = $16) d),
          updated_at            = NOW()
        WHERE id = $10`,
        [
          draft.total_amount,
          draft.subtotal,
          draft.tax_amount,
          draft.discount_amount,
          draft.taxable_amount,
          draft.cgst_amount,
          draft.sgst_amount,
          draft.igst_amount,
          draft.notes,
          originalId,
          draft.customer_name,
          draft.customer_phone,
          draft.customer_email,
          draft.buyer_gstin,
          draft.is_igst,
          id,
        ]
      )

      await client.query(`DELETE FROM order_items WHERE order_id = $1`, [originalId])

      await client.query(
        `INSERT INTO order_items (
          order_id, product_id, variant_id, sub_variant_id,
          product_name, product_sku, variant_name, sub_variant_name,
          quantity, unit_price, mrp,
          discount_amount, tax_amount, total_price,
          hsn_code, gst_rate,
          taxable_amount, cgst_amount, sgst_amount, igst_amount,
          buy_mode, buy_unit, sold_unit, sold_unit_factor, base_quantity,
          applied_rules
        )
        SELECT
          $1, product_id, variant_id, sub_variant_id,
          product_name, product_sku, variant_name, sub_variant_name,
          quantity, unit_price, mrp,
          discount_amount, tax_amount, total_price,
          hsn_code, gst_rate,
          taxable_amount, cgst_amount, sgst_amount, igst_amount,
          buy_mode, buy_unit, sold_unit, sold_unit_factor, base_quantity,
          applied_rules
        FROM order_items
        WHERE order_id = $2`,
        [originalId, id]
      )

      await client.query(`DELETE FROM orders WHERE id = $1`, [id])
      // The stored PDF shows the old invoice; the next download renders the amended one.
      await client.query(`UPDATE invoices SET pdf_url = NULL WHERE order_id = $1`, [originalId])
    }, { epoch: epochFrom(request), close: 'published' })

    return NextResponse.json({ success: true, orderId: originalId })
  } catch (err: any) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    if (err instanceof IncompleteLinesError) return NextResponse.json({ error: err.message }, { status: 400 })
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
