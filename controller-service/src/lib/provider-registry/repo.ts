import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import { loadMargins, withPlatformMargin } from '@/lib/billing/margins'
import { TeamError } from '@controller/lib/team-access/errors'
import { PRICE_CAPABILITY, type ProviderKind, type RegistryModelView, type RegistryProviderView } from './model'

// provider_registry and provider_registry_models (control plane). A model's costs live in ai_price_list under
// provider = slug, with price_inr = cost × the AI margin like every other AI price.

export interface ProviderWrite {
  kind: ProviderKind
  slug: string
  label: string
  adapter: string
  baseUrl: string | null
  config: Record<string, unknown>
  credentials: Record<string, string>
  enabled: boolean
  priority: number
  models: RegistryModelView[]
}

export type ProviderPatch = Partial<Pick<ProviderWrite, 'label' | 'baseUrl' | 'config' | 'credentials' | 'enabled' | 'priority' | 'models'>>

const COLS = `id::text, kind, slug, label, adapter, base_url, config, credentials, enabled, priority, builtin, health_status,
  health_detail, health_checked_at, updated_by, updated_at`

type Row = Record<string, any>
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

function view(r: Row, models: Row[], costs: Row[]): RegistryProviderView {
  return {
    id: r.id,
    kind: r.kind,
    slug: r.slug,
    label: r.label,
    adapter: r.adapter,
    baseUrl: r.base_url ?? null,
    config: r.config ?? {},
    credentials: r.credentials ?? {},
    enabled: r.enabled,
    priority: r.priority,
    builtin: r.builtin,
    health: { status: r.health_status ?? null, detail: r.health_detail ?? null, checkedAt: iso(r.health_checked_at) },
    models: models.map(m => ({
      id: m.id,
      modelId: m.model_id,
      label: m.label ?? m.model_id,
      capabilities: m.capabilities ?? [],
      defaultFor: m.default_for ?? [],
      enabled: m.enabled,
      sort: m.sort,
      config: m.config ?? {},
      costs: Object.fromEntries(costs.filter(c => c.model === m.model_id).map(c => [c.unit_type, Number(c.cost_inr)])),
    })),
    secrets: [],
    updatedBy: r.updated_by ?? null,
    updatedAt: iso(r.updated_at) ?? '',
  }
}

async function hydrate(rows: Row[]): Promise<RegistryProviderView[]> {
  if (!rows.length) return []
  const pool = controlPlanePool()
  const ids = rows.map(r => r.id)
  const models = await pool.query(
    `SELECT id::text, provider_id::text, model_id, label, capabilities, default_for, enabled, sort, config
       FROM provider_registry_models WHERE provider_id = ANY($1::uuid[]) ORDER BY sort, model_id`,
    [ids]
  )
  const ai = rows.filter(r => r.kind === 'ai').map(r => r.slug)
  const costs = ai.length
    ? (await pool.query(`SELECT provider, model, unit_type, cost_inr::float8 AS cost_inr FROM ai_price_list WHERE active AND provider = ANY($1::text[])`, [ai])).rows
    : []
  return rows.map(r => view(r, models.rows.filter(m => m.provider_id === r.id), r.kind === 'ai' ? costs.filter(c => c.provider === r.slug) : []))
}

export async function listProviders(kind?: ProviderKind): Promise<RegistryProviderView[]> {
  const r = await controlPlanePool().query(
    `SELECT ${COLS} FROM provider_registry ${kind ? 'WHERE kind = $1' : ''} ORDER BY kind, priority, slug`,
    kind ? [kind] : []
  )
  return hydrate(r.rows)
}

export async function getProvider(id: string): Promise<RegistryProviderView> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new TeamError(404, 'No such provider')
  const r = await controlPlanePool().query(`SELECT ${COLS} FROM provider_registry WHERE id = $1`, [id])
  if (!r.rows[0]) throw new TeamError(404, 'No such provider')
  return (await hydrate(r.rows))[0]
}

/** Replace a provider's models with `models`, and upsert the costs entered for them. A custom provider's price rows
 *  for models it no longer lists go too; a coded provider's price rows are never removed here. */
async function writeModels(c: PoolClient, providerId: string, slug: string, builtin: boolean, models: RegistryModelView[]): Promise<void> {
  const ids = models.map(m => m.modelId)
  await c.query(`DELETE FROM provider_registry_models WHERE provider_id = $1 AND NOT (model_id = ANY($2::text[]))`, [providerId, ids])
  for (const m of models) {
    await c.query(
      `INSERT INTO provider_registry_models (provider_id, model_id, label, capabilities, default_for, enabled, sort, config)
       VALUES ($1, $2, $3, $4::text[], $5::text[], $6, $7, $8::jsonb)
       ON CONFLICT (provider_id, model_id) DO UPDATE SET label = EXCLUDED.label, capabilities = EXCLUDED.capabilities,
         default_for = EXCLUDED.default_for, enabled = EXCLUDED.enabled, sort = EXCLUDED.sort, config = EXCLUDED.config, updated_at = now()`,
      [providerId, m.modelId, m.label, m.capabilities, m.defaultFor, m.enabled, m.sort, JSON.stringify(m.config)]
    )
  }
  if (!builtin) await c.query(`DELETE FROM ai_price_list WHERE provider = $1 AND NOT (model = ANY($2::text[]))`, [slug, ids])
  const priced = models.flatMap(m => Object.entries(m.costs).map(([unit, cost]) => ({ model: m.modelId, unit, cost })))
  if (!priced.length) return
  await loadMargins()
  for (const p of priced) {
    await c.query(
      `INSERT INTO ai_price_list (capability, provider, model, unit_type, cost_inr, price_inr, active)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       ON CONFLICT (capability, provider, model, unit_type) DO UPDATE SET cost_inr = EXCLUDED.cost_inr,
         price_inr = EXCLUDED.price_inr, active = true, updated_at = now()`,
      [PRICE_CAPABILITY[p.unit] ?? 'text', slug, p.model, p.unit, p.cost, withPlatformMargin('ai', p.cost)]
    )
  }
}

async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await controlPlanePool().connect()
  try {
    await c.query('BEGIN')
    const out = await fn(c)
    await c.query('COMMIT')
    return out
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    if ((err as { code?: string })?.code === '23505') throw new TeamError(409, 'A provider with that slug already exists')
    throw err
  } finally {
    c.release()
  }
}

export async function createProvider(w: ProviderWrite, by: string): Promise<string> {
  return tx(async c => {
    const r = await c.query(
      `INSERT INTO provider_registry (kind, slug, label, adapter, base_url, config, credentials, enabled, priority, builtin, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, false, $10) RETURNING id::text`,
      [w.kind, w.slug, w.label, w.adapter, w.baseUrl, JSON.stringify(w.config), JSON.stringify(w.credentials), w.enabled, w.priority, by]
    )
    const id = r.rows[0].id as string
    if (w.kind === 'ai') await writeModels(c, id, w.slug, false, w.models)
    return id
  })
}

export async function updateProvider(current: RegistryProviderView, p: ProviderPatch, by: string): Promise<void> {
  const sets: string[] = []
  const vals: unknown[] = [current.id]
  const set = (col: string, v: unknown, cast = '') => { vals.push(v); sets.push(`${col} = $${vals.length}${cast}`) }
  if (p.label !== undefined) set('label', p.label)
  if (p.enabled !== undefined) set('enabled', p.enabled)
  if (p.priority !== undefined) set('priority', p.priority)
  if (!current.builtin) {
    if (p.baseUrl !== undefined) set('base_url', p.baseUrl)
    if (p.config !== undefined) set('config', JSON.stringify(p.config), '::jsonb')
    if (p.credentials !== undefined) set('credentials', JSON.stringify(p.credentials), '::jsonb')
  }
  // A changed endpoint or key name makes the last test stale.
  if (p.baseUrl !== undefined || p.credentials !== undefined || p.config !== undefined) sets.push('health_status = NULL', 'health_detail = NULL', 'health_checked_at = NULL')
  set('updated_by', by)
  await tx(async c => {
    await c.query(`UPDATE provider_registry SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, vals)
    if (p.models !== undefined && current.kind === 'ai') await writeModels(c, current.id, current.slug, current.builtin, p.models)
  })
}

/** Custom rows only: a coded provider is switched off, never removed. */
export async function deleteProvider(current: RegistryProviderView): Promise<void> {
  if (current.builtin) throw new TeamError(400, 'A provider coded in the platform can be switched off, not removed')
  await tx(async c => {
    await c.query('DELETE FROM provider_registry WHERE id = $1', [current.id])
    if (current.kind === 'ai') await c.query('DELETE FROM ai_price_list WHERE provider = $1', [current.slug])
  })
}

export async function recordHealth(id: string, ok: boolean, detail: string): Promise<void> {
  await controlPlanePool().query(
    `UPDATE provider_registry SET health_status = $2, health_detail = $3, health_checked_at = now() WHERE id = $1`,
    [id, ok ? 'ok' : 'failed', detail.slice(0, 500)]
  )
}

/** Priorities 10, 20, 30… in the order given; ids of another kind are refused. */
export async function reorder(kind: ProviderKind, ids: string[], by: string): Promise<void> {
  await tx(async c => {
    const r = await c.query('SELECT id::text FROM provider_registry WHERE kind = $1 AND id = ANY($2::uuid[])', [kind, ids])
    if (r.rows.length !== ids.length) throw new TeamError(400, `every id must be a ${kind} provider`)
    for (const [i, id] of ids.entries()) {
      await c.query('UPDATE provider_registry SET priority = $2, updated_by = $3, updated_at = now() WHERE id = $1', [id, (i + 1) * 10, by])
    }
  })
}
