import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { addressFormat } from '@/lib/shared/address-formats'
import { getStoreRegion } from '@/lib/region/store-region-server'
import type { Period } from '@/lib/overview/period'
import type { AttentionItem } from '@/lib/overview/attention'
import { kpi, n, periodSql, plural, snapshot, type OverviewKpi } from '@/lib/overviews/ops-kpi'
import { OPEN_ORDER_SQL } from './types'

export interface WarehouseSnapshot {
  warehouses: number
  has_default: boolean
  failed_syncs: number
  incomplete: number
  unassigned_open: number
  differs: number
  unrouted_products: number
}

export function warehouseAttention(s: WarehouseSnapshot, isIndia = true): AttentionItem[] {
  const out: AttentionItem[] = []
  const href = (view: string) => `/admin/warehouses?view=${view}`
  if (s.warehouses === 0)
    return [{ key: 'setup', severity: 'info', title: 'No warehouses yet', sub: 'Add a warehouse to route orders and request pickups', href: href('warehouses') }]
  if (!s.has_default) out.push({ key: 'no-default', severity: 'critical', title: 'No default warehouse', sub: 'Orders without a match have nowhere to ship from', href: href('warehouses') })
  if (s.failed_syncs)
    out.push({ key: 'sync', severity: 'critical', title: `${plural(s.failed_syncs, 'warehouse location')} failed to sync with a delivery provider`, sub: 'Re-sync from the Warehouses tab', href: href('warehouses'), count: s.failed_syncs })
  if (s.incomplete)
    out.push({
      key: 'incomplete',
      severity: 'warning',
      title: `${plural(s.incomplete, 'warehouse')} missing a ${isIndia ? 'pincode or phone' : 'postcode'}`,
      sub: isIndia ? 'Providers need both to register a pickup location' : 'The nearest warehouse for an order is found by its postcode',
      href: href('warehouses'),
      count: s.incomplete,
    })
  if (s.unassigned_open)
    out.push({ key: 'unassigned', severity: 'warning', title: `${plural(s.unassigned_open, 'open order')} with no warehouse`, sub: 'Assign them from the Orders list or the Routing tab', href: href('routing'), count: s.unassigned_open })
  if (s.differs)
    out.push({ key: 'differs', severity: 'info', title: `${plural(s.differs, 'order')} assigned somewhere other than suggested`, href: href('routing'), count: s.differs })
  return out
}

export async function getWarehousesOverview(period: Period) {
  const ps = periodSql(period)
  const { country, isIndia } = await getStoreRegion()
  // Abroad no courier needs the phone, and some countries have no postcode.
  const noPostcode = addressFormat(country).required.includes('postcode') ? `COALESCE(pincode, '') = ''` : 'FALSE'
  const incomplete = isIndia ? `(COALESCE(pincode, '') = '' OR COALESCE(phone, '') = '')` : noPostcode
  const [snap, routed, pickups, per] = await Promise.all([
    queryOne<Record<string, unknown>>(
      `SELECT (SELECT COUNT(*) FROM warehouses WHERE is_active) AS warehouses,
              EXISTS (SELECT 1 FROM warehouses WHERE is_active AND is_default) AS has_default,
              (SELECT COUNT(*) FROM warehouse_provider_locations p JOIN warehouses w ON w.id = p.warehouse_id WHERE w.is_active AND p.status = 'failed') AS failed_syncs,
              (SELECT COUNT(*) FROM warehouses WHERE is_active AND ${incomplete}) AS incomplete,
              (SELECT COUNT(*) FROM orders o WHERE o.warehouse_id IS NULL AND ${OPEN_ORDER_SQL}) AS unassigned_open,
              (SELECT COUNT(*) FROM orders o WHERE o.suggested_warehouse_id IS NOT NULL AND o.warehouse_id IS NOT NULL
                  AND o.suggested_warehouse_id <> o.warehouse_id AND ${OPEN_ORDER_SQL}) AS differs,
              (SELECT COUNT(*) FROM products p WHERE p.is_active AND NOT EXISTS (SELECT 1 FROM product_warehouses pw WHERE pw.product_id = p.id)) AS unrouted_products`
    ),
    queryOne<Record<string, unknown>>(
      `SELECT COUNT(*) FILTER (WHERE ${ps.cur('warehouse_assigned_at')}) AS cur, COUNT(*) FILTER (WHERE ${ps.prev('warehouse_assigned_at')}) AS prev
         FROM orders WHERE warehouse_id IS NOT NULL AND ${ps.span('warehouse_assigned_at')}`,
      ps.params
    ),
    queryOne<Record<string, unknown>>(
      `SELECT COUNT(*) FILTER (WHERE ${ps.cur('created_at')}) AS cur, COUNT(*) FILTER (WHERE ${ps.prev('created_at')}) AS prev
         FROM delhivery_pickup_requests WHERE cancelled_at IS NULL AND ${ps.span('created_at')}`,
      ps.params
    ),
    queryMany<{ code: string; n: number }>(
      `SELECT w.code, COUNT(*)::int AS n FROM orders o JOIN warehouses w ON w.id = o.warehouse_id
        WHERE ${ps.cur('o.warehouse_assigned_at')} GROUP BY w.code ORDER BY n DESC LIMIT 4`,
      ps.params.slice(0, 2)
    ),
  ])
  const s: WarehouseSnapshot = {
    warehouses: n(snap?.warehouses),
    has_default: !!snap?.has_default,
    failed_syncs: n(snap?.failed_syncs),
    incomplete: n(snap?.incomplete),
    unassigned_open: n(snap?.unassigned_open),
    differs: n(snap?.differs),
    unrouted_products: n(snap?.unrouted_products),
  }
  const kpis: OverviewKpi[] = [
    kpi('routed', 'Orders routed', n(routed?.cur), n(routed?.prev), 'count', { sub: per.map(p => `${p.code} ${p.n}`).join(' / ') || undefined }),
    snapshot('unassigned', 'Unassigned open orders', s.unassigned_open, 'count', { invert: true }),
    snapshot('differs', 'Assigned differently from suggested', s.differs, 'count', { invert: true }),
    snapshot('failed', 'Provider sync failures', s.failed_syncs, 'count', { invert: true }),
    snapshot('unrouted', 'Products in no warehouse', s.unrouted_products, 'count', { invert: true }),
    kpi('pickups', 'Pickups scheduled', n(pickups?.cur), n(pickups?.prev), 'count'),
  ]
  return { range: period, previous_range: ps.previous, kpis, snapshot: s, attention: warehouseAttention(s, isIndia) }
}
