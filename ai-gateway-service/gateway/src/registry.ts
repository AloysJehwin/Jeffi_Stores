// The provider registry as the gateway sees it: rows from the control-plane DB (provider_registry, kind 'ai'), kept in
// memory and refreshed on a timer. Empty (no pool, no table, no rows) it changes nothing: every accessor then answers
// as if the registry did not exist. See infra/docs/PROVIDER_REGISTRY.md.

import type { ModelOption } from '../../sdk/types'
import { setRegistryPrices, type RegistryPriceRow } from './pricing'
import { createCustomProvider } from './providers/registry'
import {
  BUILTIN_AI_PROVIDERS, PROVIDER_ENV_RE, REGISTRY_ADAPTERS, REGISTRY_CAPABILITIES, SLUG_RE,
  type CustomProvider, type CustomProviderFactory, type RegistryAdapter, type RegistryAdapterConfig, type RegistryCapability,
  type RegistryModel, type RegistryProviderDef,
} from './providers/registry/types'

export type RouteCap = RegistryCapability | 'stock'
export type OrderSource = 'env' | 'registry' | 'default'

export interface RawModelRow { model_id?: unknown; label?: unknown; capabilities?: unknown; default_for?: unknown; config?: unknown }
export interface RawProviderRow {
  slug?: unknown; label?: unknown; adapter?: unknown; base_url?: unknown; config?: unknown; credentials?: unknown
  enabled?: unknown; priority?: unknown; builtin?: unknown; models?: RawModelRow[] | null
}

export interface RegistryEntry {
  slug: string
  label: string
  adapter: string
  builtin: boolean
  enabled: boolean
  priority: number | null
  /** Enabled models, validated. */
  models: RegistryModel[]
  /** Credential field -> env var name (PROVIDER_*), custom providers only. */
  credentials: Record<string, string>
  /** Set for a valid custom row. */
  def?: RegistryProviderDef
  /** Why the row is skipped. */
  invalid?: string
}

export interface Queryable { query(sql: string): Promise<{ rows: any[] }> }

// A custom slug may not take a coded provider's name or a price namespace the gateway uses itself.
const RESERVED = new Set<string>([...BUILTIN_AI_PROVIDERS, 'ollama'])
const MODEL_ID = /^[A-Za-z0-9._:/@-]{1,128}$/
const AUTH_HEADERS = new Set(['bearer', 'api-key', 'x-api-key'])
const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata', '[fd00:ec2::254]'])
const LINK_LOCAL = /^169\.254\.\d{1,3}\.\d{1,3}$/
/** Capability -> the adapter method that serves it. */
const METHOD: Record<RegistryCapability, keyof CustomProvider> = {
  text: 'chat', vision: 'vision', image: 'generateImage', video: 'chat', stt: 'transcribe', tts: 'speak', embed: 'embed', enrich: 'chat',
}

const warnedOnce = new Set<string>()
function warnOnce(msg: string): void {
  if (warnedOnce.has(msg)) return
  warnedOnce.add(msg)
  console.warn(`[ai-gateway] registry: ${msg}`)
}

const caps = (v: unknown): RegistryCapability[] =>
  Array.isArray(v) ? [...new Set(v.filter((c): c is RegistryCapability => REGISTRY_CAPABILITIES.includes(c as RegistryCapability)))] : []

/** An http(s) URL that is not a link-local or cloud-metadata address; the reason when it is not. */
export function checkBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return 'base_url is required'
  let u: URL
  try { u = new URL(raw.trim()) } catch { return 'base_url is not a URL' }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'base_url must be http or https'
  const host = u.hostname.toLowerCase()
  if (METADATA_HOSTS.has(host) || LINK_LOCAL.test(host)) return 'base_url points at a metadata or link-local address'
  return null
}

function parseModels(raw: unknown, custom: boolean): RegistryModel[] {
  if (!Array.isArray(raw)) return []
  const out: RegistryModel[] = []
  for (const m of raw as RawModelRow[]) {
    const id = typeof m?.model_id === 'string' ? m.model_id.trim() : ''
    if (!MODEL_ID.test(id) || out.some(x => x.id === id)) continue
    // Video job APIs differ per vendor: a custom provider never serves it.
    const capabilities = caps(m.capabilities).filter(c => !(custom && c === 'video'))
    if (!capabilities.length) continue
    out.push({
      id,
      label: typeof m.label === 'string' && m.label.trim() ? m.label.trim() : id,
      capabilities,
      defaultFor: caps(m.default_for).filter(c => capabilities.includes(c)),
      config: m.config && typeof m.config === 'object' && !Array.isArray(m.config) ? (m.config as Record<string, unknown>) : {},
    })
  }
  return out
}

function parseAdapterConfig(raw: unknown): RegistryAdapterConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: RegistryAdapterConfig = {}
  if (typeof r.authHeader === 'string' && AUTH_HEADERS.has(r.authHeader)) out.authHeader = r.authHeader as RegistryAdapterConfig['authHeader']
  if (r.headers && typeof r.headers === 'object' && !Array.isArray(r.headers)) {
    const h = Object.entries(r.headers as Record<string, unknown>).filter(([, v]) => typeof v === 'string') as [string, string][]
    if (h.length) out.headers = Object.fromEntries(h)
  }
  if (typeof r.apiVersion === 'string' && r.apiVersion) out.apiVersion = r.apiVersion
  if (typeof r.timeoutMs === 'number' && Number.isFinite(r.timeoutMs) && r.timeoutMs > 0) out.timeoutMs = r.timeoutMs
  return out
}

/** One DB row (or a controller draft in the same shape) as an entry; a row that fails validation is returned with
 *  `invalid` set rather than thrown, so it can be reported. */
export function parseRegistryRow(row: RawProviderRow): RegistryEntry {
  const slug = typeof row.slug === 'string' ? row.slug : String(row.slug ?? '')
  const base: RegistryEntry = {
    slug,
    label: typeof row.label === 'string' && row.label ? row.label : slug,
    adapter: typeof row.adapter === 'string' ? row.adapter : '',
    builtin: row.builtin === true,
    enabled: row.enabled !== false,
    priority: row.priority != null && Number.isFinite(Number(row.priority)) ? Number(row.priority) : null,
    models: [],
    credentials: {},
  }
  const bad = (invalid: string): RegistryEntry => ({ ...base, invalid })
  if (!SLUG_RE.test(slug)) return bad('slug must be 2-32 lowercase letters, digits, - or _, starting with a letter')
  if (base.builtin) {
    if (!(BUILTIN_AI_PROVIDERS as readonly string[]).includes(slug)) return bad('not a coded provider')
    return { ...base, models: parseModels(row.models, false) }
  }
  if (RESERVED.has(slug)) return bad('slug is the name of a coded provider')
  if (!REGISTRY_ADAPTERS.includes(base.adapter as RegistryAdapter)) return bad(`adapter must be one of ${REGISTRY_ADAPTERS.join(', ')}`)
  const urlProblem = checkBaseUrl(row.base_url)
  if (urlProblem) return bad(urlProblem)

  const credentials: Record<string, string> = {}
  for (const [field, env] of Object.entries((row.credentials && typeof row.credentials === 'object' ? row.credentials : {}) as Record<string, unknown>)) {
    if (typeof env === 'string' && PROVIDER_ENV_RE.test(env)) credentials[field] = env
    else warnOnce(`${slug}: credential "${field}" dropped, env var names must match ${PROVIDER_ENV_RE}`)
  }
  const models = parseModels(row.models, true)
  const def: RegistryProviderDef = {
    slug, label: base.label, adapter: base.adapter as RegistryAdapter, baseUrl: String(row.base_url).trim().replace(/\/+$/, ''),
    config: parseAdapterConfig(row.config), credentials, models,
  }
  return { ...base, models, credentials, def }
}

export function parseRegistryRows(rows: RawProviderRow[]): RegistryEntry[] {
  const seen = new Set<string>()
  return rows.map(r => {
    const e = parseRegistryRow(r)
    if (!e.invalid && seen.has(e.slug)) return { ...e, invalid: 'duplicate slug' }
    seen.add(e.slug)
    return e
  })
}

const SQL_PROVIDERS = `SELECT p.slug, p.label, p.adapter, p.base_url, p.config, p.credentials, p.enabled, p.priority, p.builtin,
  COALESCE(json_agg(json_build_object('model_id', m.model_id, 'label', m.label, 'capabilities', m.capabilities,
    'default_for', m.default_for, 'config', m.config) ORDER BY m.sort, m.model_id) FILTER (WHERE m.id IS NOT NULL), '[]'::json) AS models
  FROM provider_registry p LEFT JOIN provider_registry_models m ON m.provider_id = p.id AND m.enabled
  WHERE p.kind = 'ai' GROUP BY p.id ORDER BY p.priority, p.slug`
const SQL_PRICES = 'SELECT provider, model, unit_type, cost_inr::float8 AS cost_inr FROM ai_price_list WHERE active'

const missingTable = (e: unknown) => (e as { code?: string } | null)?.code === '42P01'

export interface RegistrySnapshotRow {
  slug: string; label: string; adapter: string; builtin: boolean; enabled: boolean; priority: number | null
  capabilities: string[]; configured: boolean; missing: string[]; invalid?: string
}

export class ProviderRegistry {
  loadedAt: number | null = null
  error: string | undefined
  private entries = new Map<string, RegistryEntry>()
  private customs = new Map<string, CustomProvider>()
  private pool: Queryable | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private create: CustomProviderFactory
  private readonly now: () => number
  private priceKeys: Set<string> | null = null

  constructor(opts: { create?: CustomProviderFactory; now?: () => number } = {}) {
    this.create = opts.create ?? createCustomProvider
    this.now = opts.now ?? Date.now
  }

  /** For tests: the adapters are replaced before rows are applied. */
  setFactory(create: CustomProviderFactory): void { this.create = create }

  /** Replace the state from raw rows and price rows (also what load() ends with). */
  apply(rows: RawProviderRow[], prices: RegistryPriceRow[] = []): void {
    const entries = parseRegistryRows(rows)
    const customs = new Map<string, CustomProvider>()
    for (const e of entries) {
      if (e.invalid) { warnOnce(`row "${e.slug}" skipped: ${e.invalid}`); continue }
      if (!e.def || !e.enabled) continue
      try { customs.set(e.slug, this.create(e.def)) } catch (err) { e.invalid = `adapter failed: ${err instanceof Error ? err.message : String(err)}` }
    }
    const byslug = new Map<string, RegistryEntry>()
    for (const e of entries) if (!byslug.has(e.slug)) byslug.set(e.slug, e)
    this.entries = byslug
    this.customs = customs
    const added: Record<string, string[]> = {}
    for (const e of entries) if (e.builtin && !e.invalid) added[e.slug] = e.models.map(m => m.id)
    setRegistryPrices(prices, added)
    this.priceKeys = new Set(prices.map(r => `${r.provider}\u0000${r.model}`))
    this.loadedAt = this.now()
    this.error = undefined
  }

  clear(): void {
    this.entries = new Map()
    this.customs = new Map()
    setRegistryPrices([])
    this.priceKeys = null
    this.loadedAt = null
    this.error = undefined
  }

  async load(pool: Queryable | null): Promise<void> {
    if (!pool) {
      if (this.loadedAt === null) { warnOnce('no database: the registry is empty and the gateway routes as coded'); this.clear() }
      return
    }
    try {
      const { rows } = await pool.query(SQL_PROVIDERS)
      const prices = await pool.query(SQL_PRICES).then(r => r.rows as RegistryPriceRow[]).catch(e => { if (missingTable(e)) return []; throw e })
      this.apply(rows, prices)
    } catch (err) {
      if (missingTable(err)) {
        warnOnce('provider_registry table is missing: the registry is empty and the gateway routes as coded')
        this.apply([], [])
        return
      }
      this.error = err instanceof Error ? err.message : String(err)
      console.warn(`[ai-gateway] registry load failed, keeping the last good state: ${this.error.slice(0, 300)}`)
    }
  }

  start(pool: Queryable | null, intervalMs: number): void {
    this.stop()
    this.pool = pool
    void this.load(pool)
    this.timer = setInterval(() => void this.load(this.pool), intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  reload(): Promise<void> { return this.load(this.pool) }

  // ── Accessors: pure and synchronous ──
  hasRows(): boolean { return this.entries.size > 0 }
  isDisabled(slug: string): boolean { const e = this.entries.get(slug); return !!e && !e.invalid && !e.enabled }
  priorityOf(slug: string): number | undefined { const e = this.entries.get(slug); return e && !e.invalid && e.priority != null ? e.priority : undefined }
  custom(slug: string): CustomProvider | undefined { return this.customs.get(slug) }
  /** An active ai_price_list row for the model or the provider's '*' row (razer and ollama share rows); null when no
   *  price list was loaded (no database). */
  priced(provider: string, model: string): boolean | null {
    const keys = this.priceKeys
    if (!keys) return null
    const names = provider === 'razer' || provider === 'ollama' ? ['razer', 'ollama'] : [provider]
    return names.some(n => keys.has(`${n}\u0000${model}`) || keys.has(`${n}\u0000*`))
  }
  /** A custom row exists (even switched off or invalid), as opposed to a name the gateway never heard of. */
  hasCustomRow(slug: string): boolean { const e = this.entries.get(slug); return !!e && !e.builtin }
  known(slug: string): boolean {
    return ((BUILTIN_AI_PROVIDERS as readonly string[]).includes(slug) && !this.isDisabled(slug)) || this.customs.has(slug)
  }

  private modelsFor(e: RegistryEntry, cap: RegistryCapability): RegistryModel[] {
    return e.models.filter(m => m.capabilities.includes(cap))
  }

  private serving(cap: RegistryCapability, configuredOnly: boolean): CustomProvider[] {
    const method = METHOD[cap]
    if (cap === 'video') return []
    return [...this.customs.values()].filter(cp => {
      const e = this.entries.get(cp.slug)
      return !!e && this.modelsFor(e, cap).length > 0 && typeof cp[method] === 'function' && (!configuredOnly || cp.configured())
    })
  }

  /** Enabled, configured custom providers with an enabled model for `cap`. */
  customFor(cap: RegistryCapability): CustomProvider[] { return this.serving(cap, true) }
  /** Same without the configured test, for reports. */
  customListFor(cap: RegistryCapability): CustomProvider[] { return this.serving(cap, false) }
  customServes(slug: string, cap: RouteCap): boolean { return cap !== 'stock' && this.customFor(cap).some(c => c.slug === slug) }

  private options(e: RegistryEntry, cap: RegistryCapability): ModelOption[] {
    return this.modelsFor(e, cap).map(m => ({ id: m.id, label: m.label, ...(m.defaultFor.includes(cap) ? { default: true } : {}) }))
  }
  /** Models the registry adds to a coded provider's own list. */
  extraModels(slug: string, cap: RegistryCapability): ModelOption[] {
    const e = this.entries.get(slug)
    return e && e.builtin && !e.invalid ? this.options(e, cap) : []
  }
  customModels(slug: string, cap: RegistryCapability): ModelOption[] {
    const e = this.entries.get(slug)
    return e && this.customs.has(slug) ? this.options(e, cap) : []
  }

  /** The provider's default model for `cap`: flagged for it, else (vision) the default text model that reads images,
   *  else the first. */
  defaultModel(slug: string, cap: RegistryCapability): string | undefined {
    const e = this.entries.get(slug)
    if (!e) return undefined
    const list = this.modelsFor(e, cap)
    return (list.find(m => m.defaultFor.includes(cap)) ?? (cap === 'vision' ? list.find(m => m.defaultFor.includes('text')) : undefined) ?? list[0])?.id
  }
  /** `requested` when it is one of the provider's models for `cap`, else the default. */
  pickModel(slug: string, cap: RegistryCapability, requested?: string): string | undefined {
    const e = this.entries.get(slug)
    if (requested && e && this.modelsFor(e, cap).some(m => m.id === requested)) return requested
    return this.defaultModel(slug, cap)
  }

  snapshot(): { loadedAt: string | null; error?: string; rows: RegistrySnapshotRow[] } {
    const rows = [...this.entries.values()].map((e): RegistrySnapshotRow => {
      const cp = this.customs.get(e.slug)
      const missing = cp ? cp.missing() : Object.values(e.credentials).filter(n => !process.env[n])
      const capabilities = [...new Set(e.models.flatMap(m => m.capabilities))]
      return {
        slug: e.slug, label: e.label, adapter: e.adapter, builtin: e.builtin, enabled: e.enabled, priority: e.priority,
        capabilities, configured: cp ? cp.configured() : false, missing,
        ...(e.invalid ? { invalid: e.invalid } : {}),
      }
    })
    return { loadedAt: this.loadedAt ? new Date(this.loadedAt).toISOString() : null, ...(this.error ? { error: this.error } : {}), rows }
  }

  entry(slug: string): RegistryEntry | undefined { return this.entries.get(slug) }
  build(def: RegistryProviderDef): CustomProvider { return this.create(def) }
}

export const registry = new ProviderRegistry()

export const listOf = <T>(o: T[] | (() => T[])): T[] => (typeof o === 'function' ? o() : o)

/**
 * A capability's default order: the env var when it names providers (orderSource 'env'), else the registry rows'
 * priorities over today's order, else today's order. Switched-off providers are dropped; custom ones serving the
 * capability join after the coded ones of equal priority. A coded provider with no row sorts last (no priority).
 */
export function resolveOrder<T extends string>(cap: RouteCap, envRaw: string | undefined, def: readonly T[], reg: ProviderRegistry = registry): { order: T[]; source: OrderSource } {
  const customs = cap === 'stock' ? [] : reg.customFor(cap).map(c => c.slug as T)
  const allowed = new Set<string>([...def, ...customs])
  const fromEnv = [...new Set((envRaw ?? '').split(',').map(x => x.trim()).filter(x => allowed.has(x)))] as T[]
  if (fromEnv.length) return { order: fromEnv.filter(n => !reg.isDisabled(n)), source: 'env' }
  if (!reg.hasRows()) return { order: [...def], source: 'default' }
  const candidates = [...def, ...customs.filter(c => !def.includes(c))].map((n, i) => ({ n, i })).filter(c => !reg.isDisabled(c.n))
  const rank = (n: string) => reg.priorityOf(n) ?? Infinity
  candidates.sort((a, b) => (rank(a.n) === rank(b.n) ? a.i - b.i : rank(a.n) < rank(b.n) ? -1 : 1))
  return { order: candidates.map(c => c.n), source: 'registry' }
}
