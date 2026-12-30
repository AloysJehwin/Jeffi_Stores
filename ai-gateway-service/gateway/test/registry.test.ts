import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { chatRoute, defaultTextOrder, parseImageOrder, parseTextOrder, parseVideoOrder, textRoute, visionRoute, ValidationError } from '../src/media'
import { parseSttOrder } from '../src/audio'
import { embedDefault, handleEmbed, parseEmbedRequest } from '../src/embed'
import { loadPrices, setRegistryPrices, setUsdInr, unitPrice } from '../src/pricing'
import { ProviderRegistry, parseRegistryRow, parseRegistryRows, registry, resolveOrder, type RawProviderRow } from '../src/registry'
import { handleRegistryReload, handleRegistryTest, registryReport, type RegistryHttpDeps } from '../src/registry-http'
import { customImageProviders } from '../src/registry-wrap'
import { modelSource, options, withRegistry } from '../src/models'
import type { CustomProvider, RegistryProviderDef } from '../src/providers/registry/types'

const KEY = 'PROVIDER_OPENROUTER_KEY'
let savedKey: string | undefined
beforeAll(() => { savedKey = process.env[KEY] })

const fake = (def: RegistryProviderDef, env: NodeJS.ProcessEnv = process.env): CustomProvider => {
  const names = Object.values(def.credentials).filter((n): n is string => !!n)
  const cp: CustomProvider = {
    slug: def.slug, def,
    configured: () => names.every(n => !!env[n]),
    missing: () => names.filter(n => !env[n]),
    chat: async (_r, model) => ({ content: 'hi', model, usage: { promptTokens: 1, completionTokens: 1, costInr: 0 } }),
    vision: async (_r, model) => ({ text: 'seen', model }),
    embed: async (input, model) => ({ embeddings: input.map(() => [1, 2, 3]), model, usage: { promptTokens: 1, completionTokens: 0, costInr: 0 } }),
    generateImage: async req => ({ model: req.model, images: [] }),
    transcribe: async req => ({ text: 'x', model: req.model }),
    speak: async req => ({ audio: Buffer.alloc(1), mimeType: 'audio/mpeg', model: req.model }),
    test: async () => ({ ok: true, message: `listed with ${env[names[0]] ?? ''}`, models: ['gpt-x'] }),
  }
  return cp
}

const row = (o: Partial<RawProviderRow> = {}): RawProviderRow => ({
  slug: 'openrouter', label: 'OpenRouter', adapter: 'openai_compatible', base_url: 'https://openrouter.ai/api/v1', config: {},
  credentials: { api_key: KEY }, enabled: true, priority: 50, builtin: false,
  models: [{ model_id: 'gpt-x', label: 'GPT X', capabilities: ['text', 'vision'], default_for: ['text'], config: {} }],
  ...o,
})
const coded = (slug: string, o: Partial<RawProviderRow> = {}): RawProviderRow =>
  ({ slug, label: slug, adapter: 'builtin', base_url: null, config: {}, credentials: {}, enabled: true, priority: 10, builtin: true, models: [], ...o })

beforeEach(() => { process.env[KEY] = 'sk-secret-value'; loadPrices('') })
afterEach(() => {
  registry.clear()
  if (savedKey === undefined) delete process.env[KEY]; else process.env[KEY] = savedKey
})

describe('row validation', () => {
  it('rejects a bad slug, a coded name and an unknown adapter, and says why', () => {
    expect(parseRegistryRow(row({ slug: 'Bad Slug' })).invalid).toMatch(/slug/)
    expect(parseRegistryRow(row({ slug: 'azure' })).invalid).toMatch(/coded provider/)
    expect(parseRegistryRow(row({ slug: 'ollama' })).invalid).toMatch(/coded provider/)
    expect(parseRegistryRow(row({ adapter: 'soap' })).invalid).toMatch(/adapter/)
    expect(parseRegistryRow(coded('mystery')).invalid).toMatch(/not a coded provider/)
    expect(parseRegistryRow(row()).invalid).toBeUndefined()
  })

  it('drops credentials that are not PROVIDER_ env names, keeps the rest', () => {
    const e = parseRegistryRow(row({ credentials: { api_key: 'AI_GATEWAY_TOKEN' } }))
    expect(e.invalid).toBeUndefined()
    expect(e.credentials).toEqual({})
    expect(e.def?.credentials).toEqual({})
    expect(parseRegistryRow(row()).def?.credentials).toEqual({ api_key: KEY })
  })

  it('rejects metadata, link-local and non-http base URLs', () => {
    for (const base_url of ['http://169.254.169.254/latest', 'http://metadata.google.internal/', 'http://metadata/x', 'ftp://example.com', 'nope', '']) {
      expect(parseRegistryRow(row({ base_url })).invalid, base_url).toBeTruthy()
    }
    expect(parseRegistryRow(row({ base_url: 'http://10.0.0.5:8000/v1/' })).def?.baseUrl).toBe('http://10.0.0.5:8000/v1')
  })

  it('never serves video from a custom provider, but a coded one may add video models', () => {
    const models = [
      { model_id: 'a', capabilities: ['text', 'video', 'bogus'], default_for: ['video', 'text'] },
      { model_id: 'v', capabilities: ['video'] },
    ]
    const custom = parseRegistryRow(row({ models }))
    expect(custom.models.map(m => [m.id, m.capabilities, m.defaultFor])).toEqual([['a', ['text'], ['text']]])
    expect(parseRegistryRow(coded('google', { models })).models.map(m => m.id)).toEqual(['a', 'v'])
  })

  it('keeps the first of a duplicate slug', () => {
    const [a, b] = parseRegistryRows([row(), row()])
    expect(a.invalid).toBeUndefined()
    expect(b.invalid).toBe('duplicate slug')
  })
})

describe('accessors', () => {
  const reg = () => {
    const r = new ProviderRegistry({ create: fake, now: () => 1_700_000_000_000 })
    r.apply([
      coded('azure', { priority: 5, models: [{ model_id: 'my-dep', label: 'My', capabilities: ['text'], default_for: ['text'] }] }),
      coded('razer', { enabled: false, priority: 1 }),
      row(),
      row({ slug: 'off', enabled: false, models: [{ model_id: 'm', capabilities: ['text'] }] }),
      row({ slug: 'embedder', priority: 70, models: [{ model_id: 'e', capabilities: ['embed'], default_for: ['embed'] }] }),
      row({ slug: 'bad slug' }),
    ])
    return r
  }

  it('answers what the rows say', () => {
    const r = reg()
    expect(r.isDisabled('razer')).toBe(true)
    expect(r.isDisabled('azure')).toBe(false)
    expect(r.isDisabled('google')).toBe(false)
    expect(r.priorityOf('azure')).toBe(5)
    expect(r.priorityOf('google')).toBeUndefined()
    expect(r.custom('openrouter')?.slug).toBe('openrouter')
    expect(r.custom('off')).toBeUndefined()
    expect(r.known('openrouter')).toBe(true)
    expect(r.known('off')).toBe(false)
    expect(r.known('razer')).toBe(false)
    expect(r.known('azure')).toBe(true)
    expect(r.loadedAt).toBe(1_700_000_000_000)
  })

  it('lists custom providers by capability; vision follows models that list it', () => {
    const r = reg()
    expect(r.customFor('text').map(c => c.slug)).toEqual(['openrouter'])
    expect(r.customFor('vision').map(c => c.slug)).toEqual(['openrouter'])
    expect(r.customFor('embed').map(c => c.slug)).toEqual(['embedder'])
    expect(r.customFor('image')).toEqual([])
    expect(r.customFor('video')).toEqual([])
    delete process.env[KEY]
    expect(r.customFor('text')).toEqual([])
    expect(r.customListFor('text').map(c => c.slug)).toEqual(['openrouter'])
  })

  it('gives models: extra ones for a coded provider, all of a custom one, with the default flagged', () => {
    const r = reg()
    expect(r.extraModels('azure', 'text')).toEqual([{ id: 'my-dep', label: 'My', default: true }])
    expect(r.extraModels('azure', 'image')).toEqual([])
    expect(r.extraModels('openrouter', 'text')).toEqual([])
    expect(r.customModels('openrouter', 'text')).toEqual([{ id: 'gpt-x', label: 'GPT X', default: true }])
    expect(r.customModels('openrouter', 'vision')).toEqual([{ id: 'gpt-x', label: 'GPT X' }])
    expect(r.customModels('off', 'text')).toEqual([])
    expect(r.defaultModel('openrouter', 'vision')).toBe('gpt-x')
    expect(r.pickModel('openrouter', 'text', 'nope')).toBe('gpt-x')
  })

  it('merges registry models into the model source', () => {
    const r = reg()
    const src = withRegistry(modelSource({ azure: cap => (cap === 'text' ? { models: options(['gpt-5'], 'gpt-5') } : null) }), r)
    expect(src('azure', 'text')?.models.map(m => m.id)).toEqual(['gpt-5', 'my-dep'])
    expect(src('openrouter', 'text')?.models.map(m => m.id)).toEqual(['gpt-x'])
    expect(src('openrouter', 'image')).toBeNull()
    expect(src('off', 'text')).toMatchObject({ open: true })
    expect(src('nobody', 'text')).toBeNull()
  })

  it('snapshots every row, invalid ones too, with env var names and never values', () => {
    const r = reg()
    delete process.env[KEY]
    const snap = r.snapshot()
    expect(snap.loadedAt).toBe(new Date(1_700_000_000_000).toISOString())
    const by = Object.fromEntries(snap.rows.map(x => [x.slug, x]))
    expect(by.openrouter).toMatchObject({ builtin: false, enabled: true, configured: false, missing: [KEY], capabilities: ['text', 'vision'] })
    expect(by.off).toMatchObject({ enabled: false, configured: false })
    expect(by['bad slug'].invalid).toBeTruthy()
    expect(JSON.stringify(snap)).not.toContain('sk-secret-value')
  })
})

describe('default order', () => {
  const rows = [coded('razer', { priority: 30 }), coded('azure', { priority: 20 }), coded('anthropic', { priority: 10 }), row({ priority: 25 })]

  it('is today\'s order with an empty registry', () => {
    const r = new ProviderRegistry({ create: fake })
    expect(resolveOrder('text', undefined, ['razer', 'azure'], r)).toEqual({ order: ['razer', 'azure'], source: 'default' })
  })

  it('follows the registry priorities, customs among them, switched-off ones dropped', () => {
    const r = new ProviderRegistry({ create: fake })
    r.apply(rows)
    expect(resolveOrder('text', undefined, ['anthropic', 'razer', 'azure'], r)).toEqual({ order: ['anthropic', 'azure', 'openrouter', 'razer'], source: 'registry' })
    r.apply([...rows.slice(0, 2), coded('anthropic', { enabled: false }), row({ priority: 25 })])
    expect(resolveOrder('text', undefined, ['anthropic', 'razer', 'azure'], r).order).toEqual(['azure', 'openrouter', 'razer'])
  })

  it('keeps today\'s position on equal priority and puts customs after the coded ones', () => {
    const r = new ProviderRegistry({ create: fake })
    r.apply([coded('razer', { priority: 10 }), coded('azure', { priority: 10 }), row({ priority: 10 })])
    expect(resolveOrder('text', undefined, ['razer', 'azure'], r).order).toEqual(['razer', 'azure', 'openrouter'])
  })

  it('lets the env var win, and still drops what is switched off', () => {
    const r = new ProviderRegistry({ create: fake })
    r.apply(rows)
    expect(resolveOrder('text', 'azure, openrouter,nope', ['anthropic', 'razer', 'azure'], r)).toEqual({ order: ['azure', 'openrouter'], source: 'env' })
    r.apply([coded('azure', { enabled: false })])
    expect(resolveOrder('text', 'azure,razer', ['razer', 'azure'], r).order).toEqual(['razer'])
    // An env var naming nothing known is not a pin.
    expect(resolveOrder('text', 'bogus', ['razer', 'azure'], r).source).toBe('registry')
  })

  it('embed: env, then registry priority, then razer', () => {
    expect(embedDefault(undefined)).toEqual({ provider: 'razer', source: 'default' })
    registry.setFactory(fake)
    registry.apply([coded('razer', { priority: 90 }), coded('azure', { priority: 20 }), row({ slug: 'embedder', priority: 5, models: [{ model_id: 'e', capabilities: ['embed'] }] })])
    expect(embedDefault(undefined)).toEqual({ provider: 'embedder', source: 'registry' })
    expect(embedDefault('azure')).toEqual({ provider: 'azure', source: 'env' })
  })
})

describe('requested order and routes with the registry', () => {
  beforeEach(() => {
    registry.setFactory(fake)
    registry.apply([coded('razer', { priority: 30 }), coded('azure', { enabled: false, priority: 20 }), row()])
  })

  it('keeps a custom provider, drops unknown or switched-off names, 400s malformed ones', () => {
    expect(parseTextOrder(['openrouter', 'nope', 'razer', 'azure'])).toEqual(['openrouter', 'razer'])
    expect(parseTextOrder(['nope', 'azure'])).toBeUndefined()
    expect(() => parseTextOrder(['Not A Slug'])).toThrow(ValidationError)
    expect(() => parseTextOrder([5])).toThrow(ValidationError)
    expect(() => parseTextOrder('razer')).toThrow(ValidationError)
    // Not an image provider: dropped, not served.
    expect(parseImageOrder(['openrouter'])).toBeUndefined()
    expect(parseVideoOrder(['openrouter'])).toBeUndefined()
    expect(parseSttOrder(['openrouter'])).toBeUndefined()
  })

  it('the default text order follows the registry; a forced order uses the request', () => {
    expect(defaultTextOrder(undefined, false)).toEqual(['razer', 'openrouter'])
    expect(textRoute({ providers: ['openrouter', 'razer'] })).toEqual(['openrouter', 'razer'])
    expect(textRoute({ providers: ['nope'] })).toContain('openrouter')
  })

  it('a switched-off coded provider is skipped by chat and vision routes', () => {
    expect(chatRoute(['azure', 'razer'], () => true, true)).toEqual(['razer'])
    expect(chatRoute(['azure'], () => true, true)).toEqual([])
    expect(visionRoute(['azure', 'openrouter', 'razer'], p => p === 'openrouter', true)).toEqual(['openrouter', 'razer'])
    registry.apply([coded('razer', { enabled: false })])
    expect(visionRoute(['razer'], () => true, true)).toEqual([])
  })

  it('embeds: a custom provider is a valid single provider; unknown ones are still a 400', async () => {
    registry.apply([row({ slug: 'embedder', models: [{ model_id: 'e', capabilities: ['embed'], default_for: ['embed'] }] })])
    expect(parseEmbedRequest({ input: 'x', provider: 'embedder' }, 'razer').provider).toBe('embedder')
    expect(() => parseEmbedRequest({ input: 'x', provider: 'nope' }, 'razer')).toThrow(ValidationError)
    const r = await handleEmbed({ input: ['a', 'b'], provider: 'embedder' }, { defaultProvider: 'razer' } as never)
    expect(r).toMatchObject({ provider: 'embedder', model: 'e', dimensions: 3 })
    expect(r.embeddings).toHaveLength(2)
  })

  it('wraps custom image providers with the picked model', async () => {
    registry.apply([row({ slug: 'painter', models: [{ model_id: 'img-1', capabilities: ['image'], default_for: ['image'] }] })])
    const p = customImageProviders().painter
    expect(p.configured()).toBe(true)
    const out = await p.generateImage!({ prompt: 'x', width: 64, height: 64, n: 1, quality: 'standard' })
    expect(out.model).toBe('img-1')
  })
})

describe('price overlay', () => {
  const rows = [
    { provider: 'openrouter', model: 'gpt-x', unit_type: 'token_1k_in', cost_inr: 0.5 },
    { provider: 'openrouter', model: 'gpt-x', unit_type: 'token_1k_out', cost_inr: 1.5 },
    { provider: 'openrouter', model: 'gpt-x', unit_type: 'call', cost_inr: 9 },
    { provider: 'azure', model: 'my-dep', unit_type: 'token_1k_in', cost_inr: 0.7 },
    { provider: 'azure', model: 'gpt-5', unit_type: 'token_1k_in', cost_inr: 999 },
    { provider: 'azure', model: 'unlisted', unit_type: 'token_1k_in', cost_inr: 999 },
  ]
  const added = { azure: ['my-dep', 'gpt-5'] }

  it('prices a custom slug exactly as entered, ignoring units it cannot meter', () => {
    setRegistryPrices(rows, added)
    expect(unitPrice('openrouter', 'gpt-x', 'token_1k_in')).toBe(0.5)
    expect(unitPrice('openrouter', 'gpt-x', 'token_1k_out')).toBe(1.5)
    expect(unitPrice('openrouter', 'gpt-x', 'image')).toBe(0)
    expect(unitPrice('openrouter', 'other', 'token_1k_in')).toBe(0)
  })

  it('prices a model the registry added to a coded provider, never a coded cell', () => {
    const before = unitPrice('azure', 'gpt-5', 'token_1k_in')
    setRegistryPrices(rows, added)
    expect(unitPrice('azure', 'my-dep', 'token_1k_in')).toBe(0.7)
    expect(unitPrice('azure', 'gpt-5', 'token_1k_in')).toBe(before)
    expect(unitPrice('azure', 'unlisted', 'token_1k_in')).not.toBe(999)
  })

  it('survives a USD rate rebuild and clears when the rows go', () => {
    setRegistryPrices(rows, added)
    unitPrice('azure', 'gpt-5', 'token_1k_in')
    setUsdInr(90)
    expect(unitPrice('openrouter', 'gpt-x', 'token_1k_in')).toBe(0.5)
    expect(unitPrice('azure', 'my-dep', 'token_1k_in')).toBe(0.7)
    setRegistryPrices([])
    expect(unitPrice('openrouter', 'gpt-x', 'token_1k_in')).toBe(0)
    setUsdInr(84)
  })

  it('loads the prices with the rows', () => {
    const r = new ProviderRegistry({ create: fake })
    r.apply([row(), coded('azure', { models: [{ model_id: 'my-dep', capabilities: ['text'] }] })], rows)
    expect(unitPrice('openrouter', 'gpt-x', 'token_1k_in')).toBe(0.5)
    expect(unitPrice('azure', 'my-dep', 'token_1k_in')).toBe(0.7)
  })
})

describe('loading from the database', () => {
  const pool = (rows: unknown[], prices: unknown[] = []) => ({ query: async (sql: string) => ({ rows: sql.includes('ai_price_list') ? prices : rows }) })

  it('an empty registry without a pool or a table, never a throw', async () => {
    const r = new ProviderRegistry({ create: fake })
    await r.load(null)
    expect(r.hasRows()).toBe(false)
    expect(r.error).toBeUndefined()
    await r.load({ query: async () => { throw Object.assign(new Error('relation does not exist'), { code: '42P01' }) } })
    expect(r.hasRows()).toBe(false)
    expect(r.error).toBeUndefined()
    expect(r.loadedAt).not.toBeNull()
  })

  it('keeps the last good state when a refresh fails and records the error', async () => {
    const r = new ProviderRegistry({ create: fake })
    await r.load(pool([row()]))
    expect(r.custom('openrouter')).toBeDefined()
    await r.load({ query: async () => { throw new Error('connection reset') } })
    expect(r.custom('openrouter')).toBeDefined()
    expect(r.error).toBe('connection reset')
    await r.load(pool([row()]))
    expect(r.error).toBeUndefined()
  })
})

describe('GET /v1/registry, reload and test', () => {
  const setup = () => {
    const reg = new ProviderRegistry({ create: fake })
    reg.apply([coded('razer', { enabled: false, priority: 3 }), row(), row({ slug: 'off', enabled: false }), row({ slug: 'metadata-thing', base_url: 'http://169.254.169.254/' })])
    const deps: RegistryHttpDeps = {
      registry: reg, env: process.env,
      configured: { anthropic: () => false, razer: () => true, azure: () => true, google: () => false, replicate: () => false, sarvam: () => true, pexels: () => true, pixabay: () => false },
      razerHealthy: () => false,
    }
    return { reg, deps }
  }

  it('lists every coded provider and every custom row, with env var names only', () => {
    const { deps } = setup()
    const env: NodeJS.ProcessEnv = { AZURE_OPENAI_ENDPOINT: 'https://x', AZURE_OPENAI_API_KEY: 'k' }
    delete process.env[KEY]
    const rep = registryReport({ ...deps, env })
    const by = Object.fromEntries(rep.providers.map(p => [p.slug, p]))
    expect(rep.providers.map(p => p.slug).slice(0, 8)).toEqual(['anthropic', 'razer', 'azure', 'google', 'replicate', 'sarvam', 'pexels', 'pixabay'])
    expect(by.razer).toMatchObject({ builtin: true, enabled: false, priority: 3, configured: true, missing: [] })
    expect(by.anthropic.missing).toEqual(['ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_API_KEY'])
    expect(by.azure.missing).toEqual([])
    expect(by.google.missing).toEqual(['GOOGLE_AI_API_KEY'])
    expect(by.openrouter).toMatchObject({ builtin: false, adapter: 'openai_compatible', enabled: true, priority: 50, configured: false })
    expect(by.off.enabled).toBe(false)
    expect(by['metadata-thing'].invalid).toMatch(/metadata/)
    expect(rep.loadedAt).not.toBeNull()
  })

  it('reload re-reads the database and answers with the same body', async () => {
    const reg = new ProviderRegistry({ create: fake })
    let rows = [row()]
    reg.start({ query: async (sql: string) => ({ rows: sql.includes('ai_price_list') ? [] : rows }) }, 60_000)
    rows = [row(), row({ slug: 'second' })]
    const rep = await handleRegistryReload({ registry: reg, configured: {} })
    reg.stop()
    expect(rep.providers.filter(p => !p.builtin).map(p => p.slug)).toEqual(['openrouter', 'second'])
  })

  it('tests a stored custom provider, and scrubs the key from what comes back', async () => {
    const { deps } = setup()
    const r = await handleRegistryTest({ slug: 'openrouter' }, deps)
    expect(r).toMatchObject({ ok: true, models: ['gpt-x'] })
    expect(typeof r.latencyMs).toBe('number')
    expect(r.message).not.toContain('sk-secret-value')
    expect(r.message).toContain('[redacted]')
  })

  it('tests a draft, validated like a stored row', async () => {
    const { deps } = setup()
    const draft = { slug: 'newone', label: 'New', adapter: 'openai_compatible', base_url: 'https://api.example.com/v1', config: {}, credentials: { api_key: KEY },
      models: [{ model_id: 'm1', label: 'M1', capabilities: ['text'], default_for: ['text'], config: {} }] }
    expect((await handleRegistryTest({ provider: draft }, deps)).ok).toBe(true)
    expect(await handleRegistryTest({ provider: { ...draft, base_url: 'http://metadata.google.internal/' } }, deps)).toMatchObject({ ok: false })
    expect(await handleRegistryTest({ provider: { ...draft, slug: 'azure' } }, deps)).toMatchObject({ ok: false })
  })

  it('tests a coded provider without a vendor call, and never throws', async () => {
    const { deps } = setup()
    expect(await handleRegistryTest({ slug: 'razer' }, deps)).toMatchObject({ ok: false, message: 'switched off in the registry' })
    expect(await handleRegistryTest({ slug: 'azure' }, deps)).toMatchObject({ ok: true })
    expect(await handleRegistryTest({ slug: 'google' }, { ...deps, env: {} })).toMatchObject({ ok: false, message: expect.stringContaining('GOOGLE_AI_API_KEY') })
    expect(await handleRegistryTest({ slug: 'nobody' }, deps)).toMatchObject({ ok: false })
    expect(await handleRegistryTest(null, deps)).toMatchObject({ ok: false })
    const boom = new ProviderRegistry({ create: def => ({ ...fake(def), test: async () => { throw new Error('boom sk-secret-value') } }) })
    boom.apply([row()])
    const r = await handleRegistryTest({ slug: 'openrouter' }, { registry: boom, configured: {} })
    expect(r).toMatchObject({ ok: false, message: 'boom [redacted]' })
    // Thrown without being an Error: only that it failed is told.
    const odd = new ProviderRegistry({ create: def => ({ ...fake(def), test: async () => { throw { inner: 'state' } } }) })
    odd.apply([row()])
    expect(await handleRegistryTest({ slug: 'openrouter' }, { registry: odd, configured: {} })).toMatchObject({ ok: false, message: 'the test failed' })
  })
})
