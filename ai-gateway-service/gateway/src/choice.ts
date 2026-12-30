// A request's chosen `provider` and `model`: checked before any provider is called, then the request runs on exactly
// that provider (no fallthrough). Also the active-providers list (GET /v1/providers/active). See
// infra/docs/plans/AI_GATEWAY_REALTIME.md, section 1.

import type { ActiveCapability, ActiveProvider, ActiveProvidersResponse, ModelChoice } from '../../sdk/types'
import { CodedHttpError } from './errors'
import type { ModelList } from './models'
import { SLUG_RE } from './providers/registry/types'

export const ACTIVE_CAPABILITIES: ActiveCapability[] = ['text', 'vision', 'embed', 'image', 'video', 'stt', 'tts', 'translate', 'live']
/** What a request can be pinned for: the active capabilities plus enrichment (text models). */
export type PinCap = ActiveCapability | 'enrich'

const MODEL_ID = /^[A-Za-z0-9._:/@-]{1,128}$/

export interface ChoiceDeps {
  /** The gateway's own order for the capability, custom providers serving it included. */
  order(cap: PinCap): string[]
  /** The gateway serves this provider for the capability at all (coded or registry), and it is not switched off. */
  serves(provider: string, cap: PinCap): boolean
  /** Has its key or deployment and, for razer, its backend is up. */
  ready(provider: string, cap: PinCap): boolean
  models(provider: string, cap: PinCap): ModelList | null
  /** From the loaded ai_price_list: null when no price list is loaded (no database). */
  priced(provider: string, model: string): boolean | null
  label(provider: string): string
}

export interface PinInput { provider?: unknown; model?: unknown; providers?: unknown; metered?: unknown }
export interface Pin {
  provider: string
  model?: string
  /** False for `model` alone: the model goes on `provider` (the first in the order offering it), the order stays. */
  exact: boolean
}

const inactive = (provider: string, why: string) => new CodedHttpError(409, `provider ${provider} is not active: ${why}`, 'provider_inactive')
const bad = (msg: string) => new CodedHttpError(400, msg, 'bad_request')

function storeOrder(raw: unknown): string[] | undefined {
  if (raw == null) return undefined
  const list = typeof raw === 'string' ? raw.split(',') : Array.isArray(raw) ? raw : null
  if (!list) throw bad('providers must be an array of provider slugs')
  const out = list.map(p => (typeof p === 'string' ? p.trim() : '')).filter(Boolean)
  return out.length ? out : undefined
}

function listed(list: ModelList | null, id: string, strict = false): string | null {
  if (!list) return null
  const resolved = list.aliases?.[id] ?? id
  if (list.models.some(m => m.id === resolved)) return resolved
  return !strict && (list.open || !list.models.length) ? resolved : null
}

const defaultOf = (list: ModelList | null) => list?.models.find(m => m.default)?.id ?? list?.models[0]?.id

/**
 * Null when the request names neither. Throws the coded refusals, in this order: 400 bad_request (malformed),
 * 409 provider_inactive, 400 model_unknown, 409 model_unpriced (only with `metered: true`).
 */
export function resolvePin(cap: PinCap, raw: PinInput, deps: ChoiceDeps): Pin | null {
  const { provider, model } = raw
  if ((provider == null || provider === '') && (model == null || model === '')) return null
  if (provider != null && provider !== '' && (typeof provider !== 'string' || !SLUG_RE.test(provider))) throw bad(`provider must be a provider slug, got ${JSON.stringify(provider).slice(0, 80)}`)
  if (model != null && model !== '' && (typeof model !== 'string' || !MODEL_ID.test(model))) throw bad('model is not a model id')
  const order = storeOrder(raw.providers)
  const metered = raw.metered === true || raw.metered === '1' || raw.metered === 'true'
  const m = typeof model === 'string' && model ? model : undefined

  if (typeof provider !== 'string' || !provider) {
    // `model` alone: the first provider in the order that offers it.
    // A listed id wins over an open list (Ollama unreachable), which accepts anything.
    const candidates = (order ?? deps.order(cap)).filter(p => deps.serves(p, cap))
    for (const strict of [true, false]) {
      for (const p of candidates) {
        const id = listed(deps.models(p, cap), m!, strict)
        if (id) return checkPriced(cap, { provider: p, model: id, exact: false }, metered, deps)
      }
    }
    throw new CodedHttpError(400, `no ${cap} provider in the order offers model "${m}"`, 'model_unknown')
  }

  if (!deps.serves(provider, cap)) throw inactive(provider, `unknown, switched off, or does not serve ${cap}`)
  if (order && !order.includes(provider)) throw inactive(provider, "not in the store's provider order")
  if (!deps.ready(provider, cap)) throw inactive(provider, 'not configured or its backend is down')
  const list = deps.models(provider, cap)
  let id = m
  if (m) {
    const ok = listed(list, m)
    if (!ok) throw new CodedHttpError(400, `${provider} has no ${cap} model "${m}"; allowed: ${(list?.models ?? []).map(x => x.id).join(', ') || 'none'}`, 'model_unknown')
    id = ok
  }
  return checkPriced(cap, { provider, model: id, exact: true }, metered, deps)
}

function checkPriced(cap: PinCap, pin: Pin, metered: boolean, deps: ChoiceDeps): Pin {
  const model = pin.model ?? defaultOf(deps.models(pin.provider, cap))
  if (metered && model && cap !== 'translate' && deps.priced(pin.provider, model) === false) {
    throw new CodedHttpError(409, `${pin.provider} model ${model} has no price in the AI price list; a store call cannot be billed`, 'model_unpriced')
  }
  return pin
}

/** The body rewritten for the pin: its model goes in `models`; an exact pin makes the order that one provider. */
export function pinned<T extends object>(body: T, pin: Pin): T {
  const b = body as T & { models?: unknown; forceProvider?: unknown }
  const models = { ...((b.models && typeof b.models === 'object' ? b.models : {}) as ModelChoice), ...(pin.model ? { [pin.provider]: pin.model } : {}) }
  const out = { ...b, models: Object.keys(models).length ? models : undefined } as T & { forceProvider?: unknown }
  if (!pin.exact) return out
  delete out.forceProvider
  return { ...out, provider: pin.provider, providers: [pin.provider] }
}

/** Which providers a UI or a workflow can offer per capability: switched on, configured, healthy, in the store's order. */
export function activeProviders(deps: ChoiceDeps, opts: { capability?: string | null; providers?: unknown; metered?: boolean } = {}): ActiveProvidersResponse {
  const caps = opts.capability ? ACTIVE_CAPABILITIES.filter(c => c === opts.capability) : ACTIVE_CAPABILITIES
  if (opts.capability && !caps.length) throw bad(`unknown capability ${opts.capability}; one of ${ACTIVE_CAPABILITIES.join(', ')}`)
  const order = storeOrder(opts.providers)
  const capabilities: ActiveProvidersResponse['capabilities'] = {}
  for (const cap of caps) {
    const out: ActiveProvider[] = []
    for (const provider of deps.order(cap)) {
      if (order && !order.includes(provider)) continue
      if (!deps.serves(provider, cap) || !deps.ready(provider, cap)) continue
      const list = deps.models(provider, cap)
      const models = (list?.models ?? []).map(mo => {
        const priced = cap === 'translate' ? true : deps.priced(provider, mo.id)
        return { ...mo, ...(priced == null ? {} : { priced }) }
      }).filter(mo => !opts.metered || mo.priced !== false)
      if (opts.metered && list?.models.length && !models.length) continue
      out.push({ provider, label: deps.label(provider), models })
    }
    capabilities[cap] = out
  }
  return { capabilities }
}
