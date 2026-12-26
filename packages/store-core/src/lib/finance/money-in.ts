import { fromZonedWallTime } from '@jeffi/i18n'
import { MARKETPLACE_SOURCES_SQL } from '@/lib/marketplace/sources'
import { istToday } from '@/lib/overview/period'
import { ORDER_CHANGE, SOLD } from './money-back'

// Money that came in on sales, on the day it came in and by the way it was paid. An order's day is orders.paid_at, kept
// by the order_paid_day() trigger for every place that marks one paid; without one, its invoice's day, else its own. What
// a change to a paid order cost on top came in later, as a payment of its own. Transactions, Cashflow and the Overview
// read money in from here only; sales, the P&L and the tax returns keep the invoice's day.

/** orders.paid_at for money that came in on `day` (YYYY-MM-DD) in the store: now for today, else noon there. */
export const receivedOn = (day: string, timeZone: string, now = new Date()): Date =>
  day === istToday(now, timeZone) ? now : fromZonedWallTime(timeZone, `${day}T12:00`)

/** A stored way of paying as the Finance pages name it: every UPI way is upi, every card and wallet gateway online. */
const named = (way: string) => `CASE
    WHEN ${way} LIKE 'upi%' OR ${way} IN ('razorpay_qr', 'phonepe') THEN 'upi'
    WHEN ${way} IN ('razorpay', 'razorpay_link', 'stripe', 'paypal') THEN 'online' ELSE ${way} END`

// A payment that went through; a 'manual' one is only the record of a refund given by hand.
const THROUGH = (p: string) => `${p}.status IN ('completed', 'refunded') AND COALESCE(${p}.payment_gateway, '') <> 'manual'`
const ON_TOP = (p: string) => `COALESCE(${p}.gateway_response->>'purpose', '') IN ${ORDER_CHANGE}`

/**
 * How order `o` was paid: as staff said when they marked it paid, else by its payment, else by its terms. A shop order's
 * 'cash' is only the column's default, and credit is no way money comes in: an order sold on it that nobody named one for
 * is unknown.
 */
export const paidVia = (o: string) => `(SELECT ${named('mi_w.way')} FROM (SELECT COALESCE(
    CASE WHEN ${o}.payment_mode = 'marketplace' OR ${o}.source IN ${MARKETPLACE_SOURCES_SQL} THEN 'marketplace' END,
    NULLIF(NULLIF(${o}.paid_via, ''), 'credit'),
    (SELECT mi_p.payment_gateway FROM payments mi_p WHERE mi_p.order_id = ${o}.id AND ${THROUGH('mi_p')} AND NOT ${ON_TOP('mi_p')} ORDER BY mi_p.created_at LIMIT 1),
    CASE WHEN ${o}.payment_mode = 'credit' THEN 'unknown' WHEN ${o}.source <> 'online' OR ${o}.payment_mode <> 'cash' THEN NULLIF(${o}.payment_mode, '') END, 'online') AS way OFFSET 0) mi_w)`

// What came in on top of the first payment of order `o`; NULL when nothing did, or more than the order is worth.
const LATER = (o: string) => `(SELECT CASE WHEN SUM(mi_p.amount) < ${o}.total_amount THEN SUM(mi_p.amount) END
    FROM payments mi_p WHERE mi_p.order_id = ${o}.id AND ${THROUGH('mi_p')} AND ${ON_TOP('mi_p')})`

/** One row per amount that came in: order_id or sale_id (a counter sale), source, at, amount, method. */
export const moneyIn = () => `
  SELECT o.id AS order_id, NULL::uuid AS sale_id, o.source, COALESCE(o.paid_at, o.invoice_date, o.created_at) AS at,
         o.total_amount - COALESCE(${LATER('o')}, 0) AS amount, ${paidVia('o')} AS method
    FROM orders o WHERE ${SOLD('o')} AND o.total_amount > 0
  UNION ALL
  SELECT o.id, NULL, o.source, p.created_at, p.amount, ${named('p.payment_gateway')}
    FROM payments p JOIN orders o ON o.id = p.order_id
   WHERE ${ON_TOP('p')} AND ${THROUGH('p')} AND p.amount > 0 AND ${SOLD('o')} AND ${LATER('o')} IS NOT NULL
  UNION ALL
  SELECT NULL, cs.id, 'cash_sale', cs.created_at, cs.total_amount, ${named("COALESCE(NULLIF(cs.payment_mode, ''), 'cash')")}
    FROM cash_sales cs WHERE cs.payment_status = 'paid' AND cs.total_amount > 0`
