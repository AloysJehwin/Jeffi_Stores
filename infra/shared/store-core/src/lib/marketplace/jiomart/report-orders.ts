import { queryOne, withTransaction } from '@/lib/shared/db'
import { deductStockForLines } from '@/lib/orders/inventory-deduct'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { flagCreditNote } from '../purchase-order'
import { recordMarketplaceReturn } from '../returns'
import type { MarketStatus, NormalizedOrder } from '../types'
import { JIOMART } from './channel'
import type { ReportReturn } from './order-report'

// What the Order & Return Report says beyond the order's state: its returns, and corrections to an order already in.

const r2 = (n: number) => Math.round(n * 100) / 100

/** A return row of the report: a return record of the order, which keeps its state, total and lines. */
export async function recordReportReturn(r: ReportReturn): Promise<void> {
  const mo = await queryOne<{ id: string; external_order_id: string; order_id: string | null; status: MarketStatus }>(
    `SELECT id, external_order_id, order_id, status FROM marketplace_orders WHERE channel = $1 AND (external_order_id = $2 OR alt_order_id = $2) ORDER BY (external_order_id = $2) DESC LIMIT 1`,
    [JIOMART, r.orderId]
  )
  if (!mo) throw new Error(`JioMart order ${r.orderId} has a return, but the order isn't here yet. Import the report with its sale first.`)
  const lineIds = Object.keys(r.pieces)
  const order: Pick<NormalizedOrder, 'channel' | 'externalOrderId' | 'rawStatus' | 'returnInfo' | 'raw'> = {
    channel: JIOMART,
    externalOrderId: mo.external_order_id,
    rawStatus: r.type === 'rto' ? 'RTO' : 'RETURN',
    returnInfo: { externalReturnId: r.returnId, type: r.type, status: r.status, lineIds, pieces: r.pieces, refundAmount: r.refundAmount || null },
    raw: { creditNote: r.creditNote },
  }
  await recordMarketplaceReturn(order, { marketplaceOrderId: mo.id, orderId: mo.order_id ?? '', status: mo.status, applied: true, returnedLineIds: [] })
  if (mo.order_id) await flagCreditNote(JIOMART, mo.order_id, r.type === 'rto' ? 'reported an undelivered parcel coming back' : `reported a return of ${lineIds.join(', ')}`)
}

/** A later report of an order already in: items, total and stock follow it, by the difference only. */
export async function correctFromReport(orderId: string, order: NormalizedOrder): Promise<void> {
  if (!orderId || (order.raw as { _source?: string } | null)?._source !== 'report') return
  const want = new Map<string, { q: number; t: number; x: number }>()
  for (const l of order.lines) {
    if (l.status === 'cancelled' || l.status === 'rejected') continue
    const w = want.get(l.sku) ?? { q: 0, t: 0, x: 0 }
    w.q += l.quantity
    w.t = r2(w.t + l.unitPrice * l.quantity)
    w.x = r2(w.x + (l.unitTax ?? 0) * l.quantity)
    want.set(l.sku, w)
  }
  if (!want.size) return
  await withTransaction(async db => {
    await db.query(`SELECT 1 FROM orders WHERE id = $1 FOR UPDATE`, [orderId])
    const mo = (await db.query<{ stock_state: string }>(`SELECT stock_state FROM marketplace_orders WHERE order_id = $1 AND channel = $2 FOR UPDATE`, [orderId, JIOMART])).rows[0]
    const items = (
      await db.query<{ id: string; product_id: string; variant_id: string | null; sub_variant_id: string | null; product_sku: string | null; quantity: string; total_price: string; tax_amount: string | null; cgst_amount: string | null; sgst_amount: string | null; igst_amount: string | null }>(
        `SELECT id, product_id, variant_id, sub_variant_id, product_sku, quantity, total_price, tax_amount, cgst_amount, sgst_amount, igst_amount FROM order_items WHERE order_id = $1 ORDER BY created_at, id`,
        [orderId]
      )
    ).rows
    let moved = false
    for (const [sku, w] of want) {
      const it = items.find(i => i.product_sku === sku)
      if (!it) continue
      const q = Number(it.quantity)
      const d = w.q - q
      if (d === 0 && Math.abs(Number(it.total_price) - w.t) < 0.01) continue
      if (mo?.stock_state === 'deducted' && d < 0) await restoreOrderStock(orderId, db, [{ orderItemId: it.id, quantity: -d }])
      if (mo?.stock_state === 'deducted' && d > 0) await deductStockForLines(db, orderId, [{ id: it.id, product_id: it.product_id, variant_id: it.variant_id, sub_variant_id: it.sub_variant_id, quantity: d }])
      // The tax split keeps its shape (IGST or CGST+SGST, or none), scaled to the new tax.
      const oldTax = Number(it.tax_amount ?? 0)
      const k = oldTax > 0 ? w.x / oldTax : 0
      await db.query(
        `UPDATE order_items SET quantity = $2, unit_price = $3, total_price = $4, tax_amount = $5::numeric, taxable_amount = $4::numeric - $5::numeric,
           cgst_amount = $6, sgst_amount = $7, igst_amount = $8 WHERE id = $1`,
        [it.id, w.q, r2(w.t / Math.max(1, w.q)), w.t, oldTax > 0 ? w.x : Number(it.tax_amount ?? 0), r2(Number(it.cgst_amount ?? 0) * k), r2(Number(it.sgst_amount ?? 0) * k), r2(Number(it.igst_amount ?? 0) * k)]
      )
      moved = true
    }
    if (!moved) return
    await db.query(
      `UPDATE orders o SET total_amount = s.total, tax_amount = s.tax, subtotal = s.total - s.tax, taxable_amount = s.total - s.tax,
         cgst_amount = s.cgst, sgst_amount = s.sgst, igst_amount = s.igst, updated_at = now()
        FROM (SELECT sum(total_price) AS total, sum(COALESCE(tax_amount, 0)) AS tax, sum(COALESCE(cgst_amount, 0)) AS cgst,
                     sum(COALESCE(sgst_amount, 0)) AS sgst, sum(COALESCE(igst_amount, 0)) AS igst FROM order_items WHERE order_id = $1) s
       WHERE o.id = $1`,
      [orderId]
    )
    await db.query(`UPDATE marketplace_orders SET order_total = (SELECT total_amount FROM orders WHERE id = $1), updated_at = now() WHERE order_id = $1 AND channel = $2`, [orderId, JIOMART])
  })
}
