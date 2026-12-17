import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { controlPlanePool } from '@/lib/tenant-registry'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { aiChargeInr, billedTenantId, type UsageUnits } from './billing'

// A store's AI enrichment switch (control-plane tenant_ai_enrichment; no row = off). Every enrichment call is billed
// to the store, so it stays off until the store's admin turns it on after seeing the price. Checked here before a
// call (lib/ai/enrich-client.ts aiEnrich) and again by the gateway (POST /v1/enrich).

export const ENRICHMENT_FEATURE = 'enrichment'
/** Billing features that run as enrichment (their usage counts toward the store's average). */
export const ENRICHMENT_FEATURES = [ENRICHMENT_FEATURE, 'product_copy', 'form_fill']
/** A typical enrichment call (prompt with the copy rules, one field back), for the estimate when no per-call price is set. */
export const TYPICAL_ENRICH_UNITS: UsageUnits[] = [
  { type: 'token_1k_in', qty: 2 },
  { type: 'token_1k_out', qty: 0.5 },
]

export class EnrichmentOffError extends Error {
  status = 403 as const
  code = 'enrichment_off' as const
  constructor(message = 'AI enrichment is switched off for this store. Turn it on in Settings › Providers.') {
    super(message)
    this.name = 'EnrichmentOffError'
  }
}

export interface EnrichmentState {
  enabled: boolean
  priceAckInr: number | null
  changedBy: string | null
  changedAt: string | null
}

const OFF: EnrichmentState = { enabled: false, priceAckInr: null, changedBy: null, changedAt: null }
const TTL_MS = 30_000
const cache = new Map<string, { at: number; state: EnrichmentState }>()

export function invalidateEnrichment(): void {
  cache.clear()
}

/** The store being billed: runBilledTo's store (the ecom console), else the request's store. */
export async function enrichmentTenant(tenantId?: string | null): Promise<string> {
  return tenantId ?? billedTenantId() ?? (await billingTenantId())
}

/** Fails closed: a store that can't be resolved, or a control plane that can't be read, is off. */
export async function getEnrichment(tenantId?: string | null): Promise<EnrichmentState> {
  const tid = await enrichmentTenant(tenantId).catch(() => null)
  if (!tid) return OFF
  const hit = cache.get(tid)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.state
  try {
    const r = await controlPlanePool().query<{ enabled: boolean; price_ack_inr: string | null; changed_by: string | null; changed_at: Date | string | null }>(
      `SELECT enabled, price_ack_inr, changed_by, changed_at FROM tenant_ai_enrichment WHERE tenant_id = $1::uuid`,
      [tid]
    )
    const row = r.rows[0]
    const state: EnrichmentState = row
      ? {
          enabled: row.enabled === true,
          priceAckInr: row.price_ack_inr == null ? null : Number(row.price_ack_inr),
          changedBy: row.changed_by,
          changedAt: row.changed_at ? new Date(row.changed_at).toISOString() : null,
        }
      : OFF
    cache.set(tid, { at: Date.now(), state })
    return state
  } catch {
    return OFF
  }
}

export async function enrichmentOn(tenantId?: string | null): Promise<boolean> {
  return (await getEnrichment(tenantId)).enabled
}

export async function assertEnrichmentOn(tenantId?: string | null): Promise<void> {
  if (!(await enrichmentOn(tenantId))) throw new EnrichmentOffError()
}

export async function setEnrichment(tenantId: string, enabled: boolean, changedBy: string | null, priceAckInr: number | null): Promise<void> {
  await controlPlanePool().query(
    `INSERT INTO tenant_ai_enrichment (tenant_id, enabled, price_ack_inr, changed_by, changed_at)
     VALUES ($1::uuid, $2, $3, $4, now())
     ON CONFLICT (tenant_id) DO UPDATE SET enabled = EXCLUDED.enabled,
       price_ack_inr = COALESCE(EXCLUDED.price_ack_inr, tenant_ai_enrichment.price_ack_inr),
       changed_by = EXCLUDED.changed_by, changed_at = now()`,
    [tenantId, enabled, priceAckInr, changedBy]
  )
  invalidateEnrichment()
}

export interface EnrichmentQuote {
  /** What one call is charged, in ₹ (cost × the AI margin). */
  perCallInr: number
  /** 'call': a per-call price is set for the enrichment model; 'tokens': estimated from a typical call's tokens. */
  basis: 'call' | 'tokens'
  /** The store's own average over its last 30 days of enrichment, when it has any. */
  recentAvgInr: number | null
  recentCalls: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** The enrichment model with a per-call price (controller Providers › Registry, capability 'enrich'), if any. */
async function perCallModel(): Promise<{ provider: string; model: string } | null> {
  const r = await controlPlanePool()
    .query<{ provider: string; model: string }>(
      `SELECT p.slug AS provider, m.model_id AS model
         FROM provider_registry p
         JOIN provider_registry_models m ON m.provider_id = p.id
         JOIN ai_price_list l ON l.provider = p.slug AND l.model = m.model_id AND l.capability = 'text' AND l.unit_type = 'call' AND l.active
        WHERE p.kind = 'ai' AND p.enabled AND m.enabled AND 'enrich' = ANY(m.capabilities)
        ORDER BY p.priority, p.slug, ('enrich' = ANY(m.default_for)) DESC, m.sort
        LIMIT 1`
    )
    .catch(() => null)
  return r?.rows[0] ?? null
}

/** The price a store sees before it turns enrichment on. */
export async function enrichmentQuote(): Promise<EnrichmentQuote> {
  const [model, recent] = await Promise.all([
    perCallModel(),
    queryOne<{ calls: string; avg: string | null }>(
      `SELECT COUNT(*) AS calls, AVG(price_inr) AS avg FROM ai_usage
        WHERE feature = ANY($1::text[]) AND status = 'ok' AND created_at > now() - interval '30 days'`,
      [ENRICHMENT_FEATURES]
    ).catch(() => null),
  ])
  const perCallInr = model
    ? await aiChargeInr('text', model.provider, model.model, [{ type: 'call', qty: 1 }])
    : await aiChargeInr('text', 'auto', 'auto', TYPICAL_ENRICH_UNITS)
  const calls = Number(recent?.calls ?? 0)
  return {
    perCallInr: round2(perCallInr),
    basis: model ? 'call' : 'tokens',
    recentAvgInr: calls > 0 && recent?.avg != null ? round2(Number(recent.avg)) : null,
    recentCalls: calls,
  }
}
