import { describe, expect, it } from 'vitest'
import { activeProviders, pinned, resolvePin, type ChoiceDeps } from '../src/choice'
import { CodedHttpError } from '../src/errors'
import type { ModelList } from '../src/models'

const lists: Record<string, ModelList> = {
  anthropic: { models: [{ id: 'claude-haiku', label: 'Haiku', default: true }, { id: 'claude-sonnet', label: 'Sonnet' }] },
  azure: { models: [{ id: 'gpt-mini', label: 'GPT mini', default: true }] },
  razer: { models: [], open: true },
  google: { models: [{ id: 'gemini-live-1', label: 'Live 1', default: true }, { id: 'gemini-4-live', label: 'Live 4' }], aliases: { live: 'gemini-live-1' } },
}

function deps(over: Partial<ChoiceDeps> & { off?: string[]; down?: string[]; unpriced?: string[]; noPrices?: boolean } = {}): ChoiceDeps {
  return {
    order: cap => (cap === 'live' ? ['google'] : ['anthropic', 'azure', 'razer']),
    serves: (p, cap) => !(over.off ?? []).includes(p) && (cap === 'live' ? p === 'google' : p !== 'google'),
    ready: p => !(over.down ?? []).includes(p),
    models: p => lists[p] ?? null,
    priced: (_p, m) => (over.noPrices ? null : !(over.unpriced ?? []).includes(m)),
    label: p => p.toUpperCase(),
    ...over,
  }
}

function refusal(fn: () => unknown): { status: number; code?: string; message: string } {
  try { fn() } catch (err) {
    if (err instanceof CodedHttpError) return { status: err.status, code: err.code, message: err.message }
    throw err
  }
  throw new Error('expected a refusal')
}

describe('resolvePin', () => {
  it('is null without provider or model: behaviour stays as today', () => {
    expect(resolvePin('text', {}, deps())).toBeNull()
    expect(resolvePin('text', { provider: '', model: '' }, deps())).toBeNull()
  })

  it('pins an active provider and a listed model exactly', () => {
    expect(resolvePin('text', { provider: 'anthropic', model: 'claude-sonnet' }, deps())).toEqual({ provider: 'anthropic', model: 'claude-sonnet', exact: true })
    expect(resolvePin('text', { provider: 'azure' }, deps())).toEqual({ provider: 'azure', model: undefined, exact: true })
  })

  it('resolves model aliases', () => {
    expect(resolvePin('live', { provider: 'google', model: 'live' }, deps())?.model).toBe('gemini-live-1')
  })

  it('refuses malformed input with 400 bad_request', () => {
    expect(refusal(() => resolvePin('text', { provider: 'Not A Slug!' }, deps()))).toMatchObject({ status: 400, code: 'bad_request' })
    expect(refusal(() => resolvePin('text', { provider: 7 }, deps()))).toMatchObject({ status: 400, code: 'bad_request' })
    expect(refusal(() => resolvePin('text', { model: 'has spaces in it' }, deps()))).toMatchObject({ status: 400, code: 'bad_request' })
    expect(refusal(() => resolvePin('text', { provider: 'azure', providers: 5 }, deps()))).toMatchObject({ status: 400, code: 'bad_request' })
  })

  it('refuses a provider that is unknown, switched off, outside the order or down with 409 provider_inactive, naming it', () => {
    const unknown = refusal(() => resolvePin('text', { provider: 'mystery' }, deps({ serves: () => false })))
    expect(unknown).toMatchObject({ status: 409, code: 'provider_inactive' })
    expect(unknown.message).toContain('mystery')
    expect(refusal(() => resolvePin('text', { provider: 'azure' }, deps({ off: ['azure'] })))).toMatchObject({ status: 409, code: 'provider_inactive' })
    const outside = refusal(() => resolvePin('text', { provider: 'azure', providers: ['anthropic'] }, deps()))
    expect(outside).toMatchObject({ status: 409, code: 'provider_inactive' })
    expect(outside.message).toContain("store's provider order")
    expect(refusal(() => resolvePin('text', { provider: 'azure' }, deps({ down: ['azure'] })))).toMatchObject({ status: 409, code: 'provider_inactive' })
    expect(refusal(() => resolvePin('live', { provider: 'anthropic' }, deps()))).toMatchObject({ status: 409, code: 'provider_inactive' })
  })

  it('accepts the store order as a comma string', () => {
    expect(resolvePin('text', { provider: 'azure', providers: 'anthropic, azure' }, deps())?.provider).toBe('azure')
  })

  it('refuses a model the provider does not offer with 400 model_unknown, listing the allowed ids', () => {
    const r = refusal(() => resolvePin('text', { provider: 'anthropic', model: 'gpt-mini' }, deps()))
    expect(r).toMatchObject({ status: 400, code: 'model_unknown' })
    expect(r.message).toContain('claude-haiku')
  })

  it('takes any model on an open list (Ollama unreachable)', () => {
    expect(resolvePin('text', { provider: 'razer', model: 'qwen3:8b' }, deps())).toEqual({ provider: 'razer', model: 'qwen3:8b', exact: true })
  })

  it('places model alone on the first provider in the order listing it, keeping the order', () => {
    expect(resolvePin('text', { model: 'gpt-mini' }, deps())).toEqual({ provider: 'azure', model: 'gpt-mini', exact: false })
    // A listed id wins over an open list earlier in the order.
    expect(resolvePin('text', { model: 'gpt-mini', providers: ['razer', 'azure'] }, deps())).toMatchObject({ provider: 'azure' })
    // Only an open list offers it.
    expect(resolvePin('text', { model: 'qwen3:8b' }, deps())).toMatchObject({ provider: 'razer', exact: false })
    expect(refusal(() => resolvePin('text', { model: 'gpt-mini', providers: ['anthropic'] }, deps()))).toMatchObject({ status: 400, code: 'model_unknown' })
  })

  it('refuses an unpriced model on a metered call with 409 model_unpriced', () => {
    const d = deps({ unpriced: ['claude-sonnet', 'gpt-mini'] })
    expect(refusal(() => resolvePin('text', { provider: 'anthropic', model: 'claude-sonnet', metered: true }, d))).toMatchObject({ status: 409, code: 'model_unpriced' })
    // The provider's default model is checked when none is named.
    expect(refusal(() => resolvePin('text', { provider: 'azure', metered: '1' }, d))).toMatchObject({ status: 409, code: 'model_unpriced' })
    expect(resolvePin('text', { provider: 'anthropic', model: 'claude-sonnet' }, d)).toMatchObject({ provider: 'anthropic' })
    expect(resolvePin('text', { provider: 'anthropic', model: 'claude-haiku', metered: true }, d)).toMatchObject({ provider: 'anthropic' })
  })

  it('skips the price check when no price list is loaded, and for translation', () => {
    expect(resolvePin('text', { provider: 'anthropic', model: 'claude-sonnet', metered: true }, deps({ noPrices: true }))).toMatchObject({ provider: 'anthropic' })
    const translate = deps({ order: () => ['razer'], serves: p => p === 'razer', models: () => ({ models: [{ id: 'indictrans2', label: 'IndicTrans2', default: true }] }), priced: () => false })
    expect(resolvePin('translate', { provider: 'razer', metered: true }, translate)).toMatchObject({ provider: 'razer' })
  })
})

describe('pinned', () => {
  it('makes the order the one provider for an exact pin and drops forceProvider', () => {
    const body = { messages: [], forceProvider: 'openai', models: { razer: 'qwen3:8b' }, providers: ['razer', 'anthropic'] }
    expect(pinned(body, { provider: 'anthropic', model: 'claude-sonnet', exact: true })).toEqual({
      messages: [], models: { razer: 'qwen3:8b', anthropic: 'claude-sonnet' }, provider: 'anthropic', providers: ['anthropic'],
    })
  })

  it('only sets the model when the pin is not exact', () => {
    const body = { messages: [], providers: ['anthropic', 'azure'] }
    expect(pinned(body, { provider: 'azure', model: 'gpt-mini', exact: false })).toEqual({ messages: [], providers: ['anthropic', 'azure'], models: { azure: 'gpt-mini' } })
  })

  it('leaves models unset when nothing is chosen', () => {
    expect(pinned({ a: 1 }, { provider: 'azure', exact: true })).toEqual({ a: 1, models: undefined, provider: 'azure', providers: ['azure'] })
  })
})

describe('activeProviders', () => {
  it('lists every capability, only active providers, with prices marked', () => {
    const r = activeProviders(deps({ down: ['razer'], unpriced: ['claude-sonnet'] }))
    expect(Object.keys(r.capabilities)).toEqual(['text', 'vision', 'embed', 'image', 'video', 'stt', 'tts', 'translate', 'live'])
    expect(r.capabilities.text!.map(p => p.provider)).toEqual(['anthropic', 'azure'])
    expect(r.capabilities.text![0]).toMatchObject({ label: 'ANTHROPIC', models: [{ id: 'claude-haiku', priced: true }, { id: 'claude-sonnet', priced: false }] })
    expect(r.capabilities.live).toEqual([{ provider: 'google', label: 'GOOGLE', models: [{ id: 'gemini-live-1', label: 'Live 1', default: true, priced: true }, { id: 'gemini-4-live', label: 'Live 4', priced: true }] }])
  })

  it('filters to one capability and the store order', () => {
    const r = activeProviders(deps(), { capability: 'text', providers: 'azure,razer' })
    expect(Object.keys(r.capabilities)).toEqual(['text'])
    expect(r.capabilities.text!.map(p => p.provider)).toEqual(['azure', 'razer'])
  })

  it('drops unpriced models when metered, and a provider left with none', () => {
    const r = activeProviders(deps({ unpriced: ['gpt-mini', 'claude-sonnet'] }), { capability: 'text', metered: true })
    expect(r.capabilities.text!.map(p => p.provider)).toEqual(['anthropic', 'razer'])
    expect(r.capabilities.text![0].models.map(m => m.id)).toEqual(['claude-haiku'])
  })

  it('omits priced when no price list is loaded', () => {
    const r = activeProviders(deps({ noPrices: true }), { capability: 'text' })
    expect(r.capabilities.text![0].models[0]).not.toHaveProperty('priced')
  })

  it('refuses an unknown capability with 400', () => {
    expect(refusal(() => activeProviders(deps(), { capability: 'smell' }))).toMatchObject({ status: 400, code: 'bad_request' })
  })
})
