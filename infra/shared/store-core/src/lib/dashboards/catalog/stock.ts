import { boughtAt } from '@jeffi/api-contracts/src/made-by-us'
import type { Cube, Measure } from './types'
import { PRODUCT_SHELF_SQL } from '@/lib/filters/entities/inventory'
import { LEDGER_REFERENCE } from '@/lib/filters/entities/shared'
import { EFFECTIVE_PRICE_SQL } from '@/lib/queries/shared'

// Catalogue, stock, purchasing and returns.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

const productDims = {
  category: { sql: `COALESCE(c.id::text, 'none')`, name: `COALESCE(c.name, 'Uncategorised')`, kind: 'text' as const, label: 'category', joins: ['c'] },
  brand: { sql: `COALESCE(b.id::text, 'none')`, name: `COALESCE(b.name, 'No brand')`, kind: 'text' as const, label: 'brand', joins: ['b'] },
}

export const productsCube: Cube = {
  id: 'products',
  scope: 'products:read',
  from: 'products p',
  where: 'p.is_draft IS NOT TRUE',
  time: { created: { sql: 'p.created_at', type: 'ts' } },
  joins: {
    c: 'LEFT JOIN categories c ON c.id = p.category_id',
    b: 'LEFT JOIN brands b ON b.id = p.brand_id',
  },
  dims: {
    product: { sql: 'p.id::text', name: 'p.name', kind: 'text', label: 'product' },
    ...productDims,
    active: { sql: 'COALESCE(p.is_active, false)', kind: 'bool', label: 'active' },
    stock_status: { sql: `COALESCE(NULLIF(p.stock_status, ''), 'unknown')`, kind: 'text', label: 'stockStatus' },
    data_source: { sql: `COALESCE(NULLIF(p.data_source, ''), 'manual')`, kind: 'text', label: 'dataSource' },
    variants: { sql: 'COALESCE(p.has_variants, false)', kind: 'bool', label: 'hasVariants' },
  },
}

const OUT = `COALESCE(p.inventory_quantity, 0) <= 0`
const LOW = `COALESCE(p.inventory_quantity, 0) > 0 AND p.low_stock_threshold IS NOT NULL AND p.inventory_quantity <= p.low_stock_threshold`

export const productMeasures: Measure[] = [
  m('products', 'total', 'products', 'COUNT(*)', 'count', null),
  m('products', 'active', 'products', 'COUNT(*) FILTER (WHERE p.is_active)', 'count', null),
  m('products', 'added', 'products', 'COUNT(*)', 'count', 'created'),
  m('products', 'out_of_stock', 'stock', `COUNT(*) FILTER (WHERE p.is_active AND ${OUT})`, 'count', null, { scope: 'inventory:read', better: 'down' }),
  m('products', 'low_stock', 'stock', `COUNT(*) FILTER (WHERE p.is_active AND ${LOW})`, 'count', null, { scope: 'inventory:read', better: 'down' }),
  m('products', 'stock_units', 'stock', 'COALESCE(SUM(GREATEST(p.inventory_quantity, 0)), 0)', 'number', null, { scope: 'inventory:read' }),
  m('products', 'stock_value_cost', 'stock', `COALESCE(SUM(GREATEST(p.inventory_quantity, 0) * COALESCE(${boughtAt('p.cost_price', { v: null })}, 0)), 0)`, 'money', null, { scope: 'inventory:read' }),
  m('products', 'stock_value_price', 'stock', `COALESCE(SUM(${PRODUCT_SHELF_SQL}), 0)`, 'money', null, { scope: 'inventory:read' }),
  m('products', 'avg_price', 'products', `AVG(${EFFECTIVE_PRICE_SQL}) FILTER (WHERE p.is_active)`, 'money', null),
  m('products', 'sales_count', 'products', 'COALESCE(SUM(p.sales_count), 0)', 'count', null),
]

export const viewsCube: Cube = {
  id: 'views',
  scope: 'traffic:read',
  from: 'product_views pv',
  time: { created: { sql: 'pv.created_at', type: 'ts' } },
  joins: {
    p: 'LEFT JOIN products p ON p.id = pv.product_id',
    c: 'LEFT JOIN categories c ON c.id = p.category_id',
    b: 'LEFT JOIN brands b ON b.id = p.brand_id',
  },
  dims: {
    product: { sql: 'pv.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] },
    category: { ...productDims.category, joins: ['p', 'c'] },
    brand: { ...productDims.brand, joins: ['p', 'b'] },
    signed_in: { sql: '(pv.user_id IS NOT NULL)', kind: 'bool', label: 'signedIn' },
  },
}

export const viewMeasures: Measure[] = [
  m('views', 'views', 'traffic', 'COUNT(*)', 'count', 'created'),
  m('views', 'viewers', 'traffic', 'COUNT(DISTINCT COALESCE(pv.user_id::text, pv.session_id))', 'count', 'created'),
  m('views', 'products_viewed', 'traffic', 'COUNT(DISTINCT pv.product_id)', 'count', 'created'),
]

export const cartsCube: Cube = {
  id: 'carts',
  scope: 'orders:read',
  from: 'cart_items ci',
  time: { added: { sql: 'ci.created_at', type: 'ts' } },
  joins: { p: 'LEFT JOIN products p ON p.id = ci.product_id' },
  dims: {
    product: { sql: 'ci.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] },
    saved: { sql: 'COALESCE(ci.saved_for_later, false)', kind: 'bool', label: 'savedForLater' },
  },
}

export const cartMeasures: Measure[] = [
  m('carts', 'adds', 'funnel', 'COUNT(*)', 'count', 'added'),
  m('carts', 'open_carts', 'funnel', 'COUNT(DISTINCT ci.user_id) FILTER (WHERE ci.saved_for_later IS NOT TRUE)', 'count', null),
  m('carts', 'open_value', 'funnel', 'COALESCE(SUM(ci.price_at_addition * ci.quantity) FILTER (WHERE ci.saved_for_later IS NOT TRUE), 0)', 'money', null),
]

export const wishlistCube: Cube = {
  id: 'wishlist',
  scope: 'customers:read',
  from: 'wishlist_items wi',
  time: { added: { sql: 'wi.created_at', type: 'ts' } },
  joins: { p: 'LEFT JOIN products p ON p.id = wi.product_id' },
  dims: { product: { sql: 'wi.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] } },
}

export const wishlistMeasures: Measure[] = [
  m('wishlist', 'adds', 'funnel', 'COUNT(*)', 'count', 'added'),
  m('wishlist', 'saved', 'funnel', 'COUNT(*)', 'count', null),
]

export const movesCube: Cube = {
  id: 'moves',
  scope: 'inventory:read',
  from: 'inventory_transactions it',
  time: { created: { sql: 'it.created_at', type: 'ts' } },
  joins: { p: 'LEFT JOIN products p ON p.id = it.product_id' },
  dims: {
    type: { sql: `COALESCE(it.transaction_type, 'other')`, kind: 'text', label: 'movementType' },
    reference: { sql: `COALESCE(${LEDGER_REFERENCE}, 'manual')`, kind: 'text', label: 'reference' },
    product: { sql: 'it.product_id::text', name: `COALESCE(p.name, 'Deleted product')`, kind: 'text', label: 'product', joins: ['p'] },
  },
}

export const moveMeasures: Measure[] = [
  m('moves', 'stock_in', 'stock', 'COALESCE(SUM(it.quantity_change) FILTER (WHERE it.quantity_change > 0), 0)', 'number', 'created'),
  m('moves', 'stock_out', 'stock', 'COALESCE(-SUM(it.quantity_change) FILTER (WHERE it.quantity_change < 0), 0)', 'number', 'created'),
  m('moves', 'net', 'stock', 'COALESCE(SUM(it.quantity_change), 0)', 'number', 'created'),
  m('moves', 'count', 'stock', 'COUNT(*)', 'count', 'created'),
]

export const purchasesCube: Cube = {
  id: 'purchases',
  scope: 'inventory:read',
  from: 'purchase_orders po',
  time: {
    ordered: { sql: 'po.order_date', type: 'date' },
    expected: { sql: 'po.expected_date', type: 'date' },
  },
  joins: { s: 'LEFT JOIN suppliers s ON s.id = po.supplier_id' },
  dims: {
    status: { sql: `COALESCE(po.status, 'draft')`, kind: 'text', label: 'poStatus' },
    supplier: { sql: `COALESCE(po.supplier_id::text, 'none')`, name: `COALESCE(s.name, 'No supplier')`, kind: 'text', label: 'supplier', joins: ['s'] },
  },
}

export const purchaseMeasures: Measure[] = [
  m('purchases', 'count', 'purchasing', 'COUNT(*)', 'count', 'ordered'),
  m('purchases', 'value', 'purchasing', 'COALESCE(SUM(po.total_amount), 0)', 'money', 'ordered'),
  m('purchases', 'tax', 'purchasing', 'COALESCE(SUM(po.tax_amount), 0)', 'money', 'ordered'),
  m('purchases', 'avg_value', 'purchasing', 'AVG(po.total_amount)', 'money', 'ordered'),
  m('purchases', 'due', 'purchasing', 'COUNT(*)', 'count', 'expected'),
]

export const receiptsCube: Cube = {
  id: 'receipts',
  scope: 'inventory:read',
  from: 'grns g',
  time: { received: { sql: 'g.received_date', type: 'date' } },
  joins: { s: 'LEFT JOIN suppliers s ON s.id = g.supplier_id' },
  dims: { supplier: { sql: `COALESCE(g.supplier_id::text, 'none')`, name: `COALESCE(s.name, 'No supplier')`, kind: 'text', label: 'supplier', joins: ['s'] } },
}

export const receiptMeasures: Measure[] = [m('receipts', 'count', 'purchasing', 'COUNT(*)', 'count', 'received')]

export const suppliersCube: Cube = {
  id: 'suppliers',
  scope: 'inventory:read',
  from: 'suppliers sp',
  time: { created: { sql: 'sp.created_at', type: 'ts' } },
  dims: { active: { sql: 'COALESCE(sp.is_active, false)', kind: 'bool', label: 'active' } },
}

export const supplierMeasures: Measure[] = [
  m('suppliers', 'active', 'purchasing', 'COUNT(*) FILTER (WHERE sp.is_active)', 'count', null),
  m('suppliers', 'added', 'purchasing', 'COUNT(*)', 'count', 'created'),
]

// Returns and replacements share return_requests (type 'refund' | 'replacement').
export const returnsCube: Cube = {
  id: 'returns',
  scope: 'returns:read',
  from: 'return_requests rr',
  where: `rr.type = 'refund'`,
  time: { created: { sql: 'rr.created_at', type: 'ts' }, resolved: { sql: 'rr.resolved_at', type: 'ts' } },
  dims: {
    status: { sql: `COALESCE(rr.status, 'pending')`, kind: 'text', label: 'returnStatus' },
    reason: { sql: `COALESCE(NULLIF(rr.reason, ''), 'Unknown')`, kind: 'text', label: 'reason' },
    condition: { sql: `COALESCE(rr.valuation_condition, 'unvalued')`, kind: 'text', label: 'condition' },
  },
}

export const replacementsCube: Cube = { ...returnsCube, id: 'replacements', scope: 'replacements:read', where: `rr.type = 'replacement'` }

const requestMeasures = (cube: 'returns' | 'replacements'): Measure[] => [
  m(cube, 'requests', 'returns', 'COUNT(*)', 'count', 'created', { better: 'down' }),
  m(cube, 'resolved', 'returns', `COUNT(*) FILTER (WHERE rr.status IN ('completed', 'rejected'))`, 'count', 'resolved'),
  m(cube, 'approved', 'returns', `COUNT(*) FILTER (WHERE rr.status = 'completed')`, 'count', 'resolved'),
  m(cube, 'resolution_days', 'returns', `AVG(EXTRACT(EPOCH FROM rr.resolved_at - rr.created_at) / 86400) FILTER (WHERE rr.status IN ('completed', 'rejected'))`, 'days', 'resolved', { better: 'down' }),
  m(cube, 'open', 'returns', `COUNT(*) FILTER (WHERE rr.status NOT IN ('completed', 'rejected', 'cancelled'))`, 'count', null, { better: 'down' }),
]

export const returnMeasures = [...requestMeasures('returns'), ...requestMeasures('replacements')]
