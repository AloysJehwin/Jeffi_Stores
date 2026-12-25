import { ORDER_CHANGE, moneyBack } from '@/lib/finance/money-back'
import { STORE_TODAY, STORE_TZ, inStoreDays } from '@/lib/finance/store-days'

// The invoices the GST returns count, one rule for every place that says how much GST the store charged in a period:
// the GST page and its exports, Finance, the P&L, the dashboard and the assistant. Every numbered invoice of the period,
// orders of all channels and counter sales, paid or not: GST is due with the invoice. Out: cancelled and draft orders,
// cancelled counter sales, and an order whose money all went back by the end of its month (or of the period, if that
// comes first), so a month's figures stay put once it is over. A partial refund leaves the invoice in full: the
// accountant enters a credit note for each refund, and refundsInPeriod lists them. Dates are SQL date expressions.

const monthEnd = (at: string) => `((date_trunc('month', ${at} AT TIME ZONE ${STORE_TZ}) + interval '1 month') AT TIME ZONE ${STORE_TZ})`
const dayAfter = (to: string) => `((${to}::date + 1)::timestamp AT TIME ZONE ${STORE_TZ})`

/** Order `o` was refunded in full by the end of its invoice's month, or by the end of the day `to` if sooner. */
export const refundedInFull = (o: string, to: string) =>
  `(${o}.total_amount > 0 AND (SELECT COALESCE(SUM(mb.amount), 0) FROM (${moneyBack(`${o}.id`)}) mb
      WHERE mb.purpose NOT IN ${ORDER_CHANGE} AND mb.at < LEAST(${monthEnd(`${o}.invoice_date`)}, ${dayAfter(to)})) >= ${o}.total_amount - 0.01)`

const ORDER_LINES = (o: string) =>
  `(EXISTS (SELECT 1 FROM order_items gl WHERE gl.order_id = ${o}.id) OR EXISTS (SELECT 1 FROM order_item_addons gl WHERE gl.order_id = ${o}.id))`

/** Orders `o` the returns count in the store's days [from, to]. */
export const gstOrder = (o: string, from: string, to: string) =>
  `${o}.invoice_number IS NOT NULL AND ${o}.status NOT IN ('cancelled', 'draft') AND ${inStoreDays(`${o}.invoice_date`, from, to)} AND ${ORDER_LINES(o)} AND NOT ${refundedInFull(o, to)}`

/** Counter sales `cs` the returns count in the store's days [from, to]. */
export const gstCashSale = (cs: string, from: string, to: string) =>
  `${cs}.invoice_number IS NOT NULL AND ${cs}.status <> 'cancelled' AND ${inStoreDays(`${cs}.invoice_date`, from, to)} AND EXISTS (SELECT 1 FROM cash_sale_items gl WHERE gl.sale_id = ${cs}.id)`

/** Paid (or paid and refunded, in part or in full). */
export const ORDER_PAID = (o: string) => `${o}.payment_status IN ('paid', 'cod_collected', 'refunded', 'partially_refunded')`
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
 * count, a draft or refunded in full by the end of its month (refunds read up to today). Only a refunded order's money is read.
 */
export const gstLeftOut = (o: string) =>
  `(${o}.status = 'draft' OR (${o}.payment_status IN ('refunded', 'partially_refunded') AND ${refundedInFull(o, STORE_TODAY)}))`

/** The GST the store charged in [from, to]: tax, taxable, invoices (one row). */
export const gstTotals = (from: string, to: string) =>
  `SELECT COALESCE(SUM(g.tax), 0)::numeric AS tax, COALESCE(SUM(g.taxable), 0)::numeric AS taxable, COUNT(*)::int AS invoices FROM (${gstInvoices(from, to)}) g`

/**
 * Refunds dated in the store's days [from, to] on numbered order invoices, order changes left out: id, invoice_number,
 * invoice_date, refunded_at, amount, total_amount, source, full (all of it went back by `to`), left_out (the invoice is
 * not in the returns' totals) and lines (the invoice's taxable value and tax by rate).
 */
export const refundsInPeriod = (from: string, to: string) => `
    SELECT o.id, o.invoice_number, o.invoice_date, mb.at AS refunded_at, mb.amount, o.total_amount, o.source,
           o.total_amount > 0 AND (SELECT COALESCE(SUM(b.amount), 0) FROM (${moneyBack('o.id')}) b
             WHERE b.purpose NOT IN ${ORDER_CHANGE} AND b.at < ${dayAfter(to)}) >= o.total_amount - 0.01 AS full,
           (o.status IN ('cancelled', 'draft') OR ${refundedInFull('o', to)}) AS left_out,
           (SELECT json_agg(json_build_object('rate', r.rate, 'taxable', r.taxable, 'cgst', r.cgst, 'sgst', r.sgst, 'igst', r.igst) ORDER BY r.rate)
              FROM (SELECT COALESCE(l.gst_rate, 18)::numeric AS rate, SUM(l.taxable_amount) AS taxable, SUM(l.cgst_amount) AS cgst,
                           SUM(l.sgst_amount) AS sgst, SUM(l.igst_amount) AS igst
                      FROM (SELECT gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount FROM order_items WHERE order_id = o.id
                            UNION ALL
                            SELECT gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount FROM order_item_addons WHERE order_id = o.id) l
                     GROUP BY 1) r) AS lines
      FROM (${moneyBack()}) mb
      JOIN orders o ON o.id = mb.order_id
     WHERE o.invoice_number IS NOT NULL AND mb.purpose NOT IN ${ORDER_CHANGE} AND ${inStoreDays('mb.at', from, to)}
     ORDER BY mb.at, o.invoice_number`
