import { STORE_TZ, type Cube, type Measure } from './types'

// Stock and purchasing values of the catalogue pages (labels, scan, inventory, purchase orders, suppliers) the catalog had no measure for.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

const STORE_TODAY = `(NOW() AT TIME ZONE ${STORE_TZ})::date`

export const batchesCube: Cube = {
  id: 'batches',
  scope: 'labels:read',
  from: 'product_batches pb',
  time: { created: { sql: 'pb.created_at', type: 'ts' }, expiry: { sql: 'pb.expiry_date', type: 'date' } },
  joins: { p: 'JOIN products p ON p.id = pb.product_id' },
  dims: { product: { sql: 'pb.product_id::text', name: 'p.name', kind: 'text', label: 'product', joins: ['p'] } },
}

export const serialsCube: Cube = {
  id: 'serials',
  scope: 'quick_scan:read',
  from: 'product_serials ps',
  time: {
    received: { sql: 'ps.received_at', type: 'ts' },
    sold: { sql: 'ps.sold_at', type: 'ts' },
    returned: { sql: 'ps.returned_at', type: 'ts' },
  },
  joins: { p: 'LEFT JOIN products p ON p.id = ps.product_id' },
  dims: {
    status: { sql: 'ps.status', kind: 'text', label: 'stockStatus' },
    product: { sql: 'ps.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] },
  },
}

export const stockPageCubes: Cube[] = [batchesCube, serialsCube]

const NO_CODE = `NULLIF(TRIM(p.barcode), '') IS NULL AND NULLIF(TRIM(p.gtin), '') IS NULL`
const RAISED = `COALESCE(po.status, '') NOT IN ('draft', 'cancelled')`
const PO_OPEN = `po.status IN ('draft', 'sent', 'partial')`

export const stockPageMeasures: Measure[] = [
  // Labels (lib/overviews/labels): batches as they came in, those running out of date, products without a code.
  m('batches', 'received', 'stock', 'COUNT(*)', 'count', 'created', { joins: ['p'] }),
  m('batches', 'expiring', 'stock', `COUNT(*) FILTER (WHERE pb.quantity_remaining > 0 AND pb.expiry_date IS NOT NULL AND pb.expiry_date <= ${STORE_TODAY} + 30)`, 'count', null, { better: 'down' }),
  m('serials', 'received', 'stock', 'COUNT(*)', 'count', 'received', { scope: 'labels:read' }),
  // Scan (lib/overviews/scan): serial units in stock, sold and returned.
  m('serials', 'in_stock', 'stock', `COUNT(*) FILTER (WHERE ps.status = 'in_stock')`, 'count', null),
  m('serials', 'sold', 'stock', 'COUNT(*)', 'count', 'sold'),
  m('serials', 'returned', 'stock', 'COUNT(*)', 'count', 'returned', { better: 'down' }),
  m('products', 'no_barcode', 'products', `COUNT(*) FILTER (WHERE p.is_active AND ${NO_CODE})`, 'count', null, { scope: 'labels:read', better: 'down' }),
  m('products', 'barcode_share', 'products', `(COUNT(*) FILTER (WHERE p.is_active AND NOT (${NO_CODE})))::numeric / NULLIF(COUNT(*) FILTER (WHERE p.is_active), 0)`, 'pct', null, { scope: 'quick_scan:read' }),
  // Purchase orders (lib/overviews/purchase-orders, suppliers, the inventory overview): raised leaves out drafts and cancelled ones.
  m('purchases', 'raised_value', 'purchasing', `COALESCE(SUM(po.total_amount) FILTER (WHERE ${RAISED}), 0)`, 'money', 'ordered'),
  m('purchases', 'raised_avg', 'purchasing', `COALESCE(SUM(po.total_amount) FILTER (WHERE ${RAISED}), 0) / NULLIF(COUNT(*) FILTER (WHERE ${RAISED}), 0)`, 'money', 'ordered'),
  m('purchases', 'open', 'purchasing', `COUNT(*) FILTER (WHERE ${PO_OPEN})`, 'count', null),
  m('purchases', 'open_value', 'purchasing', `COALESCE(SUM(po.total_amount) FILTER (WHERE ${PO_OPEN}), 0)`, 'money', null),
  m('purchases', 'overdue', 'purchasing', `COUNT(*) FILTER (WHERE po.status IN ('sent', 'partial') AND po.expected_date < ${STORE_TODAY})`, 'count', null, { better: 'down' }),
  m('receipts', 'value', 'purchasing', 'COALESCE(SUM((SELECT SUM(gi.quantity_received * gi.unit_cost) FROM grn_items gi WHERE gi.grn_id = g.id)), 0)', 'money', 'received'),
]
