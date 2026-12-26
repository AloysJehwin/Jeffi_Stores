import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { marketplaceRefusal } from '../../lib/marketplace-guard'
import { isRegistered, REGISTERED } from '../../lib/invoice-correction'
import { getStoreRegion } from '../../lib/store-region'
import { queryOne } from '@jeffi/tenancy'
import { taxOrderRows } from '@jeffi/gst'
import { OPEN_PAYMENT_FOLLOWS } from '@jeffi/api-contracts'
import { draftLockResponse, epochFrom, withDraftWrite } from '../../lib/draft-locks'
import { assertCompleteLines, IncompleteLinesError } from '../../lib/invoice-line-items'
import { bookStockCorrection, piecesOnLines, stockCorrectionRefusal } from '../../lib/invoice-stock'

type Db = { query: (sql: string, params?: any[]) => Promise<any> }

// What a correction can change of a line. Its name, batch, parcel, warehouse and the buyer's access to it stay the original's.
const CORRECTED = `quantity, unit_price, mrp, discount_pct, discount_amount, total_price, hsn_code, gst_rate, taxable_amount, cgst_amount,
  sgst_amount, igst_amount, tax_amount, buy_unit, sold_unit, sold_unit_factor, base_quantity`

const sameItem = (a: any, b: any) =>
  a.product_id
    ? a.product_id === b.product_id && a.variant_id === b.variant_id && a.sub_variant_id === b.sub_variant_id
    : !b.product_id && a.product_name === b.product_name

/** The draft's lines become the invoice's. A corrected line stays the same row, because its paid services, its return and
 *  the buyer's access to a digital item hang on it. */
async function moveLines(client: Db, from: string, to: string) {
  const lines = async (id: string): Promise<any[]> =>
    (await client.query(`SELECT id, product_id, variant_id, sub_variant_id, product_name FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [id])).rows
  const left = await lines(to)
  for (const line of await lines(from)) {
    const at = left.findIndex(o => sameItem(o, line))
    if (at < 0) {
      await client.query(`UPDATE order_items SET order_id = $1 WHERE id = $2`, [to, line.id])
      continue
    }
    const [kept] = left.splice(at, 1)
    await client.query(`UPDATE order_items o SET (${CORRECTED}) = (SELECT ${CORRECTED} FROM order_items d WHERE d.id = $2) WHERE o.id = $1`, [kept.id, line.id])
  }
  if (left.length) await client.query(`DELETE FROM order_items WHERE id = ANY($1::uuid[])`, [left.map(l => l.id)])
}

// Paid services count in the sums and are not among the draft's lines: the order's rows as they now are, as store-core's
// recalcOrderTotals sums them.
const SUM_WITH_SERVICES = `UPDATE orders o SET
    addons_amount = l.services, taxable_amount = l.taxable, cgst_amount = l.cgst, sgst_amount = l.sgst, igst_amount = l.igst, tax_amount = l.tax,
    total_amount = GREATEST(0, o.subtotal - COALESCE(o.discount_amount, 0) - o.business_discount_amount + COALESCE(o.shipping_amount, 0) + COALESCE(o.cod_fee_amount, 0)) + l.services
  FROM (SELECT COALESCE(SUM(total_price) FILTER (WHERE service), 0) AS services, COALESCE(SUM(taxable_amount), 0) AS taxable, COALESCE(SUM(cgst_amount), 0) AS cgst,
               COALESCE(SUM(sgst_amount), 0) AS sgst, COALESCE(SUM(igst_amount), 0) AS igst, COALESCE(SUM(tax_amount), 0) AS tax
          FROM (SELECT total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount, false AS service FROM order_items WHERE order_id = $1
                UNION ALL
                SELECT total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount, true FROM order_item_addons WHERE order_id = $1) r) l
  WHERE o.id = $1`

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
    if (isRegistered(original)) return NextResponse.json({ error: REGISTERED }, { status: 409 })

    const originalId = original.id
    const hasServices = Number(original.addons_amount) > 0
    // Read before the transaction: a read inside it takes a second pooled connection.
    const region = hasServices ? await getStoreRegion() : null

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
          user_id               = $17,
          buyer_gstin           = $14,
          is_igst               = $15,
          (tax_lines, prices_include_tax) = (SELECT d.tax_lines, d.prices_include_tax FROM orders d WHERE d.id = $16),
          -- An address change approved while the correction was open moved the original's link, and stays.
          (shipping_address_snapshot, billing_address_snapshot) = (
            SELECT CASE WHEN moved THEN orders.shipping_address_snapshot ELSE d.shipping_address_snapshot END,
                   CASE WHEN moved THEN orders.billing_address_snapshot ELSE d.billing_address_snapshot END
              FROM (SELECT x.*, x.shipping_address_id IS DISTINCT FROM orders.shipping_address_id AS moved FROM orders x WHERE x.id = $16) d),
          invoice_corrected_at  = NOW(),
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
          draft.user_id,
        ]
      )

      const held = await piecesOnLines(client, originalId)
      await moveLines(client, id, originalId)
      await bookStockCorrection(client, originalId, held)
      if (region) {
        await client.query(SUM_WITH_SERVICES, [originalId])
        await taxOrderRows(client, originalId, region, true)
      }
      await client.query(OPEN_PAYMENT_FOLLOWS, [originalId])

      await client.query(`DELETE FROM orders WHERE id = $1`, [id])
      // The stored PDF shows the old invoice; the next download renders the amended one.
      await client.query(`UPDATE invoices SET pdf_url = NULL WHERE order_id = $1`, [originalId])
    }, { epoch: epochFrom(request), close: 'published' })

    return NextResponse.json({ success: true, orderId: originalId })
  } catch (err: any) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    if (err instanceof IncompleteLinesError) return NextResponse.json({ error: err.message }, { status: 400 })
    const short = stockCorrectionRefusal(err)
    if (short) return NextResponse.json(short, { status: 409 })
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
