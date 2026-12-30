// /v1/embed: one selected provider, never an order. Vectors from two models live in different spaces, so a
// failure is reported (503/502) instead of falling through to the other provider. `model` picks the provider's model.

import type { EmbedProviderName, EmbedRequest, EmbedResponse, TokenUsage } from '../../sdk/types'
import { NotConfiguredError, UpstreamError, ValidationError } from './errors'
import { checkModel, type ModelSource } from './models'
import { AZURE_EMBED_DIMENSIONS, AZURE_EMBED_MODEL_ID } from './providers/azure'
import { registry, type OrderSource } from './registry'

export const EMBED_PROVIDERS: EmbedProviderName[] = ['razer', 'azure']
const NO_FALLBACK = 'embeddings never fall back to another model'

const embedServes = (name: string) => EMBED_PROVIDERS.includes(name) || registry.customServes(name, 'embed')

/** AI_EMBED_PROVIDER when it names a provider; else the registry's first by priority; else today's razer. */
export function embedDefault(raw: string | undefined): { provider: EmbedProviderName; source: OrderSource } {
  const v = (raw || '').trim()
  if (v && embedServes(v)) return { provider: v, source: 'env' }
  // eslint-disable-next-line no-console
  if (v) console.warn(`[ai-gateway] AI_EMBED_PROVIDER=${v} is not an embeddings provider; using the default`)
  if (!registry.hasRows()) return { provider: 'razer', source: 'default' }
  const names = [...EMBED_PROVIDERS, ...registry.customFor('embed').map(c => c.slug)].filter(n => !registry.isDisabled(n))
  const rank = (n: string) => registry.priorityOf(n) ?? Infinity
  const first = names.map((n, i) => ({ n, i })).sort((a, b) => (rank(a.n) === rank(b.n) ? a.i - b.i : rank(a.n) < rank(b.n) ? -1 : 1))[0]
  return { provider: first?.n ?? 'razer', source: 'registry' }
}
export const defaultEmbedProvider = (raw: string | undefined): EmbedProviderName => embedDefault(raw).provider

export interface EmbedDeps {
  /** A getter when the default follows the registry. */
  defaultProvider: EmbedProviderName
  razer: {
    /** False while Ollama is known down. */
    available(): boolean
    reason(): string
    embed(input: string[], model?: string): Promise<Omit<EmbedResponse, 'provider' | 'dimensions'> & Partial<EmbedResponse>>
  }
  azure: {
    embedConfigured(): boolean
    /** `model`: the vector-space id of the deployment used. */
    embed(input: string[], deployment?: string): Promise<{ embeddings: number[][]; usage: TokenUsage; model?: string }>
  }
  /** Model lists that `model` is checked against. */
  models?: ModelSource
}

export function parseEmbedRequest(raw: unknown, def: EmbedProviderName, source?: ModelSource): { input: string[]; model?: string; provider: EmbedProviderName } {
  const r = (raw ?? {}) as Partial<EmbedRequest>
  const input = typeof r.input === 'string' ? [r.input] : r.input
  if (!Array.isArray(input) || input.some(x => typeof x !== 'string')) throw new ValidationError('input must be a string or an array of strings')
  if (r.provider != null && !(typeof r.provider === 'string' && embedServes(r.provider))) throw new ValidationError(`unknown embed provider: ${String(r.provider)}`)
  const provider = r.provider ?? def
  const model = r.model == null || r.model === '' ? undefined : checkModel(provider, r.model, 'embed', source)
  return { input, model, provider }
}

export async function handleEmbed(raw: unknown, deps: EmbedDeps): Promise<EmbedResponse> {
  const p = parseEmbedRequest(raw, deps.defaultProvider, deps.models)
  if (p.provider !== 'razer' && p.provider !== 'azure') return embedCustom(p)
  if (p.provider === 'azure') {
    if (!deps.azure.embedConfigured() || registry.isDisabled('azure')) {
      throw new NotConfiguredError(`embedding provider azure is not configured (AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_OPENAI_EMBED_DEPLOYMENT); ${NO_FALLBACK}`)
    }
    try {
      const r = await deps.azure.embed(p.input, p.model)
      return { embeddings: r.embeddings, model: r.model ?? AZURE_EMBED_MODEL_ID, provider: 'azure', dimensions: AZURE_EMBED_DIMENSIONS, usage: r.usage }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new UpstreamError(`embedding provider azure failed; ${NO_FALLBACK}`, [{ provider: 'azure', error: msg }])
    }
  }
  if (registry.isDisabled('razer')) throw new NotConfiguredError(`embedding provider razer is switched off in the registry; ${NO_FALLBACK}`)
  if (!deps.razer.available()) throw new NotConfiguredError(`embedding provider razer is unavailable (${deps.razer.reason()}); ${NO_FALLBACK}`)
  const r = await deps.razer.embed(p.input, p.model)
  return { ...r, provider: 'razer', dimensions: r.dimensions ?? r.embeddings[0]?.length ?? 768 }
}

async function embedCustom(p: { input: string[]; model?: string; provider: string }): Promise<EmbedResponse> {
  const cp = registry.custom(p.provider)
  const model = registry.pickModel(p.provider, 'embed', p.model)
  if (!cp?.embed || !cp.configured() || !model) throw new NotConfiguredError(`embedding provider ${p.provider} is not configured; ${NO_FALLBACK}`)
  try {
    const r = await cp.embed(p.input, model)
    return { embeddings: r.embeddings, model: r.model, provider: p.provider, dimensions: r.embeddings[0]?.length ?? 0, usage: r.usage }
  } catch (err) {
    throw new UpstreamError(`embedding provider ${p.provider} failed; ${NO_FALLBACK}`, [{ provider: p.provider, error: err instanceof Error ? err.message : String(err) }])
  }
}
