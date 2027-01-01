import { orderAddressJoinSql } from '@jeffi/gst'
import { ORDER_STATUSES, PAYMENT_STATUSES } from '@/lib/orders/status-flow'
import { STORE_TZ, type Cube, type Measure } from './types'
import { MARKETPLACE_SOURCES } from '@/lib/marketplace/sources'
import { gstLeftOut } from '@/lib/gst/invoice-set'
import { awaitsPayment } from '@/lib/orders/awaits-payment'
import { orderItemPiecesSql } from '@/lib/orders/unit-conversion'
import { ownCostSql } from '@jeffi/api-contracts/src/made-by-us'

// Orders, order lines and marketplace orders. The order definitions follow lib/overviews/orders
// and the Orders overview route, so a catalog tile and the page's own tile agree.

const LIVE = `o.status <> 'cancelled'`
// The invoices the GST returns count (lib/gst/invoice-set.ts), refunds read up to today.
const GST_IN = `o.invoice_number IS NOT NULL AND ${LIVE} AND NOT ${gstLeftOut('o')}`
const BUYER = `COALESCE(o.user_id::text, lower(o.customer_email))`
const PRIOR = (cmp: 'NOT EXISTS' | 'EXISTS') =>
  `${cmp} (SELECT 1 FROM orders o2 WHERE o2.created_at < o.created_at AND o2.status NOT IN ('draft', 'cancelled')
     AND (o2.user_id = o.user_id OR (o.user_id IS NULL AND lower(o2.customer_email) = lower(o.customer_email))))`
const STATE = `COALESCE(NULLIF(TRIM(a.state), ''), 'Unknown')`
const CITY = `COALESCE(NULLIF(TRIM(a.city), ''), 'Unknown')`
export const SOURCES = ['online', 'offline', 'business', 'cash_sale', ...MARKETPLACE_SOURCES]

export const ordersCube: Cube = {
  id: 'orders',
  scope: 'orders:read',
  from: 'orders o',
  where: `o.status <> 'draft'`,
  time: {
    created: { sql: 'o.created_at', type: 'ts' },
    confirmed: { sql: 'o.confirmed_at', type: 'ts' },
    shipped: { sql: 'o.shipped_at', type: 'ts' },
    delivered: { sql: 'o.delivered_at', type: 'ts' },
    cancelled: { sql: 'o.cancelled_at', type: 'ts' },
    invoiced: { sql: 'o.invoice_date', type: 'ts' },
    remitted: { sql: 'o.cod_remitted_at', type: 'ts' },
  },
  joins: {
    a: orderAddressJoinSql('a', 'o'),
    w: 'LEFT JOIN warehouses w ON w.id = o.warehouse_id',
  },
  dims: {
    status: { sql: 'o.status', kind: 'enum', label: 'orderStatus', values: ORDER_STATUSES },
    payment_status: { sql: 'o.payment_status', kind: 'enum', label: 'paymentStatus', values: PAYMENT_STATUSES },
    payment_mode: { sql: `COALESCE(NULLIF(o.payment_mode, ''), 'unknown')`, kind: 'text', label: 'paymentMode' },
    source: { sql: `COALESCE(o.source, 'online')`, kind: 'enum', label: 'source', values: SOURCES },
    state: { sql: STATE, kind: 'text', label: 'state', joins: ['a'] },
    city: { sql: CITY, kind: 'text', label: 'city', joins: ['a'] },
    courier: {
      sql: `COALESCE(NULLIF(o.courier_name, ''), NULLIF(o.shipping_provider, ''), 'Unknown')`,
      // Every order starts with the provider 'delhivery', which carries nothing abroad.
      abroad: `COALESCE(NULLIF(o.courier_name, ''), CASE WHEN COALESCE(NULLIF(o.awb_number, ''), o.tracking_number, '') <> ''
        AND o.shipping_provider NOT IN ('', 'delhivery', 'manual') THEN o.shipping_provider END, 'Unknown')`,
      kind: 'text',
      label: 'courier',
    },
    shipment_status: { sql: `COALESCE(NULLIF(o.shipment_status, ''), 'none')`, kind: 'text', label: 'shipmentStatus' },
    delivery_speed: { sql: `COALESCE(o.delivery_speed, 'standard')`, kind: 'enum', label: 'deliverySpeed', values: ['standard', 'same_day', 'next_day'] },
    warehouse: { sql: `COALESCE(o.warehouse_id::text, 'none')`, name: `COALESCE(w.name, 'Unassigned')`, kind: 'text', label: 'warehouse', joins: ['w'] },
    buyer_type: { sql: `CASE WHEN ${PRIOR('EXISTS')} THEN 'returning' ELSE 'new' END`, kind: 'enum', label: 'buyerType', values: ['new', 'returning'] },
    cohort: {
      sql: `to_char((SELECT MIN(o3.created_at) FROM orders o3 WHERE o3.status NOT IN ('draft', 'cancelled') AND o3.user_id = o.user_id) AT TIME ZONE ${STORE_TZ}, 'YYYY-MM')`,
      kind: 'text',
      label: 'cohort',
    },
    coupon: { sql: `(COALESCE(o.discount_amount, 0) > 0)`, kind: 'bool', label: 'withDiscount' },
    interstate: { sql: `COALESCE(o.is_igst, false)`, kind: 'bool', label: 'interstate' },
    b2b: { sql: `(COALESCE(o.buyer_gstin, '') <> '')`, kind: 'bool', label: 'withGstin' },
    value_band: {
      sql: `CASE WHEN o.total_amount < 500 THEN 'a' WHEN o.total_amount < 1000 THEN 'b' WHEN o.total_amount < 2500 THEN 'c' WHEN o.total_amount < 5000 THEN 'd' WHEN o.total_amount < 10000 THEN 'e' ELSE 'f' END`,
      kind: 'enum',
      label: 'valueBand',
      values: ['a', 'b', 'c', 'd', 'e', 'f'],
    },
    utm_source: { sql: `COALESCE(NULLIF(o.utm_source, ''), '(none)')`, kind: 'text', label: 'utmSource' },
    utm_medium: { sql: `COALESCE(NULLIF(o.utm_medium, ''), '(none)')`, kind: 'text', label: 'utmMedium' },
    utm_campaign: { sql: `COALESCE(NULLIF(o.utm_campaign, ''), '(none)')`, kind: 'text', label: 'utmCampaign' },
    customer: { sql: BUYER, name: `COALESCE(NULLIF(o.customer_name, ''), o.customer_email)`, kind: 'text', label: 'customer', scope: 'customers:read' },
  },
}

const o = (id: string, group: string, expr: string, format: Measure['format'], time: string | null = 'created', extra: Partial<Measure> = {}): Measure => ({
  id: `orders.${id}`,
  cube: 'orders',
  group,
  expr,
  format,
  time,
  ...extra,
})

export const orderMeasures: Measure[] = [
  o('placed', 'orders', 'COUNT(*)', 'count'),
  o('live', 'orders', `COUNT(*) FILTER (WHERE ${LIVE})`, 'count'),
  o('value', 'revenue', `COALESCE(SUM(o.total_amount) FILTER (WHERE ${LIVE}), 0)`, 'money'),
  o('paid_value', 'revenue', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_status = 'paid'), 0)`, 'money'),
  o('aov', 'revenue', `SUM(o.total_amount) FILTER (WHERE ${LIVE}) / NULLIF(COUNT(*) FILTER (WHERE ${LIVE}), 0)`, 'money'),
  o('subtotal', 'revenue', `COALESCE(SUM(o.subtotal) FILTER (WHERE ${LIVE}), 0)`, 'money'),
  o('discounts', 'revenue', `COALESCE(SUM(o.discount_amount) FILTER (WHERE ${LIVE}), 0)`, 'money', 'created', { better: 'down' }),
  // Of what the orders would have come to without the discounts.
  o(
    'discount_share',
    'revenue',
    `SUM(COALESCE(o.discount_amount, 0)) FILTER (WHERE ${LIVE}) / NULLIF(SUM(o.total_amount + COALESCE(o.discount_amount, 0)) FILTER (WHERE ${LIVE}), 0)`,
    'pct',
    'created',
    { better: 'down' }
  ),
  o('shipping_fees', 'revenue', `COALESCE(SUM(o.shipping_amount) FILTER (WHERE ${LIVE}), 0)`, 'money'),
  o('tax', 'revenue', `COALESCE(SUM(o.tax_amount) FILTER (WHERE ${LIVE}), 0)`, 'money'),
  o('cancelled', 'orders', `COUNT(*) FILTER (WHERE o.status = 'cancelled')`, 'count', 'created', { better: 'down' }),
  o('cancel_rate', 'orders', `(COUNT(*) FILTER (WHERE o.status = 'cancelled'))::numeric / NULLIF(COUNT(*), 0)`, 'pct', 'created', { better: 'down' }),
  o('cancelled_value', 'orders', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = 'cancelled'), 0)`, 'money', 'created', { better: 'down' }),
  o('cod', 'cod', `COUNT(*) FILTER (WHERE ${LIVE} AND o.payment_mode = 'cod')`, 'count'),
  o('prepaid', 'cod', `COUNT(*) FILTER (WHERE ${LIVE} AND o.payment_mode IS DISTINCT FROM 'cod')`, 'count'),
  o('cod_share', 'cod', `(COUNT(*) FILTER (WHERE ${LIVE} AND o.payment_mode = 'cod'))::numeric / NULLIF(COUNT(*) FILTER (WHERE ${LIVE}), 0)`, 'pct'),
  o('cod_value', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE ${LIVE} AND o.payment_mode = 'cod'), 0)`, 'money'),
  o('cod_remitted', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_mode = 'cod'), 0)`, 'money', 'remitted', { scope: 'financial:read' }),
  o('cod_outstanding', 'cod', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.payment_mode = 'cod' AND o.status = 'delivered' AND o.cod_remitted_at IS NULL), 0)`, 'money', null, { scope: 'financial:read', better: 'down' }),
  o('shipped', 'fulfilment', 'COUNT(*)', 'count', 'shipped'),
  o('dispatch_hours', 'fulfilment', `AVG(EXTRACT(EPOCH FROM o.shipped_at - COALESCE(o.confirmed_at, o.created_at)) / 3600) FILTER (WHERE o.shipped_at >= COALESCE(o.confirmed_at, o.created_at))`, 'hours', 'shipped', { better: 'down' }),
  o('rto', 'fulfilment', `COUNT(*) FILTER (WHERE o.shipment_status LIKE 'rto%')`, 'count', 'shipped', { better: 'down' }),
  o('rto_rate', 'fulfilment', `(COUNT(*) FILTER (WHERE o.shipment_status LIKE 'rto%'))::numeric / NULLIF(COUNT(*), 0)`, 'pct', 'shipped', { better: 'down' }),
  o('delivered', 'fulfilment', `COUNT(*) FILTER (WHERE o.status = 'delivered' AND o.shipped_at IS NOT NULL)`, 'count', 'delivered'),
  o('transit_days', 'fulfilment', `AVG(EXTRACT(EPOCH FROM o.delivered_at - o.shipped_at) / 86400) FILTER (WHERE o.status = 'delivered' AND o.delivered_at >= o.shipped_at)`, 'days', 'delivered', { better: 'down' }),
  o('order_to_door_days', 'fulfilment', `AVG(EXTRACT(EPOCH FROM o.delivered_at - o.created_at) / 86400) FILTER (WHERE o.status = 'delivered' AND o.shipped_at IS NOT NULL)`, 'days', 'delivered', { better: 'down' }),
  o(
    'on_time_rate',
    'fulfilment',
    `(COUNT(*) FILTER (WHERE o.status = 'delivered' AND o.shipped_at IS NOT NULL AND (o.delivered_at AT TIME ZONE ${STORE_TZ})::date <= o.estimated_delivery_date))::numeric
      / NULLIF(COUNT(*) FILTER (WHERE o.status = 'delivered' AND o.shipped_at IS NOT NULL AND o.estimated_delivery_date IS NOT NULL), 0)`,
    'pct',
    'delivered'
  ),
  o('to_confirm', 'fulfilment', `COUNT(*) FILTER (WHERE o.status = 'pending')`, 'count', null, { better: 'down' }),
  o('to_ship', 'fulfilment', `COUNT(*) FILTER (WHERE o.status IN ('confirmed', 'processing') AND o.shipped_at IS NULL AND NOT ${awaitsPayment()} AND (o.source = 'online' OR o.needs_delivery))`, 'count', null, { better: 'down' }),
  o('in_transit', 'fulfilment', `COUNT(*) FILTER (WHERE o.status IN ('shipped', 'out_for_delivery'))`, 'count', null),
  o('courier_cost', 'fulfilment', `COALESCE(SUM(o.delhivery_billed_amount), 0)`, 'money', 'shipped', { scope: 'delhivery:read', better: 'down' }),
  o('buyers', 'customers', `COUNT(DISTINCT ${BUYER}) FILTER (WHERE ${LIVE})`, 'count'),
  o('new_buyers', 'customers', `COUNT(DISTINCT ${BUYER}) FILTER (WHERE ${LIVE} AND ${PRIOR('NOT EXISTS')})`, 'count'),
  o('returning_buyers', 'customers', `COUNT(DISTINCT ${BUYER}) FILTER (WHERE ${LIVE} AND ${PRIOR('EXISTS')})`, 'count'),
  o(
    'repeat_rate',
    'customers',
    `(COUNT(DISTINCT ${BUYER}) FILTER (WHERE ${LIVE} AND ${PRIOR('EXISTS')}))::numeric / NULLIF(COUNT(DISTINCT ${BUYER}) FILTER (WHERE ${LIVE}), 0)`,
    'pct'
  ),
  o('orders_per_buyer', 'customers', `(COUNT(*) FILTER (WHERE ${LIVE}))::numeric / NULLIF(COUNT(DISTINCT ${BUYER}) FILTER (WHERE ${LIVE}), 0)`, 'number'),
  o('invoices', 'invoices', `COUNT(*) FILTER (WHERE o.invoice_number IS NOT NULL)`, 'count', 'invoiced', { scope: 'invoices:read' }),
  o('invoiced_value', 'invoices', `COALESCE(SUM(o.total_amount) FILTER (WHERE o.invoice_number IS NOT NULL AND ${LIVE}), 0)`, 'money', 'invoiced', { scope: 'invoices:read' }),
  o('taxable', 'gst', `COALESCE(SUM(o.taxable_amount) FILTER (WHERE ${GST_IN}), 0)`, 'money', 'invoiced', { scope: 'gst:read' }),
  o('cgst', 'gst', `COALESCE(SUM(o.cgst_amount) FILTER (WHERE ${GST_IN}), 0)`, 'money', 'invoiced', { scope: 'gst:read' }),
  o('sgst', 'gst', `COALESCE(SUM(o.sgst_amount) FILTER (WHERE ${GST_IN}), 0)`, 'money', 'invoiced', { scope: 'gst:read' }),
  o('igst', 'gst', `COALESCE(SUM(o.igst_amount) FILTER (WHERE ${GST_IN}), 0)`, 'money', 'invoiced', { scope: 'gst:read' }),
  o(
    'gst_total',
    'gst',
    `COALESCE(SUM(COALESCE(o.cgst_amount, 0) + COALESCE(o.sgst_amount, 0) + COALESCE(o.igst_amount, 0)) FILTER (WHERE ${GST_IN}), 0)`,
    'money',
    'invoiced',
    { scope: 'gst:read' }
  ),
]

export const linesCube: Cube = {
  id: 'lines',
  scope: 'orders:read',
  from: 'order_items oi JOIN orders o ON o.id = oi.order_id',
  where: `o.status NOT IN ('draft', 'cancelled')`,
  time: { created: { sql: 'o.created_at', type: 'ts' } },
  joins: {
    p: 'LEFT JOIN products p ON p.id = oi.product_id',
    v: 'LEFT JOIN product_variants v ON v.id = oi.variant_id',
    c: 'LEFT JOIN categories c ON c.id = p.category_id',
    b: 'LEFT JOIN brands b ON b.id = p.brand_id',
  },
  dims: {
    product: { sql: `COALESCE(oi.product_id::text, oi.product_name)`, name: 'oi.product_name', kind: 'text', label: 'product' },
    variant: { sql: `COALESCE(oi.variant_id::text, '-')`, name: `COALESCE(oi.product_name || ' - ' || oi.variant_name, oi.product_name)`, kind: 'text', label: 'variant' },
    category: { sql: `COALESCE(c.id::text, 'none')`, name: `COALESCE(c.name, 'Uncategorised')`, kind: 'text', label: 'category', joins: ['p', 'c'] },
    brand: { sql: `COALESCE(b.id::text, 'none')`, name: `COALESCE(b.name, 'No brand')`, kind: 'text', label: 'brand', joins: ['p', 'b'] },
    source: { sql: `COALESCE(o.source, 'online')`, kind: 'enum', label: 'source', values: SOURCES },
    gst_rate: { sql: `COALESCE(oi.gst_rate, 0)::text`, kind: 'text', label: 'gstRate' },
    digital: { sql: `COALESCE(oi.is_digital, false)`, kind: 'bool', label: 'digital' },
  },
}

const PIECES = orderItemPiecesSql()
const COST = `${ownCostSql('COALESCE(v.cost_price, p.cost_price, 0)', { v: 'v', sub: 'oi.sub_variant_id' })} * ${PIECES}`
const COST_JOINS = ['p', 'v']
const l = (id: string, group: string, expr: string, format: Measure['format'], extra: Partial<Measure> = {}): Measure => ({
  id: `lines.${id}`,
  cube: 'lines',
  group,
  expr,
  format,
  time: 'created',
  ...extra,
})

export const lineMeasures: Measure[] = [
  l('units', 'products', 'COALESCE(SUM(oi.quantity), 0)', 'number'),
  l('revenue', 'products', 'COALESCE(SUM(oi.total_price), 0)', 'money'),
  l('orders', 'products', 'COUNT(DISTINCT oi.order_id)', 'count'),
  l('avg_price', 'products', 'SUM(oi.total_price) / NULLIF(SUM(oi.quantity), 0)', 'money'),
  // Packs count by what is in them.
  l('pieces', 'products', `COALESCE(SUM(${PIECES}), 0)`, 'number'),
  l('piece_price', 'prices', `SUM(oi.total_price) / NULLIF(SUM(${PIECES}), 0)`, 'money'),
  l('products_sold', 'products', 'COUNT(DISTINCT COALESCE(oi.product_id::text, oi.product_name))', 'count'),
  l('line_discounts', 'products', 'COALESCE(SUM(oi.discount_amount), 0)', 'money', { better: 'down' }),
  l('line_tax', 'products', 'COALESCE(SUM(oi.tax_amount), 0)', 'money'),
  l('cost', 'profit', `COALESCE(SUM(${COST}), 0)`, 'money', { scope: 'financial:read', better: 'down', joins: COST_JOINS }),
  l('gross_profit', 'profit', `COALESCE(SUM(COALESCE(oi.taxable_amount, oi.total_price) - ${COST}), 0)`, 'money', { scope: 'financial:read', joins: COST_JOINS }),
  l(
    'margin',
    'profit',
    `SUM(COALESCE(oi.taxable_amount, oi.total_price) - ${COST}) / NULLIF(SUM(COALESCE(oi.taxable_amount, oi.total_price)), 0)`,
    'pct',
    { scope: 'financial:read', joins: COST_JOINS }
  ),
  l('piece_profit', 'profit', `SUM(COALESCE(oi.taxable_amount, oi.total_price) - ${COST}) / NULLIF(SUM(${PIECES}), 0)`, 'money', { scope: 'financial:read', joins: COST_JOINS }),
]

export const marketplaceCube: Cube = {
  id: 'marketplace',
  scope: 'orders:read',
  from: 'marketplace_orders mo',
  time: { placed: { sql: 'COALESCE(mo.placed_at, mo.created_at)', type: 'ts' } },
  dims: {
    channel: { sql: 'mo.channel', kind: 'enum', label: 'channel', values: [...MARKETPLACE_SOURCES] },
    status: {
      sql: 'mo.status',
      kind: 'enum',
      label: 'marketplaceStatus',
      values: ['created', 'accepted', 'packed', 'ready_to_dispatch', 'shipped', 'delivered', 'cancelled', 'rejected', 'returned'],
    },
    state: { sql: `COALESCE(NULLIF(TRIM(mo.ship_state), ''), 'Unknown')`, kind: 'text', label: 'state' },
  },
}

const mk = (id: string, expr: string, format: Measure['format'], extra: Partial<Measure> = {}): Measure => ({
  id: `marketplace.${id}`,
  cube: 'marketplace',
  group: 'marketplaces',
  expr,
  format,
  time: 'placed',
  ...extra,
})

export const marketplaceMeasures: Measure[] = [
  mk('orders', 'COUNT(*)', 'count'),
  mk('value', `COALESCE(SUM(mo.order_total) FILTER (WHERE mo.status NOT IN ('cancelled', 'rejected')), 0)`, 'money'),
  mk('cancelled', `COUNT(*) FILTER (WHERE mo.status IN ('cancelled', 'rejected'))`, 'count', { better: 'down' }),
  mk('returned', `COUNT(*) FILTER (WHERE mo.status = 'returned')`, 'count', { better: 'down' }),
  mk('to_dispatch', `COUNT(*) FILTER (WHERE mo.status IN ('created', 'accepted', 'packed', 'ready_to_dispatch'))`, 'count', { time: null, better: 'down' }),
  mk('late_dispatch', `COUNT(*) FILTER (WHERE mo.status IN ('created', 'accepted', 'packed', 'ready_to_dispatch') AND mo.dispatch_by < NOW())`, 'count', { time: null, better: 'down' }),
]
