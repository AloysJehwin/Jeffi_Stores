import type { FieldKeys, FieldSql, FilterEntity } from '@jeffi/list-filters'
import { buildSearchClause } from '@/lib/catalog/search'
import { customerTotals, placed, realized } from '@/lib/crm/customer-orders'
import { CUSTOMER_FIELDS } from '../fields/customers'
import { localTime } from './shared'
import { changedBy, lc } from './columns'

type CustomerKey = FieldKeys<typeof CUSTOMER_FIELDS>

const userOrders = (agg: string, which: string) => `(SELECT ${agg} FROM orders x WHERE x.user_id = u.id AND ${which})`
const ORDERS = userOrders('COUNT(*)', placed('x'))
const LAST_ORDER = userOrders('MAX(x.created_at)', placed('x'))
const LIFETIME_VALUE = userOrders('COALESCE(SUM(x.total_amount), 0)', realized('x'))
// The customer's order totals as one row `o`, named like the list's columns, so segments read as before.
const stats = (cond: string) =>
  `(SELECT ${cond} FROM (SELECT ${customerTotals('x')} FROM orders x WHERE x.user_id = u.id) o)`
const health = (cond: string) =>
  `(SELECT ${cond} FROM (SELECT (SELECT h.score FROM customer_health h WHERE h.user_id = u.id) AS score) ch)`

/** The segments, each a condition on customer `u`. */
export const CUSTOMER_SEGMENTS: Record<string, string> = {
  vip: stats('COALESCE(o.lifetime_value, 0) >= 50000'),
  loyal: stats('COALESCE(o.paid_orders, 0) >= 5 AND COALESCE(o.lifetime_value, 0) >= 25000'),
  repeat: stats('COALESCE(o.order_count, 0) >= 3'),
  one_time: stats('COALESCE(o.order_count, 0) = 1'),
  new: "u.created_at >= NOW() - INTERVAL '30 days'",
  at_risk: stats(
    "o.last_order_at IS NOT NULL AND o.last_order_at < NOW() - INTERVAL '90 days' AND o.last_order_at >= NOW() - INTERVAL '180 days'"
  ),
  dormant: stats("o.last_order_at IS NOT NULL AND o.last_order_at < NOW() - INTERVAL '180 days'"),
  b2b: 'EXISTS (SELECT 1 FROM customer_profiles cp WHERE cp.user_id = u.id AND (cp.gst_number IS NOT NULL OR cp.company_name IS NOT NULL))',
  lead: stats('COALESCE(o.order_count, 0) = 0'),
}

const SQL: Record<CustomerKey, FieldSql> = {
  status: {
    kind: 'enum',
    virtual: {
      active: 'u.is_active = true AND u.is_flagged = false',
      inactive: 'u.is_active = false AND u.is_flagged = false',
      flagged: 'u.is_flagged = true',
    },
  },
  segment: {
    kind: 'enum',
    virtual: CUSTOMER_SEGMENTS,
  },
  health: {
    kind: 'enum',
    virtual: {
      healthy: health('ch.score >= 70'),
      at_risk: health('ch.score >= 40 AND ch.score < 70'),
      critical: health('ch.score IS NOT NULL AND ch.score < 40'),
      unknown: health('ch.score IS NULL'),
    },
  },
  tag: { kind: 'values', lateral: { from: 'customer_tags ct', link: 'ct.user_id = u.id', expr: 'ct.tag' } },

  joined: { kind: 'date', expr: 'u.created_at' },
  last_order: { kind: 'date', expr: LAST_ORDER },
  orders: { kind: 'range', expr: ORDERS },
  lifetime_value: { kind: 'range', expr: LIFETIME_VALUE },

  user_type: { kind: 'enum', expr: 'u.user_type' },
  auth_provider: { kind: 'values', expr: "COALESCE(u.auth_provider, 'email')" },
  phone_verified: { kind: 'bool', expr: 'u.phone_verified' },
  marketing_opt_out: { kind: 'bool', expr: 'u.marketing_opt_out' },
}

// Columns of the list query (its joins: customer_health ch, order rollup o).
export const CUSTOMER_SORTS: Record<string, string> = {
  name: "u.first_name || ' ' || u.last_name",
  email: 'u.email',
  phone: 'u.phone',
  joined: 'u.created_at',
  orders: 'COALESCE(o.order_count, 0)',
  lifetime_value: 'COALESCE(o.lifetime_value, 0)',
  status: 'u.is_active',
  health: 'COALESCE(ch.score, -1)',
}

export const CUSTOMERS_ENTITY: FilterEntity<CustomerKey> = {
  key: 'customers',
  scope: 'customers:read',
  exportScope: 'customers:write',
  noun: 'Customers',
  root: 'users',
  alias: 'u',
  columns: [
    lc('updated_at', 'u.updated_at', 'datetime'),
    changedBy(['users', 'customer'], 'u.id'),
    lc('last_order', LAST_ORDER, 'datetime', { sort: false }),
    lc('lifetime_value', LIFETIME_VALUE, 'money', { label: 'spent' }),
    lc('company', '(SELECT lcb.company_name FROM business_profiles lcb WHERE lcb.user_id = u.id)'),
  ],
  // Service-account shadow users are not customers.
  base: ['u.is_guest = false', "u.user_type IS DISTINCT FROM 'service_account'"],
  fields: CUSTOMER_FIELDS,
  sql: SQL,
  period: 'joined',
  search: { build: (q, idx) => buildSearchClause(q, ['u.email', 'u.first_name', 'u.last_name', 'u.phone'], idx) },
  sorts: CUSTOMER_SORTS,
  defaultSql: 'u.created_at DESC',
  tiebreak: 'u.id DESC',
  facets: true,
  export: {
    columns: [
      { key: 'name', label: 'Name', sql: "NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '')" },
      { key: 'email', label: 'Email', sql: 'u.email' },
      { key: 'phone', label: 'Phone', sql: 'u.phone' },
      { key: 'phone_verified', label: 'Phone verified', sql: 'u.phone_verified' },
      {
        key: 'status',
        label: 'Status',
        sql: "CASE WHEN u.is_flagged THEN 'flagged' WHEN u.is_active THEN 'active' ELSE 'inactive' END",
      },
      { key: 'account_type', label: 'Account type', sql: 'u.user_type' },
      { key: 'sign_in', label: 'Sign-in method', sql: 'u.auth_provider' },
      {
        key: 'company',
        label: 'Company',
        sql: `COALESCE((SELECT bp.company_name FROM business_profiles bp WHERE bp.user_id = u.id),
          (SELECT cp.company_name FROM customer_profiles cp WHERE cp.user_id = u.id))`,
      },
      {
        key: 'gstin',
        label: 'GSTIN',
        sql: `COALESCE((SELECT bp.gst_number FROM business_profiles bp WHERE bp.user_id = u.id),
          (SELECT cp.gst_number FROM customer_profiles cp WHERE cp.user_id = u.id))`,
      },
      { key: 'joined', label: 'Joined (IST)', sql: localTime('u.created_at') },
      { key: 'orders', label: 'Orders', sql: ORDERS },
      { key: 'lifetime_value', label: 'Lifetime value', sql: LIFETIME_VALUE },
      { key: 'last_order', label: 'Last order (IST)', sql: localTime(LAST_ORDER) },
      { key: 'health', label: 'Health score', sql: '(SELECT h.score FROM customer_health h WHERE h.user_id = u.id)' },
      {
        key: 'tags',
        label: 'Tags',
        sql: "(SELECT string_agg(ct.tag, ', ' ORDER BY ct.tag) FROM customer_tags ct WHERE ct.user_id = u.id)",
      },
      { key: 'marketing_opt_out', label: 'Marketing opt-out', sql: 'u.marketing_opt_out' },
    ],
    keyset: ["COALESCE(u.created_at, '-infinity'::timestamptz)", 'u.id'],
  },
}
