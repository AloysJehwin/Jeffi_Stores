// AI enrichment: its own endpoint (POST /v1/enrich) and capability. A store switches it on or off in its admin panel
// (control-plane tenant_ai_enrichment); the gateway refuses when it is off, and /v1/chat refuses enrichment outright.

import type { AiChatRequest, AiChatResponse, EnrichResponse, ModelChoice, TokenUsage } from '../../sdk/types'
import { CodedHttpError } from './errors'
import { registry, type ProviderRegistry } from './registry'

export interface EnrichPool { query(sql: string, params?: unknown[]): Promise<{ rows: any[] }> }

export interface EnrichDeps {
  /** The control-plane pool the registry reads (AI_CACHE_PG_URL); null when the gateway has no database. */
  pool: EnrichPool | null
  /** The chat pipeline; `route` (providers in order, each served by its enrich model) replaces the text order. */
  chat: (req: AiChatRequest, route?: string[]) => Promise<AiChatResponse>
  registry?: ProviderRegistry
  now?: () => number
}

export const FLAGSHIP_TENANT = '00000000-0000-0000-0000-000000000000'
export const ENRICH_OFF = 'AI enrichment is switched off for this store.'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CACHE_MS = 30_000

const SQL_SWITCH = 'SELECT enabled FROM tenant_ai_enrichment WHERE tenant_id = $1::uuid'
const SQL_CALL_PRICE = `SELECT cost_inr::float8 AS cost_inr FROM ai_price_list
  WHERE active AND capability = 'text' AND unit_type = 'call' AND provider = ANY($1::text[]) AND model = $2 LIMIT 1`

const switches = new Map<string, { enabled: boolean; at: number }>()
const callPrices = new Map<string, { price: number | null; at: number }>()

export function clearEnrichCache(): void { switches.clear(); callPrices.clear() }

/** The store the call is for: its UUID, else (absent or 'platform') the flagship. */
export const enrichTenant = (ns: unknown): string => (typeof ns === 'string' && UUID.test(ns) ? ns.toLowerCase() : FLAGSHIP_TENANT)

/** Fails closed: no pool, a read error, no row or a false flag all refuse. Successful reads are kept for 30 s. */
export async function enrichmentAllowed(tenantId: string, deps: Pick<EnrichDeps, 'pool' | 'now'>): Promise<boolean> {
  const now = (deps.now ?? Date.now)()
  const hit = switches.get(tenantId)
  if (hit && now - hit.at < CACHE_MS) return hit.enabled
  if (!deps.pool) return false
  try {
    const { rows } = await deps.pool.query(SQL_SWITCH, [tenantId])
    const enabled = rows[0]?.enabled === true
    switches.set(tenantId, { enabled, at: now })
    return enabled
  } catch (err) {
    console.warn(`[ai-gateway] enrichment switch read failed, refusing: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`)
    return false
  }
}

/** /v1/chat and /v1/chat/stream never carry enrichment: it would skip the store's switch. */
export function rejectEnrichment(body: unknown): void {
  const b = (body && typeof body === 'object' ? body : {}) as { feature?: unknown; modelHint?: unknown }
  if (b.feature === 'enrichment' || b.modelHint === 'enrich') {
    throw new CodedHttpError(400, 'Enrichment goes through /v1/enrich.', 'use_enrich_endpoint')
  }
}

/** Registry providers that serve 'enrich', in priority order, each with its enrich model; empty when none do. */
export function enrichRoute(reg: ProviderRegistry = registry): { route: string[]; models: ModelChoice } {
  const rows = reg.snapshot().rows
    .filter(r => r.enabled && !r.invalid && r.capabilities.includes('enrich'))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => ((a.r.priority ?? Infinity) === (b.r.priority ?? Infinity) ? a.i - b.i : (a.r.priority ?? Infinity) < (b.r.priority ?? Infinity) ? -1 : 1))
  const route: string[] = []
  const models: ModelChoice = {}
  for (const { r } of rows) {
    const model = reg.pickModel(r.slug, 'enrich')
    if (!model) continue
    route.push(r.slug)
    models[r.slug] = model
  }
  return { route, models }
}

/** One call's price from an active ai_price_list row (text, 'call'); null when there is none or it cannot be read. */
async function callPrice(provider: string, model: string, deps: Pick<EnrichDeps, 'pool' | 'now'>): Promise<number | null> {
  if (!deps.pool) return null
  const now = (deps.now ?? Date.now)()
  const key = `${provider}\u0000${model}`
  const hit = callPrices.get(key)
  if (hit && now - hit.at < CACHE_MS) return hit.price
  try {
    const names = provider === 'ollama' ? ['ollama', 'razer'] : [provider]
    const { rows } = await deps.pool.query(SQL_CALL_PRICE, [names, model])
    const n = rows[0] ? Number(rows[0].cost_inr) : NaN
    const price = Number.isFinite(n) && n >= 0 ? n : null
    callPrices.set(key, { price, at: now })
    return price
  } catch {
    return null
  }
}

export async function handleEnrich(raw: unknown, deps: EnrichDeps): Promise<EnrichResponse> {
  const body = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as AiChatRequest
  if (!(await enrichmentAllowed(enrichTenant(body.cacheNamespace), deps))) throw new CodedHttpError(403, ENRICH_OFF, 'enrichment_off')
  const req = { ...body, feature: 'enrichment', modelHint: 'enrich' } as AiChatRequest
  // A chosen provider (checked in server.ts) runs alone, with its chosen model or its enrich default.
  const reg = deps.registry ?? registry
  const pin = typeof body.provider === 'string' && body.provider ? body.provider : undefined
  const pinModel = pin ? body.models?.[pin] ?? reg.pickModel(pin, 'enrich') : undefined
  const { route, models } = pin ? { route: [pin], models: pinModel ? { [pin]: pinModel } : {} } : enrichRoute(reg)
  const res = route.length ? await deps.chat({ ...req, models }, route) : await deps.chat(req)
  // A cache hit costs nothing; a served call is flat-priced when the price list has a per-call row.
  const price = res.cache ? null : await callPrice(res.provider, res.model, deps)
  const usage: TokenUsage | undefined = price == null ? res.usage
    : { ...(res.usage ?? { promptTokens: 0, completionTokens: 0, costInr: 0 }), costInr: price, units: [{ type: 'call', qty: 1 }] }
  return { ...res, ...(usage ? { usage } : {}), capability: 'enrich' }
}
