import { PRICE_KINDS, isBuying, isPercent, isSupplierKind, type PriceKind } from '@/lib/catalog/price-versions-shared'
import { productsCube } from './stock'
import type { Cube, Dim, Measure } from './types'

// Changes of prices (table price_versions). What the store pays is a cube of its own behind the purchasing scope, so no
// filter or dimension of the shop's prices reaches it.

export const BUYING_KINDS: PriceKind[] = PRICE_KINDS.filter((k) => isBuying(k) || isSupplierKind(k))
export const SHOP_KINDS: PriceKind[] = PRICE_KINDS.filter((k) => !BUYING_KINDS.includes(k))
export const DIRECTIONS = ['raised', 'lowered', 'ended', 'back', 'discount_up', 'discount_down', 'currency']

const list = (kinds: PriceKind[]) => kinds.map((k) => `'${k}'`).join(', ')
const LINE = 'product_id, variant_id, sub_variant_id, kind, scope'

// Each version beside the one before it, as linesOf (price-versions-shared) counts them: a save that wrote a price twice
// counts by its last word, and `known` is how many prices the item had before this one.
const versions = (kinds: PriceKind[]) => `(SELECT s.*, LAG(s.value) OVER line AS was, LAG(s.currency) OVER line AS was_currency,
    COUNT(s.value) OVER (line ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS known
  FROM (SELECT ${LINE}, scope_name, value, currency, admin_id, actor, change_id, recorded_at, id,
          LEAD(change_id) OVER (PARTITION BY ${LINE} ORDER BY recorded_at, id) AS next_save
        FROM price_versions WHERE kind IN (${list(kinds)})) s
  WHERE s.change_id IS NULL OR s.next_save IS DISTINCT FROM s.change_id
  WINDOW line AS (PARTITION BY ${LINE} ORDER BY recorded_at, id)) x
  JOIN products p ON p.id = x.product_id`

const OWN = '(SELECT public.store_currency())'
// A discount goes up or down in points, none being 0; two currencies don't compare.
const DIRECTION = `CASE
  WHEN x.kind IN (${list(PRICE_KINDS.filter(isPercent))}) THEN CASE WHEN COALESCE(x.value, 0) > COALESCE(x.was, 0) THEN 'discount_up' ELSE 'discount_down' END
  WHEN x.value IS NULL THEN 'ended'
  WHEN x.was IS NULL THEN 'back'
  WHEN COALESCE(x.currency, ${OWN}) <> COALESCE(x.was_currency, ${OWN}) THEN 'currency'
  WHEN x.value > x.was THEN 'raised' ELSE 'lowered' END`
const RAISED = `${DIRECTION} = 'raised'`
const LOWERED = `${DIRECTION} = 'lowered'`
const CHANGE = '(x.value - x.was) / NULLIF(x.was, 0)'

const priceCube = (id: string, scope: string, kinds: PriceKind[], dims: Record<string, Dim>): Cube => ({
  id,
  scope,
  from: versions(kinds),
  // The first price is no change, and a draft's prices were never asked of anyone.
  where: 'x.known > 0 AND x.value IS DISTINCT FROM x.was AND p.is_draft IS NOT TRUE',
  time: { changed: { sql: 'x.recorded_at', type: 'ts' } },
  joins: {
    ...productsCube.joins,
    who: 'LEFT JOIN admins ad ON ad.id = x.admin_id LEFT JOIN users u ON u.id = ad.user_id',
  },
  dims: {
    ...dims,
    price_direction: { sql: DIRECTION, kind: 'enum', label: 'priceDirection', values: DIRECTIONS },
    product: { sql: 'x.product_id::text', name: 'p.name', kind: 'text', label: 'product' },
    category: productsCube.dims.category,
    brand: productsCube.dims.brand,
    changed_by: {
      sql: `COALESCE(x.admin_id::text, x.actor, '-')`,
      name: `COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email, x.actor, '-')`,
      kind: 'text',
      label: 'changedBy',
      joins: ['who'],
    },
  },
})

// The kinds go by two names: a dashboard's filter on selling prices then leaves the buying prices beside them alone.
export const priceChangesCube = priceCube('price_changes', 'products:read', SHOP_KINDS, {
  price_kind: { sql: 'x.kind', kind: 'enum', label: 'priceKind', values: SHOP_KINDS },
})

export const costChangesCube = priceCube('cost_changes', 'inventory:read', BUYING_KINDS, {
  cost_kind: { sql: 'x.kind', kind: 'enum', label: 'priceKind', values: BUYING_KINDS },
  supplier: {
    sql: `CASE WHEN x.kind LIKE 'supplier%' THEN x.scope ELSE 'none' END`,
    name: `CASE WHEN x.kind LIKE 'supplier%' THEN COALESCE(x.scope_name, x.scope) ELSE 'No supplier' END`,
    kind: 'text',
    label: 'supplier',
  },
})

const c = (cube: string, group: string, id: string, expr: string, format: Measure['format'], extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time: 'changed',
  ...extra,
})

export const priceChangeMeasures: Measure[] = [
  c('price_changes', 'prices', 'count', 'COUNT(*)', 'count'),
  c('price_changes', 'prices', 'raised', `COUNT(*) FILTER (WHERE ${RAISED})`, 'count'),
  c('price_changes', 'prices', 'lowered', `COUNT(*) FILTER (WHERE ${LOWERED})`, 'count', { better: 'down' }),
  c('price_changes', 'prices', 'avg_change', `AVG(${CHANGE}) FILTER (WHERE ${DIRECTION} IN ('raised', 'lowered'))`, 'pct'),
  c('price_changes', 'prices', 'products', 'COUNT(DISTINCT x.product_id)', 'count'),
]

export const costChangeMeasures: Measure[] = [
  c('cost_changes', 'purchasing', 'count', 'COUNT(*)', 'count', { better: 'down' }),
  c('cost_changes', 'purchasing', 'raised', `COUNT(*) FILTER (WHERE ${RAISED})`, 'count', { better: 'down' }),
  c('cost_changes', 'purchasing', 'lowered', `COUNT(*) FILTER (WHERE ${LOWERED})`, 'count'),
  c('cost_changes', 'purchasing', 'avg_rise', `AVG(${CHANGE}) FILTER (WHERE ${RAISED})`, 'pct', { better: 'down' }),
  c('cost_changes', 'purchasing', 'products', 'COUNT(DISTINCT x.product_id)', 'count', { better: 'down' }),
]
