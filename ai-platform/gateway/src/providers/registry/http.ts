// Shared plumbing for the registry adapters: the key read from its env var at call time, auth headers, timeouts.

import { ProviderError } from '../types'
import { PROVIDER_ENV_RE, type RegistryCapability, type RegistryModel, type RegistryProviderDef, type TestResult } from './types'

const DEFAULT_TIMEOUT_MS = 120_000

/** Referenced env vars that are unset or empty. A name outside PROVIDER_* is never read, so it counts as missing. */
export function missingEnv(def: RegistryProviderDef, env: NodeJS.ProcessEnv): string[] {
  return Object.values(def.credentials).filter((n): n is string => typeof n === 'string' && !!n)
    .filter(n => !PROVIDER_ENV_RE.test(n) || !(env[n] || '').trim())
}

export function apiKey(def: RegistryProviderDef, env: NodeJS.ProcessEnv): string {
  const name = def.credentials.api_key
  return name && PROVIDER_ENV_RE.test(name) ? (env[name] || '').trim() : ''
}

export function isConfigured(def: RegistryProviderDef, env: NodeJS.ProcessEnv): boolean {
  return /^https?:\/\//.test(def.baseUrl) && !missingEnv(def, env).length
}

export function authHeaders(def: RegistryProviderDef, key: string): Record<string, string> {
  const h: Record<string, string> = { ...(def.config.headers ?? {}) }
  if (!key) return h
  if (def.config.authHeader === 'api-key') h['api-key'] = key
  else if (def.config.authHeader === 'x-api-key') h['x-api-key'] = key
  else h.Authorization = `Bearer ${key}`
  return h
}

export function joinUrl(base: string, path: string, query?: Record<string, string | undefined>): string {
  const url = new URL(`${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`)
  for (const [k, v] of Object.entries(query ?? {})) if (v) url.searchParams.set(k, v)
  return url.toString()
}

/** fetch with the provider's timeout (and the caller's abort); a non-2xx is a ProviderError carrying the status. */
export async function send(def: RegistryProviderDef, url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  const t = setTimeout(() => ctrl.abort(), def.config.timeoutMs || DEFAULT_TIMEOUT_MS)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new ProviderError(def.slug, `HTTP ${res.status} ${body.slice(0, 500)}`, res.status)
    }
    return res
  } catch (err) {
    if (err instanceof ProviderError) throw err
    throw new ProviderError(def.slug, err instanceof Error ? err.message : String(err))
  } finally {
    clearTimeout(t)
    signal?.removeEventListener('abort', onAbort)
  }
}

export function assertConfigured(def: RegistryProviderDef, env: NodeJS.ProcessEnv): void {
  const missing = missingEnv(def, env)
  if (missing.length) throw new ProviderError(def.slug, `not configured: ${missing.join(', ')} unset`)
  if (!/^https?:\/\//.test(def.baseUrl)) throw new ProviderError(def.slug, 'not configured: no base URL')
}

export function modelsFor(def: RegistryProviderDef, cap: RegistryCapability): RegistryModel[] {
  return def.models.filter(m => m.capabilities.includes(cap))
}

/** A test that never throws: the vendor's model list, or why it failed. */
export async function safeTest(def: RegistryProviderDef, env: NodeJS.ProcessEnv, run: () => Promise<string[]>): Promise<TestResult> {
  const missing = missingEnv(def, env)
  if (missing.length) return { ok: false, message: `Not configured: ${missing.join(', ')} unset in the gateway` }
  if (!/^https?:\/\//.test(def.baseUrl)) return { ok: false, message: 'Not configured: no base URL' }
  try {
    const models = await run()
    const listed = models.length ? ` and listed ${models.length} model${models.length === 1 ? '' : 's'}` : ''
    const unlisted = models.length ? def.models.filter(m => !models.some(id => id === m.id || id.endsWith(`/${m.id}`))).map(m => m.id) : []
    const note = unlisted.length ? `; not in its list: ${unlisted.slice(0, 5).join(', ')}` : ''
    return { ok: true, message: `${def.label} answered${listed}${note}`, models: models.slice(0, 200) }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, message: msg.slice(0, 500) }
  }
}
