import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ENRICH_OFF, FLAGSHIP_TENANT, clearEnrichCache, enrichRoute, enrichTenant, enrichmentAllowed, handleEnrich, rejectEnrichment,
  type EnrichDeps, type EnrichPool,
} from '../src/enrich'
import { CodedHttpError } from '../src/errors'
import { ProviderRegistry, type RawProviderRow } from '../src/registry'
import { REGISTRY_CAPABILITIES, type CustomProvider, type RegistryProviderDef } from '../src/providers/registry/types'
import type { AiChatRequest, AiChatResponse } from '../../sdk/types'

const TENANT = '11111111-2222-3333-4444-555555555555'

const poolOf = (opts: { enabled?: boolean | null; fail?: boolean; price?: number | null } = {}) => {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (opts.fail) throw new Error('db down')
    if (sql.includes('tenant_ai_enrichment')) return { rows: opts.enabled == null ? [] : [{ enabled: opts.enabled }] }
    return { rows: opts.price == null ? [] : [{ cost_inr: opts.price }] }
  })
  return { pool: { query } as EnrichPool, query }
}

const answer = (o: Partial<AiChatResponse> = {}): AiChatResponse => ({
  content: 'ok', provider: 'anthropic', model: 'claude-haiku-5-5', latencyMs: 1, fallbackUsed: false, cache: null,
  usage: { promptTokens: 100, completionTokens: 50, costInr: 0.12 }, ...o,
})

const fake = (def: RegistryProviderDef): CustomProvider => ({
  slug: def.slug, def, configured: () => true, missing: () => [],
  chat: async (_r, model) => ({ content: 'hi', model, usage: { promptTokens: 1, completionTokens: 1, costInr: 0 } }),
} as unknown as CustomProvider)

const row = (slug: string, priority: number, models: RawProviderRow['models']): RawProviderRow => ({
  slug, label: slug, adapter: 'openai_compatible', base_url: 'https://example.com/v1', config: {}, credentials: {},
  enabled: true, priority, builtin: false, models,
})

function deps(o: { enabled?: boolean | null; fail?: boolean; price?: number | null; res?: AiChatResponse; reg?: ProviderRegistry } = {}) {
  const { pool, query } = poolOf(o)
  const chat = vi.fn(async (_req: AiChatRequest, _route?: string[]) => o.res ?? answer())
  const d: EnrichDeps = { pool, chat, registry: o.reg ?? new ProviderRegistry({ create: fake }) }
  return { d, chat, query }
}

beforeEach(() => { clearEnrichCache(); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

const refused = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, e => e)
  expect(err).toBeInstanceOf(CodedHttpError)
  expect(err).toMatchObject({ status: 403, message: ENRICH_OFF, code: 'enrichment_off' })
}

describe('the switch', () => {
  it('runs the chat pipeline with feature and hint forced when the store has it on', async () => {
    const { d, chat, query } = deps({ enabled: true })
    const r = await handleEnrich({ messages: [{ role: 'user', content: 'x' }], cacheNamespace: TENANT, modelHint: 'deep', feature: 'text' }, d)
    expect(r.capability).toBe('enrich')
    expect(r.content).toBe('ok')
    expect(query.mock.calls[0][1]).toEqual([TENANT])
    expect(chat.mock.calls[0][0]).toMatchObject({ feature: 'enrichment', modelHint: 'enrich', cacheNamespace: TENANT })
    expect(chat.mock.calls[0][1]).toBeUndefined()
  })

  it('refuses with 403 enrichment_off when off, when there is no row, on a database error and with no pool', async () => {
    for (const o of [{ enabled: false }, { enabled: null }, { fail: true }]) {
      clearEnrichCache()
      const { d, chat } = deps(o)
      await refused(handleEnrich({ messages: [], cacheNamespace: TENANT }, d))
      expect(chat).not.toHaveBeenCalled()
    }
    const { d } = deps({ enabled: true })
    await refused(handleEnrich({ messages: [] }, { ...d, pool: null }))
  })

  it('reads the flagship when cacheNamespace is platform, missing or not a UUID', async () => {
    expect(enrichTenant('platform')).toBe(FLAGSHIP_TENANT)
    expect(enrichTenant(undefined)).toBe(FLAGSHIP_TENANT)
    expect(enrichTenant('not-a-uuid')).toBe(FLAGSHIP_TENANT)
    expect(enrichTenant(TENANT.toUpperCase())).toBe(TENANT)
    const { d, query } = deps({ enabled: true })
    await handleEnrich({ messages: [], cacheNamespace: 'platform' }, d)
    clearEnrichCache()
    await handleEnrich({ messages: [] }, d)
    expect(query.mock.calls.filter(c => String(c[0]).includes('tenant_ai_enrichment')).map(c => c[1])).toEqual([[FLAGSHIP_TENANT], [FLAGSHIP_TENANT]])
  })

  it('keeps a successful read for 30 s and never keeps a failure', async () => {
    let t = 1_000
    const { pool, query } = poolOf({ enabled: true })
    const d = { pool, now: () => t }
    expect(await enrichmentAllowed(TENANT, d)).toBe(true)
    t += 29_000
    expect(await enrichmentAllowed(TENANT, d)).toBe(true)
    expect(query).toHaveBeenCalledTimes(1)
    t += 2_000
    await enrichmentAllowed(TENANT, d)
    expect(query).toHaveBeenCalledTimes(2)

    clearEnrichCache()
    const bad = poolOf({ fail: true })
    expect(await enrichmentAllowed(TENANT, { pool: bad.pool })).toBe(false)
    expect(await enrichmentAllowed(TENANT, { pool: bad.pool })).toBe(false)
    expect(bad.query).toHaveBeenCalledTimes(2)
  })
})

describe('/v1/chat guard', () => {
  it('refuses enrichment by feature or hint with 400 use_enrich_endpoint, and lets other bodies through', () => {
    for (const b of [{ feature: 'enrichment' }, { modelHint: 'enrich' }]) {
      let err: unknown
      try { rejectEnrichment(b) } catch (e) { err = e }
      expect(err).toBeInstanceOf(CodedHttpError)
      expect(err).toMatchObject({ status: 400, message: 'Enrichment goes through /v1/enrich.', code: 'use_enrich_endpoint' })
    }
    expect(() => rejectEnrichment({ feature: 'text', modelHint: 'copy' })).not.toThrow()
    expect(() => rejectEnrichment(null)).not.toThrow()
    expect(() => rejectEnrichment('x')).not.toThrow()
  })
})

describe('registry routing', () => {
  const reg = () => {
    const r = new ProviderRegistry({ create: fake })
    r.apply([
      row('slow', 60, [{ model_id: 's-1', capabilities: ['enrich'] }]),
      row('quick', 20, [
        { model_id: 'q-a', capabilities: ['enrich'] },
        { model_id: 'q-b', capabilities: ['enrich', 'text'], default_for: ['enrich'] },
      ]),
      row('chatty', 5, [{ model_id: 'c-1', capabilities: ['text'], default_for: ['text'] }]),
      { ...row('off', 1, [{ model_id: 'o-1', capabilities: ['enrich'] }]), enabled: false },
    ])
    return r
  }

  it('accepts enrich as a registry capability', () => {
    expect(REGISTRY_CAPABILITIES).toContain('enrich')
  })

  it('orders enrich providers by priority, each with its enrich model (default_for first, else the first)', () => {
    expect(enrichRoute(reg())).toEqual({ route: ['quick', 'slow'], models: { quick: 'q-b', slow: 's-1' } })
  })

  it('hands the route to the pipeline and leaves the text order alone when no provider serves enrich', async () => {
    const withRoute = deps({ enabled: true, reg: reg() })
    await handleEnrich({ messages: [], providers: ['razer'] }, withRoute.d)
    expect(withRoute.chat.mock.calls[0][1]).toEqual(['quick', 'slow'])
    expect(withRoute.chat.mock.calls[0][0].models).toEqual({ quick: 'q-b', slow: 's-1' })

    const bare = deps({ enabled: true })
    await handleEnrich({ messages: [], providers: ['razer'] }, bare.d)
    expect(bare.chat.mock.calls[0][1]).toBeUndefined()
    expect(bare.chat.mock.calls[0][0]).toMatchObject({ providers: ['razer'], modelHint: 'enrich' })
  })
})

describe('pricing', () => {
  it('reports the call price and one call unit when the price list has a text/call row', async () => {
    const { d, query } = deps({ enabled: true, price: 0.5 })
    const r = await handleEnrich({ messages: [], cacheNamespace: TENANT }, d)
    expect(r.usage).toMatchObject({ promptTokens: 100, completionTokens: 50, costInr: 0.5, units: [{ type: 'call', qty: 1 }] })
    expect(query.mock.calls.at(-1)?.[1]).toEqual([['anthropic'], 'claude-haiku-5-5'])
  })

  it('prices by tokens as chat does without a row, on a lookup error, and on a cache hit', async () => {
    const none = deps({ enabled: true, price: null })
    expect((await handleEnrich({ messages: [], cacheNamespace: TENANT }, none.d)).usage).toEqual({ promptTokens: 100, completionTokens: 50, costInr: 0.12 })

    clearEnrichCache()
    const hit = deps({ enabled: true, price: 0.5, res: answer({ cache: 'kv', usage: { promptTokens: 0, completionTokens: 0, costInr: 0 } }) })
    expect((await handleEnrich({ messages: [], cacheNamespace: TENANT }, hit.d)).usage?.costInr).toBe(0)

    clearEnrichCache()
    const { pool } = poolOf({ enabled: true })
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('tenant_ai_enrichment')) return { rows: [{ enabled: true }] }
      throw new Error('boom')
    })
    const r = await handleEnrich({ messages: [], cacheNamespace: TENANT }, { ...none.d, pool: { query } })
    expect(pool).toBeTruthy()
    expect(r.usage?.costInr).toBe(0.12)
  })

  it('looks an ollama answer up under razer too, and keeps a price for 30 s', async () => {
    const { d, query } = deps({ enabled: true, price: 0.2, res: answer({ provider: 'ollama', model: 'gemma3:4b' }) })
    await handleEnrich({ messages: [], cacheNamespace: TENANT }, d)
    await handleEnrich({ messages: [], cacheNamespace: TENANT }, d)
    const prices = query.mock.calls.filter(c => String(c[0]).includes('ai_price_list'))
    expect(prices).toHaveLength(1)
    expect(prices[0][1]).toEqual([['ollama', 'razer'], 'gemma3:4b'])
  })
})
