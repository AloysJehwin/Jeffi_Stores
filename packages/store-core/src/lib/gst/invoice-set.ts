import { ORDER_CHANGE, moneyBack } from '@/lib/finance/money-back'
import { STORE_TODAY, STORE_TZ, inStoreDays } from '@/lib/finance/store-days'

// The invoices the GST returns count, one rule for every place that says how much GST the store charged in a period:
// the GST page and its exports, Finance, the P&L, the dashboard and the assistant. Every numbered invoice of the period,
// orders of all channels and counter sales, paid or not: GST is due with the invoice. Out: cancelled and draft orders,
// cancelled counter sales, and an order whose money all went back, or whose goods all came back unpaid, by the end of
// its month (or of the period, if that comes first), so a month's figures stay put once it is over. A partial refund
// leaves the invoice in full: the accountant enters a credit note for each refund, and refundsInPeriod lists them.
// Dates are SQL date expressions.

const monthEnd = (at: string) => `((date_trunc('month', ${at} AT TIME ZONE ${STORE_TZ}) + interval '1 month') AT TIME ZONE ${STORE_TZ})`
const dayAfter = (to: string) => `((${to}::date + 1)::timestamp AT TIME ZONE ${STORE_TZ})`

/** Order `o` was refunded in full by the end of its invoice's month, or by the end of the day `to` if sooner. */
export const refundedInFull = (o: string, to: string) =>
  `(${o}.total_amount > 0 AND (SELECT COALESCE(SUM(mb.amount), 0) FROM (${moneyBack(`${o}.id`)}) mb
      WHERE mb.purpose NOT IN ${ORDER_CHANGE} AND mb.at < LEAST(${monthEnd(`${o}.invoice_date`)}, ${dayAfter(to)})) >= ${o}.total_amount - 0.01)`

/** Paid (or paid and refunded, in part or in full). */
export const ORDER_PAID = (o: string) => `${o}.payment_status IN ('paid', 'cod_collected', 'refunded', 'partially_refunded')`

// Goods that come back on an order nobody paid for send no money back; their return says so, on the day it was closed. A
// part of such an order waits open for the payment (lib/orders/unpaid.ts): it counts from the day its goods came in. An
// order returned with no return closed, a parcel that came home undelivered, counts on the day its goods went back to
// stock. After a replacement the invoice stands: goods went out again.
const UNPAID = (o: string) => `NOT COALESCE(${ORDER_PAID(o)}, false)`
const NO_RETURN = (o: string) => `NOT EXISTS (SELECT 1 FROM return_requests gq WHERE gq.order_id = ${o}.id AND gq.status = 'completed')`
const HOME_AT = (o: string) => `COALESCE((SELECT MAX(gt.created_at) FROM inventory_transactions gt
      WHERE gt.reference_type = 'order' AND gt.reference_id = ${o}.id AND gt.transaction_type = 'return'), ${o}.updated_at)`
const CLOSED = `gq.type = 'refund' AND gq.status = 'completed'`
const CLOSED_AT = (r: string) => `COALESCE(${r}.resolved_at, ${r}.updated_at)`

/** The returns `which` (a condition on gq) bring back every line of order `o`; one that names no lines is of all of it. */
const BRING_ALL = (o: string, which: string) => `(EXISTS (SELECT 1 FROM return_requests gq WHERE gq.order_id = ${o}.id AND ${which}
        AND NOT EXISTS (SELECT 1 FROM return_request_items gi WHERE gi.return_request_id = gq.id))
      OR NOT EXISTS (SELECT 1 FROM order_items gl WHERE gl.order_id = ${o}.id AND gl.quantity - 0.0001 > COALESCE((SELECT SUM(gi.quantity)
        FROM return_requests gq JOIN return_request_items gi ON gi.return_request_id = gq.id
       WHERE gq.order_id = ${o}.id AND ${which} AND gi.order_item_id = gl.id), 0)))`

/** All goods of order `o` came back and nobody had paid, by the end of its invoice's month, or of the day `to` if sooner. */
export const cameBackUnpaid = (o: string, to: string) =>
  `(${o}.status = 'returned' AND ${UNPAID(o)} AND COALESCE(CASE
      WHEN ${NO_RETURN(o)} THEN ${HOME_AT(o)}
      WHEN ${BRING_ALL(o, CLOSED)} THEN (SELECT MAX(${CLOSED_AT('gq')}) FROM return_requests gq WHERE gq.order_id = ${o}.id AND ${CLOSED})
    END < LEAST(${monthEnd(`${o}.invoice_date`)}, ${dayAfter(to)}), false))`

const ORDER_LINES = (o: string) =>
  `(EXISTS (SELECT 1 FROM order_items gl WHERE gl.order_id = ${o}.id) OR EXISTS (SELECT 1 FROM order_item_addons gl WHERE gl.order_id = ${o}.id))`

/** Orders `o` the returns count in the store's days [from, to]. */
export const gstOrder = (o: string, from: string, to: string) =>
  `${o}.invoice_number IS NOT NULL AND ${o}.status NOT IN ('cancelled', 'draft') AND ${inStoreDays(`${o}.invoice_date`, from, to)} AND ${ORDER_LINES(o)} AND NOT ${refundedInFull(o, to)} AND NOT ${cameBackUnpaid(o, to)}`

/** Counter sales `cs` the returns count in the store's days [from, to]. */
export const gstCashSale = (cs: string, from: string, to: string) =>
  `${cs}.invoice_number IS NOT NULL AND ${cs}.status <> 'cancelled' AND ${inStoreDays(`${cs}.invoice_date`, from, to)} AND EXISTS (SELECT 1 FROM cash_sale_items gl WHERE gl.sale_id = ${cs}.id)`

export const CASH_SALE_PAID = (cs: string) => `COALESCE(NULLIF(${cs}.payment_status, ''), 'paid') = 'paid'`

/** The store's GST state code: its GSTIN's first two digits, else the state code in its settings. */
export const STORE_STATE_CODE = `COALESCE(
    (SELECT SUBSTRING(UPPER(TRIM(value)) FROM '^([0-9]{2})[A-Z]') FROM site_settings WHERE key = 'business_gstin' LIMIT 1),
    (SELECT LPAD(SUBSTRING(TRIM(value) FROM '^([0-9]{1,2})$'), 2, '0') FROM site_settings WHERE key = 'business_state_code' LIMIT 1))`

/** One row per invoice the returns count: kind, id, source, at (invoice date), taxable, tax, cgst, sgst, igst, paid. */
export const gstInvoices = (from: string, to: string) => `
    SELECT 'order' AS kind, o.id, o.source, o.invoice_date AS at, COALESCE(o.taxable_amount, 0) AS taxable,
           COALESCE(o.cgst_amount, 0) + COALESCE(o.sgst_amount, 0) + COALESCE(o.igst_amount, 0) AS tax,
           COALESCE(o.cgst_amount, 0) AS cgst, COALESCE(o.sgst_amount, 0) AS sgst, COALESCE(o.igst_amount, 0) AS igst, ${ORDER_PAID('o')} AS paid
      FROM orders o WHERE ${gstOrder('o', from, to)}
    UNION ALL
    SELECT 'cash_sale', cs.id, 'cash_sale', cs.invoice_date, COALESCE(cs.taxable_amount, 0),
           COALESCE(cs.cgst_amount, 0) + COALESCE(cs.sgst_amount, 0) + COALESCE(cs.igst_amount, 0),
           COALESCE(cs.cgst_amount, 0), COALESCE(cs.sgst_amount, 0), COALESCE(cs.igst_amount, 0), ${CASH_SALE_PAID('cs')}
      FROM cash_sales cs WHERE ${gstCashSale('cs', from, to)}`

/**
 * For a figure with no period end (a dashboard measure, the invoices overview): numbered order `o` is not one the returns
 * count, a draft, or refunded in full or all back unpaid by the end of its month (read up to today). Only a refunded
 * order's money is read.
 */
export const gstLeftOut = (o: string) =>
  `(${o}.status = 'draft' OR (${o}.payment_status IN ('refunded', 'partially_refunded') AND ${refundedInFull(o, STORE_TODAY)}) OR ${cameBackUnpaid(o, STORE_TODAY)})`

/** The GST the store charged in [from, to]: tax, taxable, invoices (one row). */
export const gstTotals = (from: string, to: string) =>
  `SELECT COALESCE(SUM(g.tax), 0)::numeric AS tax, COALESCE(SUM(g.taxable), 0)::numeric AS taxable, COUNT(*)::int AS invoices FROM (${gstInvoices(from, to)}) g`

/** The taxable value and tax of order `o` by rate, each line times `share` (SQL on the line's id, l.line; 1 = all of it). */
const TAX_BY_RATE = (o: string, share: string) => `(SELECT json_agg(json_build_object('rate', r.rate, 'taxable', r.taxable, 'cgst', r.cgst, 'sgst', r.sgst, 'igst', r.igst) ORDER BY r.rate)
              FROM (SELECT COALESCE(l.gst_rate, 18)::numeric AS rate, SUM(l.taxable_amount * s.share) AS taxable, SUM(l.cgst_amount * s.share) AS cgst,
                           SUM(l.sgst_amount * s.share) AS sgst, SUM(l.igst_amount * s.share) AS igst
                      FROM (SELECT id AS line, gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount FROM order_items WHERE order_id = ${o}.id
                            UNION ALL
                            SELECT order_item_id, gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount FROM order_item_addons WHERE order_id = ${o}.id) l
                     CROSS JOIN LATERAL (SELECT ${share} AS share) s
                     WHERE s.share > 0
                     GROUP BY 1) r)`

const OUT_OF_TOTALS = (o: string, to: string) => `(${o}.status IN ('cancelled', 'draft') OR ${refundedInFull(o, to)} OR ${cameBackUnpaid(o, to)})`

/**
 * What went back in the store's days [from, to] on numbered order invoices: each refund (order changes left out), and
 * goods that came back unpaid (`unpaid`), worth what was charged for them. One row each: id, invoice_number,
 * invoice_date, refunded_at, amount, total_amount, source, full (all of the money went back by `to`, or this return
 * brought all of the goods), left_out (the invoice is not in the returns' totals), export_type, buyer_gstin, and lines: taxable value
 * and tax by rate, a refund's of the whole invoice, returned goods' their own.
 */
export const refundsInPeriod = (from: string, to: string) => `
    SELECT o.id, o.invoice_number, o.invoice_date, mb.at AS refunded_at, mb.amount, o.total_amount, o.source,
           o.total_amount > 0 AND (SELECT COALESCE(SUM(b.amount), 0) FROM (${moneyBack('o.id')}) b
             WHERE b.purpose NOT IN ${ORDER_CHANGE} AND b.at < ${dayAfter(to)}) >= o.total_amount - 0.01 AS full,
           ${OUT_OF_TOTALS('o', to)} AS left_out, false AS unpaid, o.export_type, NULLIF(TRIM(o.buyer_gstin), '') AS buyer_gstin, ${TAX_BY_RATE('o', '1')} AS lines
      FROM (${moneyBack()}) mb
      JOIN orders o ON o.id = mb.order_id
     WHERE o.invoice_number IS NOT NULL AND mb.purpose NOT IN ${ORDER_CHANGE} AND ${inStoreDays('mb.at', from, to)}
    UNION ALL
    SELECT o.id, o.invoice_number, o.invoice_date, b.at,
           CASE WHEN w.whole THEN o.total_amount
                ELSE LEAST((SELECT SUM(gi.refund_amount) FROM return_request_items gi WHERE gi.return_request_id = b.id), o.total_amount) END,
           o.total_amount, o.source, w.whole, ${OUT_OF_TOTALS('o', to)}, true, o.export_type, NULLIF(TRIM(o.buyer_gstin), ''),
           ${TAX_BY_RATE('o', `CASE WHEN w.whole THEN 1 ELSE LEAST(COALESCE((SELECT SUM(gi.quantity) FROM return_request_items gi WHERE gi.return_request_id = b.id AND gi.order_item_id = l.line)
                       / NULLIF((SELECT gl.quantity FROM order_items gl WHERE gl.id = l.line), 0), 0), 1) END`)}
      FROM (SELECT gr.order_id, gr.id, gr.status, CASE gr.status WHEN 'received' THEN COALESCE(gr.received_at, gr.updated_at) ELSE ${CLOSED_AT('gr')} END AS at
              FROM return_requests gr WHERE gr.type = 'refund' AND gr.status IN ('received', 'completed')
            UNION ALL
            SELECT h.id, NULL, 'completed', ${HOME_AT('h')} FROM orders h WHERE h.status = 'returned' AND ${UNPAID('h')} AND ${NO_RETURN('h')}) b
      JOIN orders o ON o.id = b.order_id
      CROSS JOIN LATERAL (SELECT b.id IS NULL OR ${BRING_ALL('o', 'gq.id = b.id')} AS whole) w
     WHERE o.invoice_number IS NOT NULL AND o.status NOT IN ('cancelled', 'draft') AND ${UNPAID('o')} AND ${inStoreDays('b.at', from, to)}
       AND (b.status = 'completed' OR (o.status <> 'returned' AND NOT ${BRING_ALL('o', `((${CLOSED}) OR gq.id = b.id)`)}))
     ORDER BY refunded_at, invoice_number`
