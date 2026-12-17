import 'server-only'
import { TeamError } from '@controller/lib/team-access/errors'
import { ADAPTER_CREDENTIALS, type ProviderKind, type RegistryPayload, type RegistryProviderView, type TestOutcome } from './model'
import { gatewayRegistry, testOnGateway, type GatewayDraft, type GatewayRegistry } from './gateway'
import type { ProviderPatch, ProviderWrite } from './repo'
import { listProviders } from './repo'
import { parseCourierConfig } from '@/lib/shipping/providers/generic/config'
import {
  checkAdapter, checkAiConfig, checkBaseUrl, checkCredentials, checkGenericConfig, checkLabel, checkModels, checkPriority,
  checkSlug, kindOf,
} from './validate'

// What the registry API does beyond plain rows: join the gateway's view, read and check input, run tests.

function withLive(p: RegistryProviderView, gw: GatewayRegistry | null): RegistryProviderView {
  if (p.kind !== 'ai') {
    // The controller calls Places itself, so it can say whether the key is set.
    return { ...p, secrets: Object.entries(p.credentials).map(([field, env]) => ({ field, env, set: p.kind === 'places' ? !!process.env[env]?.trim() : null })) }
  }
  const row = gw?.providers.find(r => r.slug === p.slug) ?? null
  const live = row ? { configured: row.configured, missing: row.missing, capabilities: row.capabilities, ...(row.invalid ? { invalid: row.invalid } : {}) } : null
  const secrets = p.builtin
    ? (row?.missing ?? []).map(env => ({ field: 'key', env, set: false }))
    : Object.entries(p.credentials).map(([field, env]) => ({ field, env, set: row ? !row.missing.includes(env) : null }))
  return { ...p, live, secrets }
}

export async function registryPayload(kind?: ProviderKind): Promise<RegistryPayload> {
  const [providers, gw] = await Promise.all([listProviders(kind), !kind || kind === 'ai' ? gatewayRegistry() : Promise.resolve(null)])
  return {
    providers: providers.map(p => withLive(p, gw)),
    gateway: { reachable: !!gw, loadedAt: gw?.loadedAt ?? null, ...(gw?.error ? { error: gw.error } : {}) },
  }
}

const bool = (v: unknown, what: string): boolean => (typeof v === 'boolean' ? v : (() => { throw new TeamError(400, `${what} must be true or false`) })())

/** Settings checks per kind for the generic HTTP adapter. */
const genericChecks: Partial<Record<ProviderKind, (config: Record<string, unknown>) => string[]>> = {
  courier: c => {
    const r = parseCourierConfig(c)
    return r.ok ? [] : [r.error]
  },
}

function config(kind: ProviderKind, adapter: string, v: unknown): Record<string, unknown> {
  return kind === 'ai' ? checkAiConfig(adapter, v) : checkGenericConfig(v, genericChecks[kind])
}

export function parseCreate(b: Record<string, unknown>): ProviderWrite {
  const kind = kindOf(b.kind)
  const adapter = checkAdapter(kind, b.adapter)
  return {
    kind,
    slug: checkSlug(kind, b.slug),
    label: checkLabel(b.label),
    adapter,
    baseUrl: checkBaseUrl(b.baseUrl),
    config: config(kind, adapter, b.config),
    credentials: checkCredentials(b.credentials, ADAPTER_CREDENTIALS[adapter] ?? []),
    enabled: b.enabled === undefined ? true : bool(b.enabled, 'enabled'),
    priority: b.priority === undefined ? 100 : checkPriority(b.priority),
    models: kind === 'ai' ? checkModels(b.models, true) : [],
  }
}

/** A coded provider takes only the switch, priority, label and (AI) its added models. */
export function parsePatch(current: RegistryProviderView, b: Record<string, unknown>): ProviderPatch {
  const p: ProviderPatch = {}
  if (b.label !== undefined) p.label = checkLabel(b.label)
  if (b.enabled !== undefined) p.enabled = bool(b.enabled, 'enabled')
  if (b.priority !== undefined) p.priority = checkPriority(b.priority)
  if (b.models !== undefined) {
    if (current.kind !== 'ai') throw new TeamError(400, 'only AI providers list models')
    p.models = checkModels(b.models, !current.builtin)
  }
  const custom = ['baseUrl', 'config', 'credentials'].filter(k => b[k] !== undefined)
  if (custom.length && current.builtin) throw new TeamError(400, `${custom.join(', ')} cannot be changed on a provider coded in the platform`)
  if (b.baseUrl !== undefined) p.baseUrl = checkBaseUrl(b.baseUrl)
  if (b.config !== undefined) p.config = config(current.kind, current.adapter, b.config)
  if (b.credentials !== undefined) p.credentials = checkCredentials(b.credentials, ADAPTER_CREDENTIALS[current.adapter] ?? [])
  if (!Object.keys(p).length) throw new TeamError(400, 'Nothing to update')
  return p
}

export function gatewayDraft(p: RegistryProviderView): GatewayDraft {
  return {
    slug: p.slug,
    label: p.label,
    adapter: p.adapter,
    base_url: p.baseUrl,
    config: p.config,
    credentials: p.credentials,
    models: p.models.filter(m => m.enabled).map(m => ({ model_id: m.modelId, label: m.label, capabilities: m.capabilities, default_for: m.defaultFor, config: m.config })),
  }
}

/** A saved generic courier, called from the controller with the key in the controller's own env. */
async function testCourier(p: RegistryProviderView): Promise<TestOutcome> {
  const parsed = parseCourierConfig(p.config)
  if (!parsed.ok) return { ok: false, message: parsed.error }
  if (!p.baseUrl) return { ok: false, message: 'Set the base URL first.' }
  const env = p.credentials.api_key ?? ''
  const key = env ? process.env[env] ?? '' : ''
  if (parsed.config.auth.type !== 'none' && !key) {
    return { ok: false, message: `${env || 'The key env var'} is not set on the controller, so it cannot call ${p.label} from here. Stores read the key from their own pods.` }
  }
  const op = parsed.config.operations.test ? 'test' : parsed.config.operations.serviceability ? 'serviceability' : null
  if (!op) return { ok: false, message: 'Add a test or serviceability operation to check the connection.' }
  const { callOperation } = await import('@/lib/shipping/providers/generic/courier')
  const row = { slug: p.slug, label: p.label, builtin: false, enabled: true, priority: p.priority, baseUrl: p.baseUrl, config: p.config, credentials: p.credentials }
  await callOperation({ row, config: parsed.config, baseUrl: p.baseUrl, creds: { api_key: key } }, op, { pin: '110001', originPin: '110001', cod: false, weightKg: 0.5 })
  return { ok: true, message: `${p.label} answered the ${op} call.` }
}

type Tester = (p: RegistryProviderView) => Promise<TestOutcome>
const testers: Partial<Record<ProviderKind, Tester>> = { courier: testCourier }

async function testCoded(p: RegistryProviderView): Promise<TestOutcome> {
  if (p.kind === 'courier' && p.slug === 'delhivery') {
    const [{ centralDelhivery }, { verifyDelhiveryToken }] = await Promise.all([import('@/lib/integrations/central'), import('@/lib/shipping/delhivery')])
    const v = await centralDelhivery()
    if (!v) return { ok: false, message: 'No central Delhivery account is set; stores on their own account are not affected.' }
    const r = await verifyDelhiveryToken(v.token)
    return { ok: r === 'valid', message: r === 'valid' ? 'Delhivery accepted the token.' : r === 'invalid' ? 'Delhivery rejected the token.' : 'Could not reach Delhivery.' }
  }
  if (p.kind === 'courier' && p.slug === 'shiprocket') {
    const [{ centralShiprocket }, { getProvider }] = await Promise.all([import('@/lib/integrations/central'), import('@/lib/shipping/providers')])
    const v = await centralShiprocket()
    if (!v) return { ok: false, message: 'No central Shiprocket account is set; stores on their own account are not affected.' }
    const r = await getProvider('shiprocket').verifyCredentials({ email: v.email, password: v.password })
    return { ok: r === 'valid', message: r === 'valid' ? 'Shiprocket accepted the API user.' : r === 'invalid' ? 'Shiprocket rejected the API user.' : 'Could not reach Shiprocket.' }
  }
  if (p.kind === 'places' && p.slug === 'google_places') {
    const { placesProvider, testPlacesKey } = await import('@controller/lib/outreach/places/client')
    const v = await placesProvider()
    if (!v.key) return { ok: false, message: `${v.env} is not set on the controller.` }
    return testPlacesKey(v.key)
  }
  return { ok: true, message: `${p.label} is coded in the platform; its account is tested where it is configured.` }
}

/** Never throws: a failed test is an outcome. */
export async function testProvider(p: RegistryProviderView): Promise<TestOutcome> {
  const started = Date.now()
  try {
    if (p.kind === 'ai') return await testOnGateway(p.builtin ? { slug: p.slug } : { provider: gatewayDraft(p) })
    const out = p.builtin ? await testCoded(p) : testers[p.kind] ? await testers[p.kind]!(p) : { ok: false, message: 'No test for this provider yet.' }
    return { latencyMs: Date.now() - started, ...out }
  } catch (err) {
    return { ok: false, message: (err as Error)?.message?.slice(0, 300) || 'The test failed.', latencyMs: Date.now() - started }
  }
}
