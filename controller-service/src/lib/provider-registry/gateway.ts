import 'server-only'
import { aiGatewayHeaders, aiGatewayUrl } from '@/lib/shared/ai-client'
import type { TestOutcome } from './model'

// The AI gateway's view of the registry (GET /v1/registry), a reload after a save, and connection tests. The gateway
// reads keys from its own env; nothing here sends or receives one.

export interface GatewayRegistryRow {
  slug: string
  label: string
  adapter: string
  builtin: boolean
  enabled: boolean
  priority: number | null
  capabilities: string[]
  configured: boolean
  missing: string[]
  invalid?: string
}

export interface GatewayRegistry {
  loadedAt: string | null
  error?: string
  providers: GatewayRegistryRow[]
}

/** A DB row in the shape the gateway parses (provider_registry columns, models with snake_case keys). */
export interface GatewayDraft {
  slug: string
  label: string
  adapter: string
  base_url: string | null
  config: Record<string, unknown>
  credentials: Record<string, string>
  models: { model_id: string; label: string; capabilities: string[]; default_for: string[]; config: Record<string, unknown> }[]
}

async function call<T>(path: string, init: { method: 'GET' | 'POST'; json?: unknown; timeoutMs?: number }): Promise<T | null> {
  try {
    const res = await fetch(`${aiGatewayUrl()}${path}`, {
      method: init.method,
      headers: { ...aiGatewayHeaders(), ...(init.json !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? 8000),
      cache: 'no-store',
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

/** null when the gateway did not answer. */
export const gatewayRegistry = () => call<GatewayRegistry>('/v1/registry', { method: 'GET' })

/** Ask the gateway to re-read the registry now instead of on its next refresh. */
export const reloadGateway = () => call<GatewayRegistry>('/v1/registry/reload', { method: 'POST', json: {} })

export async function testOnGateway(target: { slug: string } | { provider: GatewayDraft }): Promise<TestOutcome> {
  const r = await call<TestOutcome>('/v1/registry/test', { method: 'POST', json: target, timeoutMs: 60_000 })
  return r ?? { ok: false, message: 'The AI gateway did not answer.' }
}
