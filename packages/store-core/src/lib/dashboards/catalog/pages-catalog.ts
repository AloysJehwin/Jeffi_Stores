import { INACTIVE_ORDER, LINE_COST, LINE_NET, ORDER_DATE } from '@/lib/overviews/catalog'
import { linesCube } from './sales'
import type { Cube, Measure } from './types'

// Product sales as the catalogue pages count them (lib/overviews/catalog soldLines): lines of paid
// orders that were not cancelled or returned, dated by invoice date, else order date.

export const soldCube: Cube = {
  id: 'sold',
  scope: 'products:read',
  from: 'order_items oi JOIN orders o ON o.id = oi.order_id',
  where: `o.payment_status = 'paid' AND o.status NOT IN ${INACTIVE_ORDER}`,
  time: { invoiced: { sql: ORDER_DATE, type: 'ts' } },
  joins: {
    p: 'LEFT JOIN products p ON p.id = oi.product_id',
    pv: 'LEFT JOIN product_variants pv ON pv.id = oi.variant_id',
    c: 'LEFT JOIN categories c ON c.id = p.category_id',
    b: 'LEFT JOIN brands b ON b.id = p.brand_id',
  },
  dims: { product: linesCube.dims.product, category: linesCube.dims.category, brand: linesCube.dims.brand },
}

const s = (id: string, expr: string, format: Measure['format'], extra: Partial<Measure> = {}): Measure => ({
  id: `sold.${id}`,
  cube: 'sold',
  group: 'products',
  expr,
  format,
  time: 'invoiced',
  ...extra,
})

const COSTED_NET = `SUM(${LINE_NET}) FILTER (WHERE ${LINE_COST} IS NOT NULL)`
const COST = `SUM(${LINE_COST})`

export const catalogPageCubes: Cube[] = [soldCube]

export const catalogPageMeasures: Measure[] = [
  s('sales', 'COALESCE(SUM(oi.total_price), 0)', 'money'),
  s('units', 'COALESCE(SUM(oi.quantity), 0)', 'count'),
  // Margin on the lines with a cost price; none without a costed sale and a cost (margin() in lib/overviews/catalog).
  s('margin', `CASE WHEN ${COSTED_NET} > 0 AND ${COST} > 0 THEN (${COSTED_NET} - ${COST}) / ${COSTED_NET} END`, 'pct', { joins: ['p', 'pv'] }),
  // The products list: products switched off (total less active).
  { id: 'products.inactive', cube: 'products', group: 'products', expr: 'COUNT(*) FILTER (WHERE p.is_active IS NOT TRUE)', format: 'count', time: null },
]
