import type { PoolClient } from 'pg'
import { withTransaction } from '@/lib/shared/db'
import { issueOrderInvoice } from '@/lib/orders/issue-invoice'
import { konnectInvoice } from '../konnect/orders'
import type { NormalizedOrder } from '../types'
import { JIOMART } from './channel'

// GST for JioMart. JioMart is an e-commerce operator that collects TCS, so its sales go into the returns like
// Flipkart's: as orders of their source, under the invoice that counts. That invoice is either JioMart's or
// Konnect's (their invoiceNumber with invoiceType "sale") or ours, sent to Konnect before packing: one invoice
// per order, never two. TCS and TDS withheld come in with the payout file, like the others' settlements.

export interface InvoiceOutcome {
  invoiceNumber: string | null
  /** Whose number it is. */
  issuer: 'jiomart' | 'store' | null
  note?: string
}

async function addNote(db: PoolClient, orderId: string, note: string): Promise<void> {
  await db.query(
    `UPDATE orders SET admin_notes = concat_ws(E'\\n', NULLIF(admin_notes, ''), $2::text), updated_at = now()
      WHERE id = $1 AND position($2::text in COALESCE(admin_notes, '')) = 0`,
    [orderId, note]
  )
}

async function lockOrder(db: PoolClient, externalOrderId: string): Promise<{ orderId: string; invoiceNumber: string | null; status: string } | null> {
  const mo = (
    await db.query<{ order_id: string | null; status: string }>(`SELECT order_id, status FROM marketplace_orders WHERE channel = $1 AND external_order_id = $2 FOR UPDATE`, [
      JIOMART,
      externalOrderId,
    ])
  ).rows[0]
  if (!mo?.order_id) return null
  const o = (await db.query<{ invoice_number: string | null }>(`SELECT invoice_number FROM orders WHERE id = $1 FOR UPDATE`, [mo.order_id])).rows[0]
  return { orderId: mo.order_id, invoiceNumber: o?.invoice_number ?? null, status: mo.status }
}

/** Puts JioMart's own sale invoice on the order when it has none; a JioMart credit note is noted on the order. */
export async function recordJiomartInvoice(order: Pick<NormalizedOrder, 'channel' | 'externalOrderId' | 'raw'>): Promise<InvoiceOutcome | null> {
  if ((order.channel as string) !== JIOMART) return null
  const theirs = konnectInvoice(order.raw)
  if (!theirs || theirs.number.length > 50) return null
  return withTransaction(async db => {
    const row = await lockOrder(db, order.externalOrderId.trim())
    if (!row) return null
    if (theirs.type === 'return') {
      await addNote(db, row.orderId, `JioMart credit note ${theirs.number} for the goods that came back.`)
      return { invoiceNumber: row.invoiceNumber, issuer: null, note: 'credit note noted' }
    }
    if (row.invoiceNumber) {
      if (row.invoiceNumber !== theirs.number) await addNote(db, row.orderId, `JioMart shows invoice ${theirs.number}; this order keeps ${row.invoiceNumber}, so it is counted once.`)
      return { invoiceNumber: row.invoiceNumber, issuer: row.invoiceNumber === theirs.number ? 'jiomart' : 'store' }
    }
    if (row.status === 'cancelled' || row.status === 'rejected') return { invoiceNumber: null, issuer: null }
    const taken = await db.query(`SELECT 1 FROM orders WHERE invoice_number = $1 AND id <> $2 LIMIT 1`, [theirs.number, row.orderId])
    if (taken.rows.length) {
      await addNote(db, row.orderId, `JioMart invoice ${theirs.number} is already on another order, so it was not added here.`)
      return { invoiceNumber: null, issuer: null }
    }
    await db.query(`UPDATE orders SET invoice_number = $2, invoice_date = COALESCE($3::timestamptz, now()), updated_at = now() WHERE id = $1`, [row.orderId, theirs.number, theirs.date])
    return { invoiceNumber: theirs.number, issuer: 'jiomart' }
  })
}

/** Our invoice for an order JioMart has not invoiced: the number already on the order, else a new one of our
 *  series. Konnect gets it with invoiceUpdate before packing. */
export async function jiomartInvoiceFor(externalOrderId: string): Promise<{ number: string; date: string | null } | null> {
  return withTransaction(async db => {
    const row = await lockOrder(db, externalOrderId.trim())
    if (!row || row.status === 'cancelled' || row.status === 'rejected') return null
    if (row.invoiceNumber) return { number: row.invoiceNumber, date: null }
    const issued = await issueOrderInvoice(db, row.orderId)
    return { number: issued.invoiceNumber, date: issued.invoiceDate }
  })
}
