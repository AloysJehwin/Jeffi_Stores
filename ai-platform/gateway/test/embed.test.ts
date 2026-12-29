import { describe, expect, it, vi } from 'vitest'
import { defaultEmbedProvider, handleEmbed, parseEmbedRequest, type EmbedDeps } from '../src/embed'
import { NotConfiguredError, UpstreamError, ValidationError } from '../src/media'
import { modelSource, options } from '../src/models'
import { semanticGet, semanticKey, semanticSet, type CacheEmbedder } from '../src/cache/semantic'
import type { Pool } from 'pg'

const usage = { promptTokens: 4, completionTokens: 0, costInr: 0.001 }

function deps(over: { razerUp?: boolean; azureConfigured?: boolean; azureFail?: boolean; def?: 'razer' | 'azure' } = {}) {
  const razerEmbed = vi.fn(async (input: string[], model?: string) => ({ embeddings: input.map(() => [0.1, 0.2, 0.3]), model: model || 'nomic-embed-text', usage }))
  const azureEmbed = vi.fn(async (input: string[]) => {
    if (over.azureFail) throw new Error('azure: HTTP 429')
    return { embeddings: input.map(() => Array(768).fill(0)), usage }
  })
  const d: EmbedDeps = {
    defaultProvider: over.def ?? 'razer',
    razer: { available: () => over.razerUp ?? true, reason: () => 'no healthy Ollama', embed: razerEmbed },
    azure: { embedConfigured: () => over.azureConfigured ?? true, embed: azureEmbed },
  }
  return { d, razerEmbed, azureEmbed }
}

describe('embed provider selection', () => {
  it('AI_EMBED_PROVIDER picks the default; unknown keeps razer', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(defaultEmbedProvider(undefined)).toBe('razer')
    expect(defaultEmbedProvider(' azure ')).toBe('azure')
    expect(defaultEmbedProvider('openai')).toBe('razer')
  })

  it('validates input and provider', () => {
    expect(parseEmbedRequest({ input: 'x' }, 'azure')).toEqual({ input: ['x'], model: undefined, provider: 'azure' })
    expect(parseEmbedRequest({ input: ['a', 'b'], provider: 'razer', model: 'm' }, 'azure')).toEqual({ input: ['a', 'b'], model: 'm', provider: 'razer' })
    expect(() => parseEmbedRequest({ input: 3 }, 'razer')).toThrow(ValidationError)
    expect(() => parseEmbedRequest({ input: ['a', 1] }, 'razer')).toThrow(ValidationError)
    expect(() => parseEmbedRequest({ input: 'a', provider: 'google' }, 'razer')).toThrow(ValidationError)
  })
})

describe('embed model', () => {
  const models = modelSource({
    razer: cap => (cap === 'embed' ? { models: options(['nomic-embed-text', 'mxbai-embed-large'], 'nomic-embed-text') } : null),
    azure: cap => (cap === 'embed' ? { models: options(['emb', 'emb-large'], 'emb'), aliases: { 'text-embedding-3-small@768': 'emb' } } : null),
  })

  it('passes the chosen model to the provider and stores the vector-space id it reports', async () => {
    const { d, razerEmbed, azureEmbed } = deps()
    azureEmbed.mockImplementationOnce(async (input: string[]) => ({ embeddings: input.map(() => Array(768).fill(0)), usage, model: 'emb-large@768' }))
    const r = await handleEmbed({ input: 'x', provider: 'azure', model: 'emb-large' }, { ...d, models })
    expect(azureEmbed).toHaveBeenCalledWith(['x'], 'emb-large')
    expect(r.model).toBe('emb-large@768')
    await handleEmbed({ input: 'x', provider: 'azure', model: 'text-embedding-3-small@768' }, { ...d, models })
    expect(azureEmbed).toHaveBeenLastCalledWith(['x'], 'emb')
    expect((await handleEmbed({ input: 'x', model: 'mxbai-embed-large' }, { ...d, models })).model).toBe('mxbai-embed-large')
    expect(razerEmbed).toHaveBeenCalledWith(['x'], 'mxbai-embed-large')
  })

  it('400s a model that is not on the provider\'s embed list', async () => {
    const { d } = deps()
    await expect(handleEmbed({ input: 'x', provider: 'azure', model: 'nomic-embed-text' }, { ...d, models })).rejects.toThrow(/azure has no embeddings model "nomic-embed-text"/)
    await expect(handleEmbed({ input: 'x', model: 'gpt-5' }, { ...d, models })).rejects.toBeInstanceOf(ValidationError)
  })
})

describe('handleEmbed', () => {
  it('razer by default, reporting provider, model and dimensions', async () => {
    const { d, razerEmbed, azureEmbed } = deps()
    const r = await handleEmbed({ input: ['a', 'b'] }, d)
    expect(r).toMatchObject({ provider: 'razer', model: 'nomic-embed-text', dimensions: 3, usage })
    expect(r.embeddings).toHaveLength(2)
    expect(razerEmbed).toHaveBeenCalledWith(['a', 'b'], undefined)
    expect(azureEmbed).not.toHaveBeenCalled()
  })

  it('azure when asked (or by default), as text-embedding-3-small@768', async () => {
    const { d, razerEmbed } = deps({ def: 'azure' })
    const r = await handleEmbed({ input: 'x' }, d)
    expect(r).toMatchObject({ provider: 'azure', model: 'text-embedding-3-small@768', dimensions: 768 })
    expect(razerEmbed).not.toHaveBeenCalled()
    const asked = await handleEmbed({ input: 'x', provider: 'azure' }, deps().d)
    expect(asked.provider).toBe('azure')
  })

  it('never falls back to the other model', async () => {
    const down = deps({ razerUp: false })
    await expect(handleEmbed({ input: 'x' }, down.d)).rejects.toThrow(/razer is unavailable \(no healthy Ollama\); embeddings never fall back/)
    expect(down.azureEmbed).not.toHaveBeenCalled()

    const unconfigured = deps({ azureConfigured: false })
    await expect(handleEmbed({ input: 'x', provider: 'azure' }, unconfigured.d)).rejects.toBeInstanceOf(NotConfiguredError)
    expect(unconfigured.razerEmbed).not.toHaveBeenCalled()

    const failing = deps({ azureFail: true })
    const err = await handleEmbed({ input: 'x', provider: 'azure' }, failing.d).catch(e => e)
    expect(err).toBeInstanceOf(UpstreamError)
    expect(err.tried).toEqual([{ provider: 'azure', error: 'azure: HTTP 429' }])
    expect(failing.razerEmbed).not.toHaveBeenCalled()
  })
})

describe('semantic cache embeddings', () => {
  const req = { messages: [{ role: 'system' as const, content: 'be brief' }, { role: 'user' as const, content: 'hello' }] }
  const AZ = 'text-embedding-3-small@768'

  it('keeps the nomic partition and gives another vector space its own', () => {
    const nomic = semanticKey(req, 'm')!
    expect(semanticKey(req, 'm', 'nomic-embed-text')!.contextHash).toBe(nomic.contextHash)
    expect(semanticKey(req, 'm', AZ)!.contextHash).not.toBe(nomic.contextHash)
  })

  it('embeds with the given embedder; its failure is a miss and stores nothing', async () => {
    const query = vi.fn(async () => ({ rows: [{ id: 1, response: 'cached', similarity: 0.99 }] }))
    const pool = { query } as unknown as Pool
    const key = semanticKey(req, 'm', AZ)!
    const embedder: CacheEmbedder = { id: AZ, embed: vi.fn(async () => [0.5, 0.5]) }
    expect(await semanticGet(pool, key, 0.9, embedder)).toBe('cached')
    expect((query.mock.calls[0] as unknown[])[1]).toEqual(['[0.5,0.5]', key.namespace, key.modelHint, key.contextHash])
    await semanticSet(pool, key, 'answer', embedder)
    expect((query.mock.calls.at(-1) as unknown[])[1]).toEqual([key.namespace, key.modelHint, key.contextHash, 'hello', '[0.5,0.5]', 'answer'])
    query.mockClear()
    const down: CacheEmbedder = { id: AZ, embed: async () => { throw new Error('model not found') } }
    expect(await semanticGet(pool, key, 0.9, down)).toBeNull()
    await semanticSet(pool, key, 'answer', down)
    expect(query).not.toHaveBeenCalled()
  })
})
