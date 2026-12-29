import { realized } from '@/lib/crm/customer-orders'
import { IN_TRANSIT_STATUSES } from '@/lib/overviews/delhivery'
import { NEEDS_SHIP_SQL, TO_SHIP_SQL } from '@/lib/overviews/orders'
import { storeDay, taxOn } from '@/lib/overviews/sales-documents'
import { STORE_TZ, type Cube, type Measure } from './types'

// Values of the order pages (list, dashboard, packing slips, Delhivery, returns, cash sale) the catalog had no measure for.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})
const o = (id: string, group: string, expr: string, format: Measure['format'], time: string | null = 'created', extra: Partial<Measure> = {}) => m('orders', id, group, expr, format, time, extra)

const PAID_REAL = `o.payment_status = 'paid' AND NOT o.is_test`
const COURIER = `o.status <> 'cancelled' AND ${NEEDS_SHIP_SQL}`

const orderListMeasures: Measure[] = [
  // The orders list's tiles: every order to date (they follow the list's filters).
  o('total', 'orders', 'COUNT(*)', 'count', null),
  o('paid_total', 'revenue', `COALESCE(SUM(o.total_amount) FILTER (WHERE ${PAID_REAL}), 0)`, 'money', null),
  // The list's revenue trend: paid orders, test orders left out.
  o('paid_revenue', 'revenue', `COALESCE(SUM(o.total_amount) FILTER (WHERE ${PAID_REAL}), 0)`, 'money'),
  // Dashboard: the average paid order; customers with an account who ordered (cancelled orders too).
  o('paid_aov', 'revenue', `SUM(o.total_amount) FILTER (WHERE o.payment_status = 'paid') / NULLIF(COUNT(*) FILTER (WHERE o.payment_status = 'paid'), 0)`, 'money'),
  o('account_buyers', 'customers', 'COUNT(DISTINCT o.user_id)', 'count'),
  // Packing slips: orders that go out by courier (lib/overviews/packing-slips).
  o('to_pack', 'fulfilment', `COUNT(*) FILTER (WHERE ${TO_SHIP_SQL})`, 'count', null, { scope: 'packing_slips:read', better: 'down' }),
  o('courier_shipped', 'fulfilment', `COUNT(*) FILTER (WHERE ${COURIER})`, 'count', 'shipped', { scope: 'packing_slips:read' }),
  o(
    'courier_dispatch_hours',
    'fulfilment',
    `AVG(EXTRACT(EPOCH FROM o.shipped_at - COALESCE(o.confirmed_at, o.created_at)) / 3600) FILTER (WHERE o.shipped_at >= COALESCE(o.confirmed_at, o.created_at) AND ${COURIER})`,
    'hours',
    'shipped',
    { scope: 'packing_slips:read', better: 'down' }
  ),
]

// Delhivery (api/admin/delhivery/overview): orders sent with an AWB of the courier, not hand-delivered.
const AWB = `o.awb_number IS NOT NULL AND o.shipping_provider IS DISTINCT FROM 'manual' AND o.status NOT IN ('draft', 'cancelled')`
const AWB_DELIVERED = `${AWB} AND o.status = 'delivered'`
const IN_TRANSIT = `o.shipment_status IN (${IN_TRANSIT_STATUSES.map(st => `'${st}'`).join(', ')})`
const DL: Partial<Measure> = { scope: 'delhivery:read' }

export const pickupsCube: Cube = {
  id: 'pickups',
  scope: 'delhivery:read',
  from: 'delhivery_pickup_requests dp',
  time: { created: { sql: 'dp.created_at', type: 'ts' } },
  dims: {},
}

const courierMeasures: Measure[] = [
  o('awb_shipments', 'fulfilment', `COUNT(*) FILTER (WHERE ${AWB})`, 'count', 'shipped', DL),
  o('awb_delivered', 'fulfilment', `COUNT(*) FILTER (WHERE ${AWB_DELIVERED})`, 'count', 'delivered', DL),
  o('awb_in_transit', 'fulfilment', `COUNT(*) FILTER (WHERE ${AWB} AND ${IN_TRANSIT})`, 'count', null, DL),
  o('awb_ndr', 'fulfilment', `COUNT(*) FILTER (WHERE ${AWB} AND o.shipment_status = 'delivery_attempted')`, 'count', null, { ...DL, better: 'down' }),
  o('awb_rto_rate', 'fulfilment', `(COUNT(*) FILTER (WHERE ${AWB} AND o.shipment_status LIKE 'rto%'))::numeric / NULLIF(COUNT(*) FILTER (WHERE ${AWB}), 0)`, 'pct', 'shipped', { ...DL, better: 'down' }),
  o('awb_transit_days', 'fulfilment', `AVG(EXTRACT(EPOCH FROM o.delivered_at - o.shipped_at) / 86400) FILTER (WHERE ${AWB_DELIVERED} AND o.delivered_at >= o.shipped_at)`, 'days', 'delivered', { ...DL, better: 'down' }),
  o(
    'awb_on_time_rate',
    'fulfilment',
    `(COUNT(*) FILTER (WHERE ${AWB_DELIVERED} AND (o.delivered_at AT TIME ZONE ${STORE_TZ})::date <= o.estimated_delivery_date))::numeric / NULLIF(COUNT(*) FILTER (WHERE ${AWB_DELIVERED} AND o.estimated_delivery_date IS NOT NULL), 0)`,
    'pct',
    'delivered',
    DL
  ),
  // Cash on delivery taken at the door, by the day it was delivered.
  o('cod_collected', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_mode = 'cod' AND o.payment_status IN ('cod_collected', 'paid')), 0)`, 'money', 'delivered', DL),
  m('pickups', 'requests', 'fulfilment', 'COUNT(*)', 'count', 'created'),
]

// Returns (lib/overviews/returns): the refund asked for on a request's items, and what completed requests paid back.
const ITEM_REFUNDS = '(SELECT SUM(i.refund_amount) FROM return_request_items i WHERE i.return_request_id = rr.id)'

const returnPageMeasures: Measure[] = [
  m('returns', 'value', 'returns', `COALESCE(SUM(${ITEM_REFUNDS}), 0)`, 'money', 'created', { better: 'down' }),
  m('returns', 'refunded', 'returns', `COALESCE(SUM(${ITEM_REFUNDS}) FILTER (WHERE rr.status = 'completed'), 0)`, 'money', 'resolved', { better: 'down' }),
]

// Cash sale (lib/overviews/cash-sale): takings per trading day, units on the bills and the tax as the page counts it.
const CS_AT = 'COALESCE(cs.invoice_date, cs.created_at)'

const cashSalePageMeasures: Measure[] = [
  m('cash_sales', 'per_day', 'invoices', `COALESCE(SUM(cs.total_amount), 0) / NULLIF(COUNT(DISTINCT ${storeDay(CS_AT)}), 0)`, 'money', 'created'),
  m('cash_sales', 'units', 'invoices', 'COALESCE(SUM((SELECT SUM(csi.quantity) FROM cash_sale_items csi WHERE csi.sale_id = cs.id)), 0)', 'count', 'created'),
  m('cash_sales', 'tax_collected', 'invoices', `COALESCE(SUM(${taxOn('cs')}), 0)`, 'money', 'created'),
]

// Customers overview (lib/overviews/customers): realized orders (paid or collected, not cancelled or returned), by account or as a guest.
const REALIZED = realized('o')
const ACCOUNT = '(SELECT u.is_guest FROM users u WHERE u.id = o.user_id) IS FALSE'

const customerPageMeasures: Measure[] = [
  o('realized_value', 'revenue', `COALESCE(SUM(o.total_amount) FILTER (WHERE ${REALIZED}), 0)`, 'money', 'created', { scope: 'customers:read' }),
  o('active_buyers', 'customers', `COUNT(DISTINCT o.user_id) FILTER (WHERE ${REALIZED} AND ${ACCOUNT})`, 'count', 'created', { scope: 'customers:read' }),
  o('account_orders', 'customers', `COUNT(*) FILTER (WHERE ${REALIZED} AND ${ACCOUNT})`, 'count', 'created', { scope: 'customers:read' }),
  o('guest_orders', 'customers', `COUNT(*) FILTER (WHERE ${REALIZED} AND NOT (${ACCOUNT}))`, 'count', 'created', { scope: 'customers:read' }),
]

export const orderPageCubes: Cube[] = [pickupsCube]

export const orderPageMeasures: Measure[] = [...orderListMeasures, ...courierMeasures, ...returnPageMeasures, ...cashSalePageMeasures, ...customerPageMeasures]
