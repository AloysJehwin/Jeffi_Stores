import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCustomProvider, type RegistryProviderDef } from '../src/providers/registry'
import { nearestSize } from '../src/providers/registry/openai-compatible'
import { cleanSchema, toGemini } from '../src/providers/registry/gemini'
import { loadPrices, setRegistryPrices } from '../src/pricing'

const PNG_B64 = Buffer.from('89504e470d0a1a0a0000000d49484452000004000000040008060000', 'hex').toString('base64')
const ENV = { PROVIDER_TEST_API_KEY: 'k-test' } as NodeJS.ProcessEnv

const def = (over: Partial<RegistryProviderDef> = {}): RegistryProviderDef => ({
  slug: 'acme', label: 'Acme', adapter: 'openai_compatible', baseUrl: 'https://api.acme.test/v1', config: {},
  credentials: { api_key: 'PROVIDER_TEST_API_KEY' },
  models: [
    { id: 'acme-chat', label: 'Acme Chat', capabilities: ['text', 'vision'], defaultFor: ['text'], config: {} },
    { id: 'acme-embed', label: 'Acme Embed', capabilities: ['embed'], defaultFor: ['embed'], config: { dimensions: 3 } },
    { id: 'acme-image', label: 'Acme Image', capabilities: ['image'], defaultFor: ['image'], config: { sizes: ['1024x1024', '1536x1024'] } },
  ],
  ...over,
})

type Call = { url: string; init?: RequestInit }
function mockFetch(handler: (url: string, init?: RequestInit) => unknown) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const out = handler(url, init)
    if (out instanceof Response) return out
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } })
  }))
  return calls
}
const body = (c: Call) => JSON.parse(String(c.init?.body))
const headers = (c: Call) => c.init?.headers as Record<string, string>
const chatMsg = { messages: [{ role: 'system' as const, content: 'Be brief.' }, { role: 'user' as const, content: 'Hi' }] }

beforeEach(() => { loadPrices('') })
afterEach(() => { vi.unstubAllGlobals(); setRegistryPrices([]) })

describe('credentials', () => {
  it('reads only PROVIDER_* env vars and reports missing names, never values', () => {
    const p = createCustomProvider(def(), ENV)
    expect(p.configured()).toBe(true)
    expect(p.missing()).toEqual([])
    const unset = createCustomProvider(def(), {})
    expect(unset.configured()).toBe(false)
    expect(unset.missing()).toEqual(['PROVIDER_TEST_API_KEY'])
    const leak = createCustomProvider(def({ credentials: { api_key: 'AI_CACHE_PG_URL' } }), { AI_CACHE_PG_URL: 'postgres://x' })
    expect(leak.configured()).toBe(false)
    expect(leak.missing()).toEqual(['AI_CACHE_PG_URL'])
  })

  it('needs an http(s) base URL', () => {
    expect(createCustomProvider(def({ baseUrl: 'ftp://x' }), ENV).configured()).toBe(false)
  })

  it('refuses to call a provider whose key is unset', async () => {
    const calls = mockFetch(() => ({}))
    await expect(createCustomProvider(def(), {}).chat!({ messages: [{ role: 'user', content: 'x' }] }, 'acme-chat')).rejects.toThrow(/PROVIDER_TEST_API_KEY unset/)
    expect(calls).toHaveLength(0)
  })
})

describe('openai_compatible', () => {
  it('chats with bearer auth, tools and the registry model, priced from the registry', async () => {
    setRegistryPrices([{ provider: 'acme', model: 'acme-chat', unit_type: 'token_1k_in', cost_inr: 1 }, { provider: 'acme', model: 'acme-chat', unit_type: 'token_1k_out', cost_inr: 2 }])
    const calls = mockFetch(() => ({
      model: 'acme-chat-2026-01',
      choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] }, finish_reason: 'tool_calls' }],
      usage: { prompt_tokens: 1000, completion_tokens: 500 },
    }))
    const tools = [{ type: 'function' as const, function: { name: 'lookup', description: 'Find', parameters: { type: 'object' } } }]
    const r = await createCustomProvider(def(), ENV).chat!({ ...chatMsg, tools, maxTokens: 100 }, 'acme-chat')
    expect(calls[0].url).toBe('https://api.acme.test/v1/chat/completions')
    expect(headers(calls[0]).Authorization).toBe('Bearer k-test')
    expect(body(calls[0])).toMatchObject({ model: 'acme-chat', max_tokens: 4000, tools })
    expect(r.toolCalls).toEqual([{ id: 'c1', name: 'lookup', arguments: { q: 'x' } }])
    expect(r.stopReason).toBe('tool_use')
    expect(r.model).toBe('acme-chat')
    expect(r.usage.costInr).toBe(2)
  })

  it('sends api-key auth, an api-version and max_completion_tokens when configured', async () => {
    const calls = mockFetch(() => ({ choices: [{ message: { content: '```json\n{"a":1}\n```' }, finish_reason: 'stop' }] }))
    const p = createCustomProvider(def({ config: { authHeader: 'api-key', apiVersion: '2025-01-01', maxTokensParam: 'max_completion_tokens', headers: { 'X-Team': 'jeffi' } } }), ENV)
    const r = await p.chat!({ ...chatMsg, jsonMode: true }, 'acme-chat')
    expect(calls[0].url).toBe('https://api.acme.test/v1/chat/completions?api-version=2025-01-01')
    expect(headers(calls[0])).toMatchObject({ 'api-key': 'k-test', 'X-Team': 'jeffi' })
    expect(headers(calls[0]).Authorization).toBeUndefined()
    expect(body(calls[0]).max_completion_tokens).toBe(4000)
    expect(r.content).toBe('{"a":1}')
    expect(r.stopReason).toBe('end_turn')
  })

  it('streams text deltas through emit', async () => {
    const chunks = [{ choices: [{ delta: { content: 'Hel' } }] }, { choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }] }, { usage: { prompt_tokens: 3, completion_tokens: 2 } }]
    mockFetch(() => new Response(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'))
    const seen: string[] = []
    const r = await createCustomProvider(def(), ENV).chat!(chatMsg, 'acme-chat', e => { if (e.type === 'text') seen.push(e.text) })
    expect(seen).toEqual(['Hel', 'lo'])
    expect(r.content).toBe('Hello')
    expect(r.usage.promptTokens).toBe(3)
  })

  it('surfaces a vendor error with its status', async () => {
    mockFetch(() => new Response('nope', { status: 401 }))
    await expect(createCustomProvider(def(), ENV).chat!(chatMsg, 'acme-chat')).rejects.toMatchObject({ provider: 'acme', status: 401 })
  })

  it('reads images as data URLs', async () => {
    const calls = mockFetch(() => ({ choices: [{ message: { content: ' a cat ' }, finish_reason: 'stop' }] }))
    const r = await createCustomProvider(def(), ENV).vision!({ images: [PNG_B64], prompt: 'What?' }, 'acme-chat')
    expect(r.text).toBe('a cat')
    expect(body(calls[0]).messages[0].content[1].image_url.url).toMatch(/^data:image\/png;base64,/)
  })

  it('embeds in order with the model dimensions as the vector-space id', async () => {
    const calls = mockFetch(() => ({ data: [{ index: 1, embedding: [4, 5, 6] }, { index: 0, embedding: [1, 2, 3] }], usage: { prompt_tokens: 10 } }))
    const r = await createCustomProvider(def(), ENV).embed!(['a', 'b'], 'acme-embed')
    expect(body(calls[0])).toEqual({ model: 'acme-embed', input: ['a', 'b'], dimensions: 3 })
    expect(r.embeddings).toEqual([[1, 2, 3], [4, 5, 6]])
    expect(r.model).toBe('acme-embed@3')
  })

  it('rejects vectors of the wrong size', async () => {
    mockFetch(() => ({ data: [{ index: 0, embedding: [1, 2] }] }))
    await expect(createCustomProvider(def(), ENV).embed!(['a'], 'acme-embed')).rejects.toThrow(/2 dimensions, expected 3/)
  })

  it('generates images from b64 or a URL, snapping to a listed size', async () => {
    const calls = mockFetch(url => (url.endsWith('/images/generations')
      ? { data: [{ b64_json: PNG_B64 }, { url: 'https://cdn.acme.test/i.png' }] }
      : new Response(Buffer.from(PNG_B64, 'base64'), { headers: { 'content-type': 'image/png' } })))
    const r = await createCustomProvider(def(), ENV).generateImage!({ prompt: 'p', width: 1600, height: 900, n: 2, quality: 'standard', model: 'acme-image' })
    expect(body(calls[0]).size).toBe('1536x1024')
    expect(r.images).toHaveLength(2)
    expect(calls[1].url).toBe('https://cdn.acme.test/i.png')
  })

  it('transcribes multipart and speaks', async () => {
    const calls = mockFetch(url => (url.endsWith('/audio/transcriptions') ? { text: ' hello ', duration: 2 } : new Response(Buffer.from('mp3'), { headers: { 'content-type': 'audio/mpeg' } })))
    const p = createCustomProvider(def(), ENV)
    const t = await p.transcribe!({ audio: Buffer.from('x'), mimeType: 'audio/webm', language: 'hi-IN', model: 'acme-stt' })
    expect(t).toMatchObject({ text: 'hello', durationSeconds: 2, model: 'acme-stt', language: 'hi-IN' })
    expect(calls[0].init?.body).toBeInstanceOf(FormData)
    const s = await p.speak!({ text: 'hi', language: 'en-IN', format: 'mp3', model: 'acme-tts' })
    expect(body(calls[1])).toMatchObject({ model: 'acme-tts', input: 'hi', voice: 'alloy', response_format: 'mp3' })
    expect(s.mimeType).toBe('audio/mpeg')
  })

  it('tests by listing models and names the registry models it lacks', async () => {
    mockFetch(() => ({ data: [{ id: 'acme-chat' }, { id: 'acme-embed' }] }))
    const r = await createCustomProvider(def(), ENV).test()
    expect(r.ok).toBe(true)
    expect(r.models).toEqual(['acme-chat', 'acme-embed'])
    expect(r.message).toMatch(/not in its list: acme-image/)
  })

  it('a test never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED') }))
    expect(await createCustomProvider(def(), ENV).test()).toMatchObject({ ok: false, message: expect.stringMatching(/ECONNREFUSED/) })
    expect(await createCustomProvider(def(), {}).test()).toMatchObject({ ok: false, message: expect.stringMatching(/PROVIDER_TEST_API_KEY unset/) })
  })

  it('nearestSize keeps the request size when the model lists none', () => {
    expect(nearestSize(800, 600, [])).toBe('800x600')
    expect(nearestSize(600, 900, ['1024x1024', '1024x1536', 'bad'])).toBe('1024x1536')
  })
})

describe('anthropic', () => {
  const a = () => createCustomProvider(def({ adapter: 'anthropic', baseUrl: 'https://llm.acme.test/v1' }), ENV)

  it('posts Messages with x-api-key and returns tool calls without provider state', async () => {
    const calls = mockFetch(() => ({
      model: 'acme-chat', stop_reason: 'tool_use',
      content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'tu_1', name: 'lookup', input: { q: 'x' } }],
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2 },
    }))
    const emitted: string[] = []
    const r = await a().chat!({ messages: [{ role: 'system', content: 'Sys' }, { role: 'user', content: 'Hi', providerState: { provider: 'anthropic', content: [{ type: 'thinking' }] } }] }, 'acme-chat', e => emitted.push(e.type))
    expect(calls[0].url).toBe('https://llm.acme.test/v1/messages')
    expect(headers(calls[0])).toMatchObject({ 'x-api-key': 'k-test', 'anthropic-version': '2023-06-01' })
    expect(body(calls[0]).system).toBe('Sys')
    expect(JSON.stringify(body(calls[0]).messages)).not.toContain('thinking')
    expect(r).toMatchObject({ content: 'Looking.', stopReason: 'tool_use', toolCalls: [{ id: 'tu_1', name: 'lookup', arguments: { q: 'x' } }] })
    expect(r.usage.promptTokens).toBe(12)
    expect(emitted).toEqual(['tool_call', 'text'])
  })

  it('reads images and tests with /v1/models', async () => {
    const calls = mockFetch(url => (url.endsWith('/models') ? { data: [{ id: 'acme-chat' }] } : { content: [{ type: 'text', text: 'A cat' }], stop_reason: 'end_turn' }))
    const r = await a().vision!({ images: [PNG_B64], prompt: 'What?' }, 'acme-chat')
    expect(r.text).toBe('A cat')
    expect(body(calls[0]).messages[0].content[0].source.media_type).toBe('image/png')
    expect((await a().test()).ok).toBe(true)
    expect(calls[1].url).toBe('https://llm.acme.test/v1/models')
  })

  it('refuses a tool call cut off by max_tokens', async () => {
    mockFetch(() => ({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 't', name: 'n', input: {} }] }))
    await expect(a().chat!(chatMsg, 'acme-chat')).rejects.toThrow(/truncated/)
  })
})

describe('gemini', () => {
  const g = () => createCustomProvider(def({ adapter: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com' }), ENV)

  it('maps system, tool calls and results, and sends x-goog-api-key', async () => {
    const calls = mockFetch(() => ({
      candidates: [{ content: { parts: [{ functionCall: { name: 'lookup', args: { q: 'y' } } }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 },
    }))
    const req = {
      messages: [
        { role: 'system' as const, content: 'Sys' },
        { role: 'user' as const, content: 'Find' },
        { role: 'assistant' as const, content: '', tool_calls: [{ id: 'c0', function: { name: 'lookup', arguments: { q: 'x' } } }] },
        { role: 'tool' as const, content: 'found', tool_call_id: 'c0' },
      ],
      tools: [{ type: 'function' as const, function: { name: 'lookup', description: 'Find', parameters: { type: 'object', additionalProperties: false, properties: { q: { type: 'string' } } } } }],
    }
    const r = await g().chat!(req, 'gemini-x')
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent')
    expect(headers(calls[0])['x-goog-api-key']).toBe('k-test')
    const b = body(calls[0])
    expect(b.systemInstruction.parts[0].text).toBe('Sys')
    expect(b.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user'])
    expect(b.contents[2].parts[0].functionResponse).toEqual({ name: 'lookup', response: { result: 'found' } })
    expect(b.tools[0].functionDeclarations[0].parameters.additionalProperties).toBeUndefined()
    expect(r).toMatchObject({ stopReason: 'tool_use', toolCalls: [{ name: 'lookup', arguments: { q: 'y' } }] })
    expect(r.usage.promptTokens).toBe(7)
  })

  it('asks for JSON in jsonMode and reports a block', async () => {
    const calls = mockFetch(() => ({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] }, finishReason: 'STOP' }] }))
    expect((await g().chat!({ ...chatMsg, jsonMode: true }, 'gemini-x')).content).toBe('{"a":1}')
    expect(body(calls[0]).generationConfig.responseMimeType).toBe('application/json')
    mockFetch(() => ({ promptFeedback: { blockReason: 'SAFETY' } }))
    await expect(g().chat!(chatMsg, 'gemini-x')).rejects.toThrow(/blocked: SAFETY/)
  })

  it('embeds in a batch and generates images', async () => {
    const calls = mockFetch(url => (url.includes(':batchEmbedContents')
      ? { embeddings: [{ values: [1, 2, 3] }] }
      : { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }] }))
    const e = await g().embed!(['abcd'], 'acme-embed')
    expect(e).toMatchObject({ embeddings: [[1, 2, 3]], model: 'acme-embed@3' })
    expect(body(calls[0]).requests[0]).toMatchObject({ model: 'models/acme-embed', outputDimensionality: 3 })
    const img = await g().generateImage!({ prompt: 'p', width: 1600, height: 900, n: 1, quality: 'standard', model: 'gemini-img' })
    expect(img.images).toHaveLength(1)
    expect(body(calls[1]).generationConfig.imageConfig.aspectRatio).toBe('16:9')
  })

  it('tests by listing models', async () => {
    mockFetch(() => ({ models: [{ name: 'models/acme-chat' }] }))
    expect(await g().test()).toMatchObject({ ok: true, models: ['acme-chat'] })
  })

  it('cleanSchema and toGemini merge consecutive turns', () => {
    expect(cleanSchema({ $schema: 'x', type: 'object', properties: { a: { type: 'string', default: 'q' } } })).toEqual({ type: 'object', properties: { a: { type: 'string' } } })
    expect(toGemini({ messages: [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }] }).contents).toEqual([{ role: 'user', parts: [{ text: 'a' }, { text: 'b' }] }])
  })
})
