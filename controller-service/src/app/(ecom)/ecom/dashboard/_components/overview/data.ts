// The Overview page's reads. Server only.
import type { StoreRegion } from '@jeffi/i18n'
import { getTenantBilling, listPlans, controlPlanePool, type TenantRow } from '@/lib/tenant-registry'
import { loadSetupOutcome } from '@/lib/tenant-registry/provisioning'
import { countUnreadShowcaseLeads } from '@/lib/showcase/store'
import { getSubscription } from '@controller/lib/payments/razorpay-subscriptions'
import { consoleShowcases } from '@controller/lib/showcase/state'
import { loadKybView } from '@controller/lib/kyb/view'
import type { KybGate } from '../../business/KybChecklist'

export async function loadStore(tenant: TenantRow, ownerId: string, tenants: TenantRow[], isLive: boolean, region: Promise<StoreRegion>) {
  const [billing, rzpSub, plans, priceRow, outcome] = await Promise.all([
    region.then(({ currency }) => getTenantBilling(tenant.id, { transactions: { limit: 5 }, ledger: { limit: 0 }, currency })),
    tenant.razorpay_subscription_id && tenant.subscription_status === 'active'
      ? getSubscription(tenant.razorpay_subscription_id).catch(() => null)
      : Promise.resolve(null),
    listPlans('any', { cached: true }).catch(() => []),
    controlPlanePool()
      .query<{ price: string | null }>(`SELECT price_inr_month AS price FROM tenant_compute WHERE tenant_id = $1`, [tenant.id])
      .catch(() => ({ rows: [] as { price: string | null }[] })),
    // Stopped or deprovisioned: say so and what comes next, never a finished build.
    isLive ? Promise.resolve(null) : loadSetupOutcome(tenant, ownerId, tenants).catch(() => null),
  ])
  return { kind: 'store' as const, billing, rzpSub, plans, monthly: Number(priceRow.rows[0]?.price ?? 0), outcome }
}

/** Active API keys and 30 days of API use. */
export function loadUsage(tenantId: string) {
  return controlPlanePool()
    .query<{ keys: number; messages: number; documents: number; spend_paise: string }>(
      `SELECT (SELECT count(*)::int FROM api_keys WHERE tenant_id = $1 AND status = 'active') AS keys,
              COALESCE(SUM(u.messages), 0)::int AS messages, COALESCE(SUM(u.documents), 0)::int AS documents,
              COALESCE(SUM(u.spend_paise), 0)::bigint AS spend_paise
         FROM api_keys k JOIN api_key_usage_daily u ON u.api_key_id = k.id AND u.day >= CURRENT_DATE - 30
        WHERE k.tenant_id = $1`,
      [tenantId]
    )
    .then(r => r.rows[0] ?? null)
    .catch(() => null)
}

/** A workspace without a store: where its business verification stands, its API keys and 30 days of API use. */
export async function loadWorkspace(tenant: TenantRow, ownerId: string) {
  const [kyb, usage] = await Promise.all([loadKybView(tenant, ownerId).catch(() => null), loadUsage(tenant.id)])
  const gate: KybGate | null = kyb && { services: kyb.services, items: kyb.items }
  return { kind: 'workspace' as const, kyb: gate, usage }
}

/** The owner's Showcase sites, as the Sites page lists them; null when they can't be read. */
export async function loadShowcase(ownerId: string) {
  try {
    const sites = await consoleShowcases(ownerId)
    const unread = await Promise.all(sites.map(s => countUnreadShowcaseLeads(s.id)))
    return {
      sites: sites.length,
      live: sites.filter(s => s.status === 'live' && !s.workspaceSuspended).length,
      unread: unread.reduce((a, b) => a + b, 0),
    }
  } catch {
    return null
  }
}

export type StoreData = Awaited<ReturnType<typeof loadStore>>
export type WorkspaceData = Awaited<ReturnType<typeof loadWorkspace>>
export type Usage = Awaited<ReturnType<typeof loadUsage>>
export type ShowcaseSummary = Awaited<ReturnType<typeof loadShowcase>>
