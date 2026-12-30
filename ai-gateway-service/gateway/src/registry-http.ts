// GET /v1/registry, POST /v1/registry/reload, POST /v1/registry/test. Reports env var NAMES only, never values.

import type { CustomProvider, RegistryProviderDef } from './providers/registry/types'
import { parseRegistryRow, type ProviderRegistry, type RawProviderRow } from './registry'

export interface CodedProvider {
  slug: string
  label: string
  capabilities: string[]
  /** Env vars that must all be set. */
  all?: string[]
  /** Env vars of which one must be set. */
  any?: string[]
}

export const CODED_PROVIDERS: CodedProvider[] = [
  { slug: 'anthropic', label: 'Anthropic', capabilities: ['text', 'vision'], any: ['ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_API_KEY'] },
  { slug: 'razer', label: 'Razer (Ollama)', capabilities: ['text', 'vision', 'image', 'embed'] },
  { slug: 'azure', label: 'Azure OpenAI', capabilities: ['text', 'vision', 'image', 'video', 'stt', 'tts', 'embed'], all: ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY'] },
  { slug: 'google', label: 'Google AI', capabilities: ['image', 'video'], all: ['GOOGLE_AI_API_KEY'] },
  { slug: 'replicate', label: 'Replicate', capabilities: ['image', 'video'], all: ['REPLICATE_API_TOKEN'] },
  { slug: 'sarvam', label: 'Sarvam', capabilities: ['stt', 'tts'], all: ['SARVAM_API_KEY'] },
  { slug: 'pexels', label: 'Pexels', capabilities: ['stock'], all: ['PEXELS_API_KEY'] },
  { slug: 'pixabay', label: 'Pixabay', capabilities: ['stock'], all: ['PIXABAY_API_KEY'] },
]

export interface RegistryHttpDeps {
  registry: ProviderRegistry
  /** The coded provider's own configured() state. */
  configured: Record<string, () => boolean>
  /** razer's breaker: false while its backends are known down. */
  razerHealthy?: () => boolean
  env?: NodeJS.ProcessEnv
}

export interface RegistryReport {
  loadedAt: string | null
  error?: string
  providers: Array<{
    slug: string; label: string; adapter: string; builtin: boolean; enabled: boolean; priority: number | null
    capabilities: string[]; configured: boolean; missing: string[]; invalid?: string
  }>
}

export interface RegistryTestResult { ok: boolean; message: string; latencyMs: number; models?: string[] }

export function missingEnv(p: CodedProvider, env: NodeJS.ProcessEnv): string[] {
  const unset = (n: string) => !env[n]
  return [...(p.all ?? []).filter(unset), ...(p.any?.length && p.any.every(unset) ? p.any : [])]
}

export function registryReport(deps: RegistryHttpDeps): RegistryReport {
  const env = deps.env ?? process.env
  const snap = deps.registry.snapshot()
  const rows = new Map(snap.rows.map(r => [r.slug, r]))
  const coded = CODED_PROVIDERS.map(p => {
    const row = rows.get(p.slug)
    return {
      slug: p.slug, label: row?.label && row.builtin ? row.label : p.label, adapter: 'builtin', builtin: true,
      enabled: row?.enabled ?? true, priority: row?.priority ?? null, capabilities: p.capabilities,
      configured: !!deps.configured[p.slug]?.(), missing: missingEnv(p, env),
    }
  })
  const custom = snap.rows.filter(r => !r.builtin)
  return { loadedAt: snap.loadedAt, ...(snap.error ? { error: snap.error } : {}), providers: [...coded, ...custom] }
}

export async function handleRegistryReload(deps: RegistryHttpDeps): Promise<RegistryReport> {
  await deps.registry.reload()
  return registryReport(deps)
}

/** A vendor's error text with the values of this provider's env vars taken out. */
export function scrub(message: string, def: RegistryProviderDef | undefined, env: NodeJS.ProcessEnv): string {
  let out = message
  for (const name of Object.values(def?.credentials ?? {})) {
    const v = name ? env[name] : undefined
    if (v && v.length >= 4) out = out.split(v).join('[redacted]')
  }
  return out.slice(0, 500)
}

export async function handleRegistryTest(body: unknown, deps: RegistryHttpDeps): Promise<RegistryTestResult> {
  const env = deps.env ?? process.env
  const t0 = Date.now()
  const result = (ok: boolean, message: string, extra: { models?: string[] } = {}): RegistryTestResult => ({ ok, message, latencyMs: Date.now() - t0, ...extra })
  let def: RegistryProviderDef | undefined
  try {
    const b = (body && typeof body === 'object' ? body : {}) as { slug?: unknown; provider?: unknown }
    let cp: CustomProvider
    if (b.provider && typeof b.provider === 'object') {
      // A draft is always a custom provider: whatever it says, it is validated like a loaded row.
      const e = parseRegistryRow({ ...(b.provider as RawProviderRow), builtin: false })
      if (e.invalid || !e.def) return result(false, e.invalid ?? 'invalid provider')
      def = e.def
      cp = deps.registry.build(def)
    } else if (typeof b.slug === 'string') {
      const coded = CODED_PROVIDERS.find(p => p.slug === b.slug)
      if (coded) {
        const missing = missingEnv(coded, env)
        if (deps.registry.isDisabled(coded.slug)) return result(false, 'switched off in the registry')
        if (!deps.configured[coded.slug]?.()) return result(false, missing.length ? `not configured: set ${missing.join(' or ')}` : 'not configured')
        if (coded.slug === 'razer' && deps.razerHealthy && !deps.razerHealthy()) return result(false, 'configured, but its backend is down')
        return result(true, 'configured')
      }
      const e = deps.registry.entry(b.slug)
      if (!e) return result(false, 'unknown provider')
      if (e.invalid || !e.def) return result(false, e.invalid ?? 'invalid provider')
      def = e.def
      cp = deps.registry.custom(e.slug) ?? deps.registry.build(def)
    } else {
      return result(false, 'send { slug } or { provider }')
    }
    const r = await cp.test()
    return result(r.ok, scrub(r.message, def, env), r.models ? { models: r.models.slice(0, 200) } : {})
  } catch (err) {
    return result(false, scrub(err instanceof Error ? err.message : 'the test failed', def, env))
  }
}
