import { TeamError } from '@controller/lib/team-access/errors'
import {
  AI_CAPABILITIES, KIND_ADAPTERS, MODEL_ID_RE, PRICE_UNITS, PROVIDER_ENV_RE, PROVIDER_KINDS, SLUG_RE,
  type AiCapability, type ProviderKind, type RegistryModelView,
} from './model'

// Checks what the registry page sends. A custom provider's row is read by the AI gateway or store-core with the same
// rules, so a row that passes here is one they will use.

/** Names coded in the platform, per kind: a custom row may not take one. */
export const BUILTIN_SLUGS: Record<ProviderKind, readonly string[]> = {
  ai: ['anthropic', 'razer', 'ollama', 'azure', 'google', 'replicate', 'sarvam', 'pexels', 'pixabay'],
  courier: ['delhivery', 'shiprocket', 'manual'],
  sms: ['twilio', 'aws'],
  whatsapp: ['twilio', 'aws', 'meta'],
  places: ['google_places'],
}

const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata', '[fd00:ec2::254]'])
const LINK_LOCAL = /^169\.254\.\d{1,3}\.\d{1,3}$/
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
// Header values are stored as typed: a key belongs in a secret, never in one of these.
const SECRET_HEADERS = new Set(['authorization', 'api-key', 'x-api-key', 'x-goog-api-key', 'cookie', 'proxy-authorization'])
const AUTH_HEADERS = ['bearer', 'api-key', 'x-api-key']
const MAX_MODELS = 100
const MAX_CONFIG_BYTES = 32_000

const bad = (msg: string): never => { throw new TeamError(400, msg) }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function kindOf(v: unknown): ProviderKind {
  return PROVIDER_KINDS.find(k => k === v) ?? bad(`kind must be one of ${PROVIDER_KINDS.join(', ')}`)
}

export function checkSlug(kind: ProviderKind, v: unknown): string {
  const slug = typeof v === 'string' ? v.trim() : ''
  if (!SLUG_RE.test(slug)) bad('slug must be 2-32 lowercase letters, digits, - or _, starting with a letter')
  if (BUILTIN_SLUGS[kind].includes(slug)) bad(`${slug} is a provider coded in the platform; pick another slug`)
  return slug
}

export function checkLabel(v: unknown): string {
  const label = typeof v === 'string' ? v.trim() : ''
  if (!label || label.length > 80) bad('label is required (80 characters at most)')
  return label
}

export function checkPriority(v: unknown): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 0 || n > 10_000) bad('priority must be a whole number from 0 to 10000')
  return n
}

/** An http(s) URL that is not a link-local or cloud-metadata address. */
export function checkBaseUrl(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) return bad('base URL is required')
  let u: URL
  try { u = new URL(v.trim()) } catch { return bad('base URL is not a URL') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') bad('base URL must be http or https')
  if (u.username || u.password) bad('base URL may not carry a user or password; keys go in a secret')
  const host = u.hostname.toLowerCase()
  if (METADATA_HOSTS.has(host) || LINK_LOCAL.test(host)) bad('base URL points at a metadata or link-local address')
  return u.toString().replace(/\/+$/, '')
}

/** field -> env var name; only PROVIDER_* names, so a row can never point a provider at another secret. */
export function checkCredentials(v: unknown, fields: readonly string[]): Record<string, string> {
  if (v != null && !isObj(v)) bad('credentials must map a field to an env var name')
  const out: Record<string, string> = {}
  for (const [field, env] of Object.entries((v ?? {}) as Record<string, unknown>)) {
    if (!fields.includes(field)) bad(`unknown credential field ${field}`)
    if (env === '' || env == null) continue
    if (typeof env !== 'string' || !PROVIDER_ENV_RE.test(env)) bad(`${field}: the env var name must look like PROVIDER_ACME_API_KEY`)
    out[field] = env as string
  }
  return out
}

function checkHeaders(v: unknown): Record<string, string> | undefined {
  if (v == null) return undefined
  if (!isObj(v)) return bad('headers must be name: value pairs')
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(v)) {
    if (!HEADER_NAME.test(name)) bad(`header name ${name} is not valid`)
    if (SECRET_HEADERS.has(name.toLowerCase())) bad(`${name} carries a key: set the key as a secret instead`)
    if (typeof value !== 'string' || value.length > 500) bad(`header ${name} needs a text value`)
    out[name] = value as string
  }
  return Object.keys(out).length ? out : undefined
}

/** Non-secret settings of an AI adapter. */
export function checkAiConfig(adapter: string, v: unknown): Record<string, unknown> {
  if (v != null && !isObj(v)) bad('config must be an object')
  const c = (v ?? {}) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  if (c.authHeader != null && c.authHeader !== '') {
    if (adapter === 'gemini') bad('the Gemini API always sends x-goog-api-key')
    if (!AUTH_HEADERS.includes(String(c.authHeader))) bad(`authHeader must be one of ${AUTH_HEADERS.join(', ')}`)
    out.authHeader = c.authHeader
  }
  const headers = checkHeaders(c.headers)
  if (headers) out.headers = headers
  if (c.apiVersion != null && c.apiVersion !== '') {
    if (typeof c.apiVersion !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(c.apiVersion)) bad('apiVersion is not valid')
    out.apiVersion = c.apiVersion
  }
  if (c.timeoutMs != null && c.timeoutMs !== '') {
    const n = Number(c.timeoutMs)
    if (!Number.isInteger(n) || n < 1000 || n > 600_000) bad('timeoutMs must be from 1000 to 600000')
    out.timeoutMs = n
  }
  if (c.maxTokensParam != null && c.maxTokensParam !== '') {
    if (c.maxTokensParam !== 'max_tokens' && c.maxTokensParam !== 'max_completion_tokens') bad('maxTokensParam must be max_tokens or max_completion_tokens')
    out.maxTokensParam = c.maxTokensParam
  }
  return out
}

/** A generic adapter's settings: an object of bounded size, checked in full by the adapter that reads it. */
export function checkGenericConfig(v: unknown, check?: (config: Record<string, unknown>) => string[]): Record<string, unknown> {
  if (v != null && !isObj(v)) bad('config must be an object')
  const c = (v ?? {}) as Record<string, unknown>
  if (JSON.stringify(c).length > MAX_CONFIG_BYTES) bad('config is too large')
  const problems = check ? check(c) : []
  if (problems.length) bad(problems.slice(0, 5).join('; '))
  return c
}

const caps = (v: unknown, what: string): AiCapability[] => {
  if (!Array.isArray(v)) return bad(`${what} must be a list`)
  const out = [...new Set(v)]
  for (const c of out) if (!AI_CAPABILITIES.includes(c as AiCapability)) bad(`${what}: ${String(c)} is not a capability`)
  return out as AiCapability[]
}

/** A provider's models. Custom providers never serve video (job APIs differ per vendor). */
export function checkModels(v: unknown, custom: boolean): RegistryModelView[] {
  if (v == null) return []
  if (!Array.isArray(v)) return bad('models must be a list')
  if (v.length > MAX_MODELS) bad(`at most ${MAX_MODELS} models`)
  const seen = new Set<string>()
  return v.map((raw, i): RegistryModelView => {
    if (!isObj(raw)) return bad('each model must be an object')
    const modelId = typeof raw.modelId === 'string' ? raw.modelId.trim() : ''
    if (!MODEL_ID_RE.test(modelId)) bad(`model id "${modelId}" is not valid`)
    if (seen.has(modelId)) bad(`model ${modelId} is listed twice`)
    seen.add(modelId)
    const capabilities = caps(raw.capabilities, modelId)
    if (!capabilities.length) bad(`${modelId}: pick what it serves`)
    if (custom && capabilities.includes('video')) bad(`${modelId}: a custom provider cannot serve video`)
    const defaultFor = caps(raw.defaultFor ?? [], `${modelId} default`).filter(c => capabilities.includes(c))
    const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 128) : modelId
    const config = raw.config == null ? {} : isObj(raw.config) ? raw.config : bad(`${modelId}: config must be an object`)
    if (JSON.stringify(config).length > 4000) bad(`${modelId}: config is too large`)
    const units = new Set(capabilities.flatMap(c => PRICE_UNITS[c]))
    const costs: Record<string, number> = {}
    for (const [unit, value] of Object.entries(isObj(raw.costs) ? raw.costs : {})) {
      if (value === '' || value == null) continue
      if (!units.has(unit)) bad(`${modelId}: ${unit} is not a unit of what it serves`)
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0 || n >= 1_000_000) bad(`${modelId}: ${unit} cost must be a non-negative amount`)
      costs[unit] = Math.round(n * 10000) / 10000
    }
    return { modelId, label, capabilities, defaultFor, enabled: raw.enabled !== false, sort: i, config, costs }
  })
}

export function checkAdapter(kind: ProviderKind, v: unknown): string {
  const adapter = String(v ?? '')
  if (!KIND_ADAPTERS[kind].includes(adapter)) {
    bad(KIND_ADAPTERS[kind].length ? `adapter must be one of ${KIND_ADAPTERS[kind].join(', ')}` : `no custom ${kind} provider can be added`)
  }
  return adapter
}
