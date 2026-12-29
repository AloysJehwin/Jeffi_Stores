import 'server-only'
import { istToday, type Period } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { NOT_PLATFORM, SUBSCRIPTION_CHARGE_KINDS_SQL } from '@controller/lib/overviews/ecom-platform'
import type { Goal } from './model'

// Every store with the two moments that make it count: live with a product of its own, and its first plan payment.

export interface StoreFact {
  id: string
  ownerId: string | null
  /** Its shoppers can reach it now. */
  active: boolean
  /** India's calendar days; null while it hasn't happened. */
  liveDay: string | null
  paidDay: string | null
  /** Live, but nobody could look at its products lately. */
  unseen: boolean
}

// A payment in test mode is none; a store from before provisioning kept its jobs counts from the day it was made.
const STORES = `
  SELECT t.id::text AS id, o.id::text AS owner_id, t.status = 'active' AS active,
         CASE WHEN up.at IS NOT NULL AND t.own_products_at IS NOT NULL THEN GREATEST(up.at, t.own_products_at) END AS live_at,
         CASE WHEN NOT EXISTS (SELECT 1 FROM billing_subscriptions b WHERE b.tenant_id = t.id AND b.is_current AND b.mode = 'test') THEN paid.at END AS paid_at,
         (t.status = 'active' AND up.at IS NOT NULL AND t.own_products_at IS NULL AND COALESCE(t.products_seen_at, '-infinity') < now() - interval '6 hours') AS unseen
    FROM tenants t
    LEFT JOIN LATERAL (SELECT ow.id, ow.email FROM owner_tenants ot JOIN owners ow ON ow.id = ot.owner_id WHERE ot.tenant_id = t.id ORDER BY ot.created_at LIMIT 1) o ON true
    LEFT JOIN LATERAL (SELECT COALESCE(MIN(j.updated_at), CASE WHEN t.status = 'active' THEN t.created_at END) AS at FROM provisioning_jobs j WHERE j.tenant_id = t.id AND j.status = 'done') up ON true
    LEFT JOIN (SELECT c.tenant_id, MIN(c.at) AS at FROM (${SUBSCRIPTION_CHARGE_KINDS_SQL}) c WHERE c.kind = 'store_plan' AND c.amount > 0 GROUP BY c.tenant_id) paid ON paid.tenant_id = t.id
   WHERE ${NOT_PLATFORM} AND 'store' = ANY(t.service_types)
     AND NOT EXISTS (SELECT 1 FROM controller_users cu WHERE lower(cu.email) = lower(o.email))`

interface Row {
  id: string
  owner_id: string | null
  active: boolean
  live_at: Date | null
  paid_at: Date | null
  unseen: boolean
}

export async function loadStores(): Promise<StoreFact[]> {
  const r = await controlPlanePool().query<Row>(STORES)
  const day = (d: Date | null) => (d ? istToday(new Date(d)) : null)
  return r.rows.map(s => ({ id: s.id, ownerId: s.owner_id, active: s.active, liveDay: day(s.live_at), paidDay: day(s.paid_at), unseen: s.unseen }))
}

export const inPeriod = (day: string | null, p: Period) => !!day && day >= p.from && day <= p.to

/** The day a store began to count: the later of the two. */
const countsFrom = (s: StoreFact) => (s.liveDay && s.paidDay ? (s.liveDay > s.paidDay ? s.liveDay : s.paidDay) : null)

export function countStores(stores: StoreFact[], goal: Pick<Goal, 'from' | 'until'>, today: string): { stores: number; left: number } {
  const p = { from: goal.from, to: today < goal.until ? today : goal.until }
  const counted = stores.filter(s => inPeriod(countsFrom(s), p))
  const active = counted.filter(s => s.active).length
  return { stores: active, left: counted.length - active }
}
