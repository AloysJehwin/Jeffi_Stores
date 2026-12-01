import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { presetOf } from '@/lib/compute/presets'
import { normalizeSpec, type ComputeSpec, type StoreLayout } from '@/lib/compute/spec'
import { priceInrMonthFor } from './pricing-month'

export interface TenantCompute {
  tenant_id: string
  preset: string | null
  desired: ComputeSpec
  applied: ComputeSpec | null
  status: 'pending' | 'applying' | 'applied' | 'failed' | 'paused' | 'scheduled'
  apply_mode: 'window' | 'now'
  rate_inr_hour: string | null
  node_gen: number
  progress: Record<string, any> | null
  attempts: number
  last_error: string | null
  applied_at: string | null
  low_balance_since: string | null
  balance_warned_at: string | null
  updated_at: string
}

/** The store's compute choice, to be applied by provisioning (or the resize reconciler).
 *  Also writes the subscription price (rupee-rounded total incl. plan margin and GST) that Razorpay charges. */
export async function saveDesiredCompute(tenantId: string, spec: ComputeSpec, applyMode: 'window' | 'now' = 'window'): Promise<void> {
  const price = await priceInrMonthFor(tenantId, spec)
  await controlPlanePool().query(
    `INSERT INTO tenant_compute (tenant_id, preset, desired, status, apply_mode, price_inr_month) VALUES ($1, $2, $3, 'pending', $4, $5)
     ON CONFLICT (tenant_id) DO UPDATE SET preset = EXCLUDED.preset, desired = EXCLUDED.desired, apply_mode = EXCLUDED.apply_mode,
       status = 'pending', attempts = 0, next_at = NULL, last_error = NULL,
       price_inr_month = COALESCE(EXCLUDED.price_inr_month, tenant_compute.price_inr_month), updated_at = now()`,
    [tenantId, presetOf(spec), JSON.stringify(spec), applyMode, price]
  )
}

const COLUMNS = ['applied', 'progress', 'status', 'node_gen', 'attempts', 'next_at', 'last_error', 'rate_inr_hour', 'applied_at', 'low_balance_since', 'balance_warned_at'] as const
type Patch = Partial<Record<(typeof COLUMNS)[number], unknown>>

/** Update the given columns of a store's compute row (jsonb columns take objects). */
export async function patchTenantCompute(tenantId: string, patch: Patch): Promise<void> {
  const keys = COLUMNS.filter(k => k in patch)
  if (!keys.length) return
  const json = (k: string, v: unknown) => (k === 'applied' || k === 'progress') && v != null ? JSON.stringify(v) : v
  await controlPlanePool().query(
    `UPDATE tenant_compute SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE tenant_id = $1`,
    [tenantId, ...keys.map(k => json(k, patch[k]))]
  )
}

/** What each store runs, in one query: the old all-in-one app ('controller') or its own services (no applied row yet: services). */
export async function storeLayouts(tenantIds: string[]): Promise<Map<string, StoreLayout>> {
  const out = new Map<string, StoreLayout>()
  if (!tenantIds.length) return out
  const r = await controlPlanePool().query<{ tenant_id: string; layout: string | null }>(
    `SELECT tenant_id, applied->>'layout' AS layout FROM tenant_compute WHERE tenant_id = ANY($1::uuid[]) AND applied IS NOT NULL`,
    [tenantIds]
  )
  for (const row of r.rows) out.set(row.tenant_id, row.layout === 'services' ? 'services' : 'controller')
  return out
}

/**
 * Stores whose compute change is due to be worked on. A store still being built is provisioning's: a services
 * workspace stays active while its store request is open, and reconciling it wrote an applied spec for a store
 * that didn't exist yet.
 */
export async function dueComputeChanges(): Promise<string[]> {
  const r = await controlPlanePool().query<{ tenant_id: string }>(
    `SELECT c.tenant_id FROM tenant_compute c JOIN tenants t ON t.id = c.tenant_id
     WHERE t.kind = 'store' AND ((c.status IN ('pending','applying') AND t.status = 'active' AND t.store_request IS NULL) OR c.progress ? 'oldDb')
       AND (c.next_at IS NULL OR c.next_at <= now())
       AND NOT COALESCE(c.progress ? 'layout' AND NOT c.progress->'layout' ? 'failed', false)
     ORDER BY c.updated_at LIMIT 20`
  )
  return r.rows.map(x => x.tenant_id)
}

export async function getTenantCompute(tenantId: string): Promise<TenantCompute | null> {
  const r = await controlPlanePool().query<TenantCompute>(`SELECT * FROM tenant_compute WHERE tenant_id = $1`, [tenantId])
  const row = r.rows[0]
  if (!row) return null
  return { ...row, desired: normalizeSpec(row.desired), applied: row.applied ? normalizeSpec(row.applied) : null }
}

/** Why the store's pods must not be re-applied now: it is moving off the old all-in-one app, or paused (unpaid). */
export async function computeHold(tenantId: string): Promise<'switching' | 'paused' | null> {
  const row = await getTenantCompute(tenantId)
  if (row?.status === 'paused') return 'paused'
  const sw = row?.progress?.layout
  return sw && !sw.failed ? 'switching' : null
}

/** Stores part-way through leaving the old all-in-one app, to be resumed; a failed move waits for the release. */
export async function dueLayoutSwitches(): Promise<string[]> {
  const r = await controlPlanePool().query<{ tenant_id: string }>(
    `SELECT c.tenant_id FROM tenant_compute c JOIN tenants t ON t.id = c.tenant_id
     WHERE t.status = 'active' AND t.kind = 'store' AND c.progress ? 'layout' AND NOT c.progress->'layout' ? 'failed'
     ORDER BY c.updated_at LIMIT 5`
  )
  return r.rows.map(x => x.tenant_id)
}
