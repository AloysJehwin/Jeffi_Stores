import type { PoolClient } from 'pg'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { withTransaction } from '@/lib/shared/db'
import { AJIO_MAP } from './ajio'
import { pickIso, pickStr } from './mapping'
import { salesChannel } from './channels'
import { CHANNEL_LABEL, type NormalizedOrder, type OrderChannel } from './types'
import type { UpsertOutcome } from './upsert'

// AJIO buys each item from the store (B2B) and raises that invoice in its own systems. We have no way
// to hand AJIO a number of ours, so none is issued automatically: the PO is kept, and AJIO's invoice
// number goes on the order when it comes in (GST returns list it under that number). Staff can still
// generate the store's own invoice by hand. A PO that arrives after a later status is still recorded.

export interface PoOutcome {
  /** The invoice number on the order, if it has one. */
  invoiceNumber: string | null
}

type Po = NonNullable<NormalizedOrder['po']>

interface SupplierInvoice {
  number: string
  date: string | null
}

function supplierInvoiceOf(raw: unknown): SupplierInvoice | null {
  const number = pickStr(raw, AJIO_MAP.supplierInvoice.number)
  return number && number.length <= 50 ? { number, date: pickIso(raw, AJIO_MAP.supplierInvoice.date) } : null
}

async function addNote(db: PoolClient, orderId: string, note: string): Promise<boolean> {
  const r = await db.query(
    `UPDATE orders SET admin_notes = concat_ws(E'\\n', NULLIF(admin_notes, ''), $2::text), updated_at = now()
      WHERE id = $1 AND position($2::text in COALESCE(admin_notes, '')) = 0`,
    [orderId, note]
  )
  return !!r.rowCount
}

async function recordInTx(db: PoolClient, externalOrderId: string, po: Po | null, supplier: SupplierInvoice | null): Promise<PoOutcome | null> {
  const row = (
    await db.query<{ id: string; order_id: string | null; status: string }>(
      `SELECT id, order_id, status FROM marketplace_orders WHERE channel = 'ajio' AND external_order_id = $1 FOR UPDATE`,
      [externalOrderId]
    )
  ).rows[0]
  if (!row?.order_id) return null
  if (po) {
    await db.query(
      `UPDATE marketplace_orders SET po_number = COALESCE(po_number, $2), po_date = COALESCE(po_date, $3::timestamptz),
         po_amount = COALESCE(po_amount, $4), updated_at = now() WHERE id = $1`,
      [row.id, po.number, po.date ?? null, po.amount ?? null]
    )
  }
  if (row.status === 'cancelled' || row.status === 'rejected') return null
  const locked = (await db.query<{ invoice_number: string | null }>(`SELECT invoice_number FROM orders WHERE id = $1 FOR UPDATE`, [row.order_id])).rows[0]
  if (locked?.invoice_number) return { invoiceNumber: locked.invoice_number }
  if (po) {
    await db.query(
      `UPDATE orders SET buyer_gstin = COALESCE($2, buyer_gstin), customer_name = COALESCE($3, customer_name), updated_at = now() WHERE id = $1`,
      [row.order_id, po.buyerGstin ?? null, po.buyerName ?? null]
    )
  }
  if (!supplier) return { invoiceNumber: null }
  const taken = await db.query(`SELECT 1 FROM orders WHERE invoice_number = $1 LIMIT 1`, [supplier.number])
  if (taken.rows.length) {
    await addNote(db, row.order_id, `AJIO invoice ${supplier.number} is already on another order, so it was not added here.`)
    return { invoiceNumber: null }
  }
  await db.query(`UPDATE orders SET invoice_number = $2, invoice_date = COALESCE($3::timestamptz, now()), updated_at = now() WHERE id = $1`, [
    row.order_id,
    supplier.number,
    supplier.date ?? po?.date ?? null,
  ])
  return { invoiceNumber: supplier.number }
}

/** Stores AJIO's PO on the marketplace order and its invoice number on the order. */
export async function recordPurchaseOrder(order: Pick<NormalizedOrder, 'channel' | 'externalOrderId' | 'po' | 'raw'>): Promise<PoOutcome | null> {
  if (order.channel !== 'ajio') return null
  const po = order.po?.number ? order.po : null
  const supplier = supplierInvoiceOf(order.raw)
  if (!po && !supplier) return null
  return withTransaction(db => recordInTx(db, order.externalOrderId.trim(), po, supplier))
}

const GONE = new Set(['cancelled', 'rejected', 'returned'])

/** A cancel or return of an invoiced AJIO order needs a credit note, which we do not store: note it on
 * the order and tell staff, once. */
export async function flagAjioCreditNote(order: Pick<NormalizedOrder, 'channel' | 'lines'>, outcome: UpsertOutcome): Promise<void> {
  // Every channel that invoices its own orders (AJIO, JioMart): the same notice.
  if (!salesChannel(order.channel)?.issuesInvoiceNumbers || !outcome.applied) return
  const whole = GONE.has(outcome.status)
  const lines = whole ? [] : order.lines.filter(l => l.status && GONE.has(l.status)).map(l => l.sku || l.lineId)
  if (!whole && !lines.length) return
  // A return report can cover only part of the order, so it is not called a returned order.
  const what = whole ? (outcome.status === 'returned' ? 'reported a return on this order' : 'cancelled this order') : `cancelled or returned ${lines.join(', ')}`
  await flagCreditNote(order.channel, outcome.orderId, what, outcome.orderNumber)
}

/** A cancel or return after the order was invoiced: note "credit note needed" on the order and tell staff, once. */
export async function flagCreditNote(channel: OrderChannel, orderId: string, what: string, orderNumber?: string): Promise<void> {
  const noted = await withTransaction(async db => {
    const row = (await db.query<{ invoice_number: string | null }>(`SELECT invoice_number FROM orders WHERE id = $1 FOR UPDATE`, [orderId])).rows[0]
    if (!row?.invoice_number) return null
    const note = `${CHANNEL_LABEL[channel]} ${what} after invoice ${row.invoice_number}: record the credit note with your accountant.`
    if (!(await addNote(db, orderId, note))) return null
    const number = orderNumber ?? (await db.query<{ order_number: string }>(`SELECT order_number FROM orders WHERE id = $1`, [orderId])).rows[0]?.order_number
    return { note, number }
  })
  if (!noted) return
  await createAdminNotification({
    type: 'marketplace_credit_note',
    category: 'orders',
    title: `Credit note needed for ${noted.number}`,
    message: noted.note,
    link: `/admin/orders/${orderId}`,
    entityType: 'order',
    entityId: orderId,
    severity: 'warning',
    scope: 'orders:read',
  })
}
