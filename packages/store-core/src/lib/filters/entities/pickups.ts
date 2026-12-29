import { escapeLike, type FieldKeys, type FieldSql, type FilterEntity } from '@jeffi/list-filters'
import { PICKUP_FIELDS } from '../fields/pickups'
import { lc, needs } from './columns'

type PickupKey = FieldKeys<typeof PICKUP_FIELDS>

const STATUS = "CASE WHEN r.cancelled_at IS NOT NULL THEN 'cancelled' ELSE r.pickup_status END"
const WAREHOUSE = '(SELECT w.name FROM warehouses w WHERE w.id = r.warehouse_id)'
const AWB_HIT = (p: string) => `EXISTS (SELECT 1 FROM unnest(r.awbs) a(awb) WHERE a.awb ILIKE ${p})`

const SQL: Record<PickupKey, FieldSql> = {
  status: { kind: 'enum', expr: STATUS },
  pickup_date: { kind: 'date', expr: 'r.pickup_date', dateOnly: true },
  requested: { kind: 'date', expr: 'r.created_at' },
  slot: { kind: 'values', expr: 'r.pickup_slot' },
  warehouse: { kind: 'values', expr: WAREHOUSE },
  provider: { kind: 'values', expr: 'r.provider' },
  packages: { kind: 'range', expr: 'r.package_count' },
  awbs: { kind: 'range', expr: 'r.awb_count' },
  awb: { kind: 'custom', build: (q, bind) => AWB_HIT(bind(`%${escapeLike(String(q.awb).trim())}%`)) },
}

export const PICKUPS_ENTITY: FilterEntity<PickupKey> = {
  key: 'pickups',
  scope: 'warehouses:read',
  noun: 'pickups',
  root: 'delhivery_pickup_requests',
  alias: 'r',
  fields: PICKUP_FIELDS,
  sql: SQL,
  period: 'pickup_date',
  search: {
    build: (q, idx) => ({
      clause: `(r.pickup_id ILIKE $${idx} OR ${AWB_HIT(`$${idx}`)})`,
      params: [`%${escapeLike(q.trim())}%`],
      nextIdx: idx + 1,
    }),
  },
  sorts: { pickup_date: 'r.pickup_date', requested: 'r.created_at', status: STATUS, packages: 'r.package_count' },
  // Own columns of the carrier page's pickup history (sorted there in memory).
  columns: [
    // The pickup history shows none of these.
    ...needs(
      'warehouses:write',
      lc('warehouse', WAREHOUSE),
      lc('pickup_slot', 'r.pickup_slot'),
      lc('packages', 'r.package_count', 'number'),
      lc('cancelled_at', 'r.cancelled_at', 'datetime')
    ),
  ],
  defaultSql: 'r.created_at DESC',
  tiebreak: 'r.id',
}
