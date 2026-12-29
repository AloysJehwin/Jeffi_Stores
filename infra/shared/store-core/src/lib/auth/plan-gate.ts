import { controlPlanePool } from '@/lib/tenant-registry'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { regionMaskedScopes } from '@/lib/region/country-policy'

// In-process cache: tenantId → { scopes, plan, regionMasked, expiresAt }. regionMasked: scopes the store's country
// rules out, which no plan unlocks.
type PlanEntry = { scopes: Set<string>; plan: string; regionMasked: ReadonlySet<string> }
const cache = new Map<string, PlanEntry & { expiresAt: number }>()
const NONE: ReadonlySet<string> = new Set()
const TTL_MS = 60_000

// Plans in tier order — used to determine upgrade path
const PLAN_TIERS: Record<string, number> = { basic: 1, growth: 2, pro: 3, enterprise: 4 }
const TIER_PLANS = ['basic', 'growth', 'pro', 'enterprise']

// Minimum plan required per scope key — derived from plan_features table.
// Used to tell callers which plan they need to upgrade to.
// Computed lazily and cached for the process lifetime.
let scopeMinPlan: Record<string, string> | null = null

async function getScopeMinPlan(): Promise<Record<string, string>> {
  if (scopeMinPlan) return scopeMinPlan
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT p.slug, p.tier, pf.scope_key
     FROM plan_features pf JOIN plans p ON p.id = pf.plan_id
     ORDER BY p.tier ASC`
  )
  const map: Record<string, string> = {}
  for (const row of res.rows) {
    if (!map[row.scope_key]) map[row.scope_key] = row.slug
  }
  scopeMinPlan = map
  return map
}

async function loadTenantScopes(tenantId: string): Promise<PlanEntry> {
  const pool = controlPlanePool()
  const res = await pool.query(
    `SELECT p.slug AS plan, t.country, array_agg(pf.scope_key) AS scopes
     FROM tenants t
     JOIN plans p ON p.id = t.plan_id
     LEFT JOIN plan_features pf ON pf.plan_id = t.plan_id
     WHERE t.id = $1
     GROUP BY p.slug, t.country`,
    [tenantId]
  )
  const row = res.rows[0]
  if (!row) {
    // Jeffi Stores before its row exists (a database the flagship migration hasn't reached): Enterprise, so the
    // platform's own admin never locks itself out.
    if (tenantId === FLAGSHIP_TENANT_ID) {
      console.warn('[plan-gate] no tenants row for the flagship; using every store scope')
      const { TENANT_SCOPE_KEYS } = await import('@/lib/auth/scopes')
      return { scopes: new Set<string>(TENANT_SCOPE_KEYS), plan: 'enterprise', regionMasked: NONE }
    }
    return { scopes: new Set(), plan: 'basic', regionMasked: NONE }
  }
  // Outside India the India-only scopes are off whatever the plan lists; no country reads India.
  const regionMasked = regionMaskedScopes({ country: row.country })
  const sold: string[] = row.scopes?.filter(Boolean) ?? []
  return {
    plan: row.plan,
    scopes: new Set<string>(regionMasked.size ? sold.filter(s => !regionMasked.has(s)) : sold),
    regionMasked,
  }
}

function getCached(tenantId: string) {
  const entry = cache.get(tenantId)
  if (entry && Date.now() < entry.expiresAt) return entry
  cache.delete(tenantId)
  return null
}

export interface PlanGateResult {
  allowed: boolean
  plan: string
  upgradeRequired: string | null // minimum plan slug needed, or null if allowed
}

/**
 * Check whether a tenant's plan includes a given scope.
 * Caches the plan scope set for 60s to avoid hammering the control-plane DB on every request.
 *
 * Usage:
 *   const gate = await planGate(tenantId, 'returns:read')
 *   if (!gate.allowed) return NextResponse.json({ error: `Upgrade to ${gate.upgradeRequired}` }, { status: 403 })
 */
export async function planGate(tenantId: string, scopeKey: string): Promise<PlanGateResult> {
  const entry = await loadEntry(tenantId)

  const allowed = entry.scopes.has(scopeKey)
  if (allowed) return { allowed: true, plan: entry.plan, upgradeRequired: null }
  // Not offered in the store's country: no upgrade to name.
  if (entry.regionMasked.has(scopeKey)) return { allowed: false, plan: entry.plan, upgradeRequired: null }

  const minPlanMap = await getScopeMinPlan()
  const upgradeRequired = minPlanMap[scopeKey] ?? null
  return { allowed: false, plan: entry.plan, upgradeRequired }
}

/**
 * Check multiple scopes at once — all must be allowed.
 */
export async function planGateAll(tenantId: string, scopeKeys: string[]): Promise<PlanGateResult> {
  for (const key of scopeKeys) {
    const result = await planGate(tenantId, key)
    if (!result.allowed) return result
  }
  const entry = getCached(tenantId)
  return { allowed: true, plan: entry?.plan ?? 'basic', upgradeRequired: null }
}

/**
 * Get the full plan info for a tenant (plan slug + all scopes).
 * Useful for rendering plan-gated UI sections.
 */
export async function getTenantPlan(
  tenantId: string
): Promise<{ plan: string; scopes: Set<string>; regionMasked?: ReadonlySet<string> }> {
  const entry = await loadEntry(tenantId)
  return { plan: entry.plan, scopes: entry.scopes, regionMasked: entry.regionMasked }
}

async function loadEntry(tenantId: string): Promise<PlanEntry> {
  let entry = getCached(tenantId)
  if (!entry) {
    entry = { ...(await loadTenantScopes(tenantId)), expiresAt: Date.now() + TTL_MS }
    cache.set(tenantId, entry)
  }
  return entry
}

/**
 * A scope the admin's ROLE grants, narrowed by what the tenant's PLAN sells. Jeffi Stores goes through its own
 * row's plan (Enterprise) like any store; a tenant host that can't be resolved is denied.
 */
export async function hasPlanScope(role: string, roleScopes: string[], scopeKey: string): Promise<boolean> {
  const { hasScope } = await import('@/lib/auth/scopes')
  if (!hasScope(role, roleScopes, scopeKey)) return false
  const tenantId = await planTenantId()
  if (!tenantId) return false
  const { scopes } = await getTenantPlan(tenantId)
  return scopes.has(scopeKey)
}

/**
 * Invalidate the cache for a tenant — call after plan upgrades/downgrades.
 */
export function invalidatePlanCache(tenantId: string): void {
  cache.delete(tenantId)
  scopeMinPlan = null
}

/**
 * Convenience: get plan from the current TenantContext (for storefront API routes).
 * Jeffi Stores is a tenant like any store and goes through its own plan; a tenant host whose tenant cannot be
 * resolved is denied.
 */
export async function currentTenantPlanGate(scopeKey: string): Promise<PlanGateResult> {
  const tenantId = await planTenantId()
  if (!tenantId) return { allowed: false, plan: 'unknown', upgradeRequired: null }
  return planGate(tenantId, scopeKey)
}

/** The tenant whose plan applies to this request: the store, else Jeffi Stores; null when the store can't be resolved. */
async function planTenantId(): Promise<string | null> {
  const { billingTenantId } = await import('@/lib/tenancy/tenant-context')
  try {
    return await billingTenantId()
  } catch {
    return null
  }
}
