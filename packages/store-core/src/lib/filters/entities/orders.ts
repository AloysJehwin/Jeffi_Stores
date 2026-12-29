import {
  buildVectorSearchClause,
  buyerName,
  buyerTaxId,
  isB2b,
  netAmount,
  type ExportColumn,
  type FieldKeys,
  type FieldSql,
  type FilterEntity,
} from '@jeffi/list-filters'
import { orderAddressSql } from '@jeffi/gst'
import { CANCEL_REASON_SQL, NEEDS_SHIP_SQL, TO_SHIP_SQL } from '@/lib/overviews/orders'
import { BUCKET_STATUSES, QUEUE_BUCKETS } from '@/lib/marketplace/queue-buckets'
import {
  ORDER_ALIASES,
  ORDER_FIELDS,
  ORDER_SOURCE_OPTIONS,
  ORDER_STATUS_OPTIONS,
  PAYMENT_MODE_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  SHIPMENT_STATUS_OPTIONS,
} from '../fields/orders'
import { localTime, STORE_TZ, worded } from './shared'
import { changedBy, lc, needs, wordsOf } from './columns'

type OrderKey = FieldKeys<typeof ORDER_FIELDS>

const items = (cond: string) => `EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND ${cond})`
const itemProducts = 'order_items oi JOIN products p ON p.id = oi.product_id'
const shipTo = (key: string) => `NULLIF(btrim(${orderAddressSql('o')}->>'${key}'), '')`
const returns = (cond = 'TRUE') => `EXISTS (SELECT 1 FROM return_requests rr WHERE rr.order_id = o.id AND ${cond})`
const mpOrder = (cond: string) => `EXISTS (SELECT 1 FROM marketplace_orders mo WHERE mo.order_id = o.id AND ${cond})`
const GOOGLE_CLICK = '(o.gclid IS NOT NULL OR o.gbraid IS NOT NULL OR o.wbraid IS NOT NULL)'
const META_CLICK = "COALESCE(o.meta_click_ids ? 'fbc' OR o.meta_click_ids ? 'fbclid', false)"

const SQL: Record<OrderKey, FieldSql> = {
  status: { kind: 'enum', expr: 'o.status' },
  payment_status: { kind: 'enum', expr: 'o.payment_status' },
  source: { kind: 'enum', expr: 'o.source' },

  created: { kind: 'date', expr: 'o.created_at' },
  shipped: { kind: 'date', expr: 'o.shipped_at' },
  delivered: { kind: 'date', expr: 'o.delivered_at' },
  amount: { kind: 'range', expr: 'o.total_amount' },
  discount: { kind: 'range', expr: 'o.discount_amount' },
  units: { kind: 'range', expr: '(SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = o.id)' },

  payment_mode: { kind: 'enum', expr: 'o.payment_mode' },
  payment_type: {
    kind: 'enum',
    virtual: {
      cod: "o.payment_mode = 'cod'",
      prepaid: "o.payment_mode NOT IN ('cod', 'credit')",
      credit: "o.payment_mode = 'credit'",
    },
  },
  gateway: {
    kind: 'values',
    lateral: { from: 'payments pay', link: 'pay.order_id = o.id', expr: 'pay.payment_gateway' },
  },
  coupon: {
    kind: 'values',
    fold: 'upper',
    lateral: {
      from: 'coupon_usage cu JOIN coupons c ON c.id = cu.coupon_id',
      link: 'cu.order_id = o.id',
      expr: 'c.code',
    },
  },
  has_coupon: { kind: 'bool', expr: 'EXISTS (SELECT 1 FROM coupon_usage cu WHERE cu.order_id = o.id)' },
  // COD cash collected on delivery but not yet remitted by Delhivery to the seller.
  cod_pending: {
    kind: 'flag',
    expr: "o.payment_mode = 'cod' AND o.payment_status = 'cod_collected' AND o.cod_remitted_at IS NULL",
  },
  payment_link: { kind: 'enum', expr: 'o.payment_link_status' },
  unpaid_stale: {
    kind: 'flag',
    expr: `o.payment_status = 'unpaid' AND o.payment_mode NOT IN ('cod', 'credit')
      AND o.status NOT IN ('cancelled', 'draft') AND o.created_at < NOW() - interval '1 day'`,
  },

  shipment_status: { kind: 'enum', expr: 'o.shipment_status' },
  awb: { kind: 'text', expr: 'o.awb_number', match: 'prefix' },
  rto: { kind: 'flag', expr: "o.shipment_status LIKE 'rto%'" },
  courier: { kind: 'bool', expr: `(${NEEDS_SHIP_SQL})` },
  late_to_ship: {
    kind: 'flag',
    expr: (ctx, bind) => `${TO_SHIP_SQL}
      AND COALESCE(o.confirmed_at, o.created_at) < NOW() - make_interval(days => ${bind(Number(ctx.handlingDays ?? 3))}::int)`,
  },
  overdue: {
    kind: 'flag',
    expr: `o.status IN ('shipped', 'out_for_delivery') AND o.estimated_delivery_date < (NOW() AT TIME ZONE ${STORE_TZ})::date`,
  },
  edd: { kind: 'date', expr: 'o.estimated_delivery_date', dateOnly: true },
  state: { kind: 'values', expr: shipTo('state') },
  city: { kind: 'values', expr: shipTo('city') },
  pincode: { kind: 'values', expr: shipTo('postal_code') },
  shipping_method: { kind: 'values', expr: 'o.shipping_method' },
  // Warehouse routing
  warehouse: { kind: 'values', expr: '(SELECT w.name FROM warehouses w WHERE w.id = o.warehouse_id)' },
  unassigned: { kind: 'flag', expr: 'o.warehouse_id IS NULL' },
  warehouse_differs: { kind: 'flag', expr: 'o.suggested_warehouse_id IS NOT NULL AND o.suggested_warehouse_id IS DISTINCT FROM o.warehouse_id' },
  // End warehouse routing

  customer: { kind: 'text', expr: ['o.customer_name', 'o.customer_email', 'o.customer_phone'] },
  // Razorpay payment / order ids and refund ids, wherever a payment, an order edit or a variant change keeps them.
  txn: {
    kind: 'custom',
    build: (q, bind) => {
      const id = bind(String(q.txn).trim())
      const inRefunds = (col: string) => `COALESCE(${col}, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('id', ${id}::text))`
      return `(EXISTS (SELECT 1 FROM payments pm WHERE pm.order_id = o.id AND (pm.transaction_id = ${id}
          OR pm.gateway_response->>'razorpay_payment_id' = ${id} OR pm.gateway_response->>'razorpay_order_id' = ${id}
          OR pm.gateway_response->'refund'->>'id' = ${id} OR ${inRefunds("pm.gateway_response->'partial_refunds'")}))
        OR EXISTS (SELECT 1 FROM order_adjustments oa WHERE oa.order_id = o.id
          AND (oa.razorpay_payment_id = ${id} OR ${inRefunds('oa.refunds')}))
        OR EXISTS (SELECT 1 FROM variant_change_requests vc WHERE vc.order_id = o.id
          AND (vc.razorpay_payment_id = ${id} OR vc.refund_id = ${id})))`
    },
  },
  customer_type: {
    kind: 'enum',
    virtual: {
      guest: 'NOT EXISTS (SELECT 1 FROM users u WHERE u.id = o.user_id AND u.is_guest IS NOT TRUE)',
      business: "EXISTS (SELECT 1 FROM users u WHERE u.id = o.user_id AND u.user_type = 'business')",
      registered:
        "EXISTS (SELECT 1 FROM users u WHERE u.id = o.user_id AND u.is_guest IS NOT TRUE AND u.user_type IS DISTINCT FROM 'business')",
    },
  },
  tag: { kind: 'values', lateral: { from: 'customer_tags ct', link: 'ct.user_id = o.user_id', expr: 'ct.tag' } },
  flagged: { kind: 'flag', expr: 'EXISTS (SELECT 1 FROM users u WHERE u.id = o.user_id AND u.is_flagged)' },
  first_order: {
    kind: 'bool',
    expr: `o.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM orders o2 WHERE o2.user_id = o.user_id
      AND o2.created_at < o.created_at AND o2.status NOT IN ('draft', 'cancelled'))`,
  },
  b2b: { kind: 'bool', expr: isB2b('o') },

  product: { kind: 'values', lateral: { from: 'order_items oi', link: 'oi.order_id = o.id', expr: 'oi.product_name' } },
  sku: {
    kind: 'values',
    fold: 'upper',
    lateral: { from: 'order_items oi', link: 'oi.order_id = o.id', expr: 'oi.product_sku' },
  },
  brand: {
    kind: 'values',
    lateral: { from: `${itemProducts} JOIN brands b ON b.id = p.brand_id`, link: 'oi.order_id = o.id', expr: 'b.name' },
  },
  // A parent category matches its children's items too.
  category: {
    kind: 'values',
    lateral: {
      from: `${itemProducts} JOIN categories c ON c.id = p.category_id LEFT JOIN categories pc ON pc.id = c.parent_category_id`,
      link: 'oi.order_id = o.id',
      expr: ['c.name', 'pc.name'],
    },
  },
  hsn: {
    kind: 'values',
    fold: 'upper',
    lateral: { from: 'order_items oi', link: 'oi.order_id = o.id', expr: 'oi.hsn_code' },
  },
  gst_rate: {
    kind: 'enum',
    expr: 'oi.gst_rate',
    cast: 'numeric',
    exists: { from: 'order_items oi', link: 'oi.order_id = o.id' },
  },
  digital: {
    kind: 'enum',
    virtual: {
      any: items('oi.is_digital'),
      only: `${items('oi.is_digital')} AND NOT ${items('oi.is_digital IS NOT TRUE')}`,
      none: `NOT ${items('oi.is_digital')}`,
    },
  },

  invoiced: { kind: 'bool', expr: 'o.invoice_number IS NOT NULL' },
  invoice: { kind: 'date', expr: 'o.invoice_date' },
  irn_status: { kind: 'enum', expr: 'o.irn_status' },
  eway: { kind: 'bool', expr: 'o.eway_bill_no IS NOT NULL' },
  igst: { kind: 'bool', expr: 'COALESCE(o.is_igst, false)' },

  return_type: {
    kind: 'enum',
    virtual: { any: returns(), refund: returns("rr.type = 'refund'"), replacement: returns("rr.type = 'replacement'") },
  },
  return_status: {
    kind: 'enum',
    expr: 'rr.status',
    exists: { from: 'return_requests rr', link: 'rr.order_id = o.id' },
  },
  replacement_order: { kind: 'bool', expr: 'o.original_order_id IS NOT NULL' },
  subscription: { kind: 'bool', expr: 'o.subscription_id IS NOT NULL' },
  order_type: { kind: 'enum', expr: 'o.order_type' },
  edited: {
    kind: 'bool',
    expr: "EXISTS (SELECT 1 FROM order_adjustments oa WHERE oa.order_id = o.id AND oa.status = 'applied')",
  },
  cancel_reason: { kind: 'enum', expr: `(CASE WHEN o.status = 'cancelled' THEN ${CANCEL_REASON_SQL} END)` },

  utm_source: { kind: 'values', expr: 'o.utm_source' },
  utm_medium: { kind: 'values', expr: 'o.utm_medium' },
  utm_campaign: { kind: 'values', expr: 'o.utm_campaign' },
  ad_click: {
    kind: 'enum',
    virtual: { google: GOOGLE_CLICK, meta: META_CLICK, none: `NOT ${GOOGLE_CLICK} AND NOT ${META_CLICK}` },
  },

  external_id: { kind: 'text', expr: 'o.external_order_id', match: 'prefix' },
  mp_stage: {
    kind: 'enum',
    virtual: Object.fromEntries(QUEUE_BUCKETS.map(b => [b, mpOrder(`mo.status IN (${BUCKET_STATUSES[b].map(s => `'${s}'`).join(', ')})`)])),
  },
  fulfillment: {
    kind: 'enum',
    virtual: {
      AFN: mpOrder("mo.channel = 'amazon' AND mo.logistics = 'fba'"),
      MFN: mpOrder("mo.channel = 'amazon' AND mo.logistics <> 'fba'"),
    },
  },
  prime: { kind: 'bool', expr: mpOrder("mo.channel = 'amazon' AND (mo.raw->>'IsPrime') = 'true'") },
}

export const ORDER_SORTS: Record<string, string> = {
  order_number: 'o.order_number',
  external_id: 'o.external_order_id',
  customer: 'o.customer_name',
  date: 'o.created_at',
  edd: 'o.estimated_delivery_date',
  total: 'o.total_amount',
  status: 'o.status',
  payment: 'o.payment_status',
  source: 'o.source',
  shipped: 'o.shipped_at',
  delivered: 'o.delivered_at',
}

const col = (key: string, label: string, sql: string): ExportColumn => ({ key, label, sql })

// A manual method by the name the shopper chose it by, as the order's page and mails call it ("SEPA transfer").
const MANUAL_METHOD_NAME = `(SELECT NULLIF(btrim(p.gateway_response->'method'->>'name'), '') FROM payments p
  WHERE p.order_id = o.id AND p.payment_gateway = 'manual_method' ORDER BY p.created_at DESC LIMIT 1)`

// One row per order, in IST, for accounts and ops spreadsheets.
const EXPORT_COLUMNS: ExportColumn[] = [
  col('order_number', 'Order no', 'o.order_number'),
  col('external_order_id', 'Marketplace order ID', 'o.external_order_id'),
  col('date', 'Date', localTime('o.created_at')),
  col('status', 'Status', worded('o.status', ORDER_STATUS_OPTIONS)),
  col('payment_status', 'Payment status', worded('o.payment_status', PAYMENT_STATUS_OPTIONS)),
  col(
    'payment_mode',
    'Payment mode',
    `COALESCE(CASE WHEN o.payment_mode = 'manual_method' THEN ${MANUAL_METHOD_NAME} END, ${worded('o.payment_mode', PAYMENT_MODE_OPTIONS)})`
  ),
  col('shipment_status', 'Shipment status', worded('o.shipment_status', SHIPMENT_STATUS_OPTIONS)),
  col('source', 'Source', worded('o.source', ORDER_SOURCE_OPTIONS)),
  col('customer', 'Customer', buyerName('o')),
  col('email', 'Email', 'o.customer_email'),
  col('phone', 'Phone', 'o.customer_phone'),
  col(
    'customer_type',
    'Customer type',
    `COALESCE((SELECT CASE WHEN u.user_type = 'business' THEN 'Business' WHEN u.is_guest IS NOT TRUE THEN 'Registered' END
      FROM users u WHERE u.id = o.user_id), 'Guest')`
  ),
  col('units', 'Units', '(SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = o.id)'),
  col('subtotal', 'Subtotal', 'o.subtotal'),
  col('discount', 'Discount', 'o.discount_amount'),
  col('shipping', 'Shipping', 'o.shipping_amount'),
  col('taxable', 'Taxable value', netAmount('o')),
  col('cgst', 'CGST', 'o.cgst_amount'),
  col('sgst', 'SGST', 'o.sgst_amount'),
  col('igst', 'IGST', 'o.igst_amount'),
  col('tax', 'Total tax', 'o.tax_amount'),
  col('total', 'Order total', 'o.total_amount'),
  col(
    'coupons',
    'Coupons',
    `(SELECT string_agg(DISTINCT c.code, ', ') FROM coupon_usage cu JOIN coupons c ON c.id = cu.coupon_id WHERE cu.order_id = o.id)`
  ),
  col('state', 'State', shipTo('state')),
  col('city', 'City', shipTo('city')),
  col('pincode', 'Pincode', shipTo('postal_code')),
  col('awb', 'AWB', 'o.awb_number'),
  col('shipped', 'Shipped', localTime('o.shipped_at')),
  col('delivered', 'Delivered', localTime('o.delivered_at')),
  col('invoice_number', 'Invoice no', 'o.invoice_number'),
  col('invoice_date', 'Invoice date', localTime('o.invoice_date', 'day')),
  col('irn_status', 'IRN status', 'o.irn_status'),
  col('gstin', 'Buyer GSTIN', buyerTaxId('o')),
  col('utm_source', 'UTM source', 'o.utm_source'),
  col('utm_medium', 'UTM medium', 'o.utm_medium'),
  col('utm_campaign', 'UTM campaign', 'o.utm_campaign'),
]

export const ORDERS_ENTITY: FilterEntity<OrderKey> = {
  key: 'orders',
  scope: 'orders:read',
  noun: 'Orders',
  root: 'orders',
  alias: 'o',
  columns: [
    lc('updated_at', 'o.updated_at', 'datetime'),
    changedBy(['orders', 'order'], 'o.id'),
    // Shown in the status window, for those who may change the order.
    ...needs('orders:write', lc('payment_mode', 'o.payment_mode', 'word', { label: 'payment_method', words: wordsOf(PAYMENT_MODE_OPTIONS) })),
    lc('shipment_status', 'o.shipment_status', 'word', { words: 'status.shipment' }),
    lc('city', shipTo('city')),
    lc('state', shipTo('state')),
    lc('pincode', shipTo('postal_code')),
    lc('email', 'o.customer_email'),
    lc('units', '(SELECT COALESCE(SUM(lco.quantity), 0) FROM order_items lco WHERE lco.order_id = o.id)', 'number', { sort: false }),
    lc('discount', 'o.discount_amount', 'money'),
    lc('shipping', 'o.shipping_amount', 'money'),
    lc('tax', 'o.tax_amount', 'money'),
    lc('awb', 'o.awb_number'),
    lc('shipped', 'o.shipped_at', 'datetime', { label: 'shipped_at' }),
    lc('delivered', 'o.delivered_at', 'datetime', { label: 'delivered_at' }),
    // On the invoice, not on the order's page.
    ...needs('invoices:read', lc('gstin', buyerTaxId('o'), 'text', { label: 'buyer_tax_id' })),
  ],
  base: ["o.status IS DISTINCT FROM 'draft'"],
  fields: ORDER_FIELDS,
  sql: SQL,
  period: 'created',
  aliases: ORDER_ALIASES,
  search: {
    build: (q, idx) =>
      buildVectorSearchClause(
        q,
        'o.search_vector',
        ['o.customer_name'],
        ['o.order_number', 'o.invoice_number', 'o.external_order_id'],
        idx,
        'simple'
      ),
  },
  sorts: ORDER_SORTS,
  defaultSql: 'o.created_at DESC',
  tiebreak: 'o.id DESC',
  facets: true,
  export: { columns: EXPORT_COLUMNS, keyset: ['o.created_at', 'o.id'] },
  context: async q => {
    if (!q.late_to_ship) return {}
    const [{ getBusinessValues }, { eddSettingsFromValues }] = await Promise.all([
      import('@/lib/catalog/site-controls'),
      import('@/lib/shipping/edd'),
    ])
    return { handlingDays: eddSettingsFromValues(await getBusinessValues().catch(() => null)).handlingDays }
  },
}
