// Any vendor that speaks the Gemini API (Google AI Studio, or a proxy in front of it): text with tools, vision,
// embeddings and Gemini image models. The coded google provider (Imagen, Veo) stays separate.

import type { AiChatMessage, AiChatRequest, AiToolCall, AiToolDef, VisionRequest } from '../../../../sdk/types'
import { tokenUsage } from '../../pricing'
import { imageMime, stripFences } from '../azure'
import { ProviderError, loadImage, nearestAspect, toImage, type GeneratedImage } from '../types'
import { apiKey, assertConfigured, isConfigured, joinUrl, missingEnv, safeTest, send } from './http'
import type { ChatResult, CustomProvider, Emit, RegistryProviderDef } from './types'

const ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']
const STOP: Record<string, string> = { STOP: 'end_turn', MAX_TOKENS: 'max_tokens', SAFETY: 'refusal', RECITATION: 'refusal', PROHIBITED_CONTENT: 'refusal' }
// Gemini's function schemas are an OpenAPI subset; these JSON Schema keys are rejected.
const UNSUPPORTED = new Set(['$schema', 'additionalProperties', '$defs', 'definitions', '$ref', 'default', 'examples'])

type Part = { text?: string; inlineData?: { mimeType: string; data: string }; functionCall?: { name: string; args?: Record<string, unknown> }; functionResponse?: { name: string; response: Record<string, unknown> } }
interface Content { role: 'user' | 'model'; parts: Part[] }
interface GenResponse {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
}

export function cleanSchema(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(cleanSchema)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !UNSUPPORTED.has(k)).map(([k, x]) => [k, cleanSchema(x)]))
}

/** Our Ollama-shaped messages as Gemini contents: system to systemInstruction, tool calls and results as function parts. */
export function toGemini(req: AiChatRequest): { system: string; contents: Content[]; tools?: { functionDeclarations: unknown[] }[] } {
  const system: string[] = []
  const contents: Content[] = []
  const names = new Map<string, string>()
  const push = (role: Content['role'], part: Part) => {
    const last = contents[contents.length - 1]
    if (last?.role === role) last.parts.push(part)
    else contents.push({ role, parts: [part] })
  }
  for (const m of req.messages as AiChatMessage[]) {
    if (m.role === 'system') { if (m.content.trim()) system.push(m.content); continue }
    if (m.role === 'tool') {
      const name = (m.tool_call_id && names.get(m.tool_call_id)) || [...names.values()].pop() || 'tool'
      push('user', { functionResponse: { name, response: { result: m.content || '(empty)' } } })
      continue
    }
    if (m.role === 'assistant') {
      if (m.content.trim()) push('model', { text: m.content })
      for (const [i, tc] of (m.tool_calls ?? []).entries()) {
        names.set(tc.id || `call_${contents.length}_${i}`, tc.function.name)
        push('model', { functionCall: { name: tc.function.name, args: tc.function.arguments ?? {} } })
      }
      continue
    }
    if (m.content.trim()) push('user', { text: m.content })
  }
  const tools = req.tools?.length
    ? [{ functionDeclarations: req.tools.map((t: AiToolDef) => ({ name: t.function.name, description: t.function.description, parameters: cleanSchema(t.function.parameters || { type: 'object' }) })) }]
    : undefined
  return { system: system.join('\n\n'), contents, tools }
}

export function geminiProvider(def: RegistryProviderDef, env: NodeJS.ProcessEnv = process.env): CustomProvider {
  const base = () => def.baseUrl.replace(/\/v1beta\/?$/, '')
  const url = (path: string) => joinUrl(base(), `v1beta/${path}`)
  const headers = () => ({ ...(def.config.headers ?? {}), 'x-goog-api-key': apiKey(def, env), 'Content-Type': 'application/json' })
  const modelCfg = (id: string) => def.models.find(m => m.id === id)?.config ?? {}
  const call = async <T>(path: string, body: unknown): Promise<T> => {
    assertConfigured(def, env)
    return await (await send(def, url(path), { method: 'POST', headers: headers(), body: JSON.stringify(body) })).json() as T
  }
  const generate = (model: string, body: unknown) => call<GenResponse>(`models/${encodeURIComponent(model)}:generateContent`, body)

  const parse = (r: GenResponse, model: string, jsonMode?: boolean): ChatResult => {
    if (r.promptFeedback?.blockReason) throw new ProviderError(def.slug, `blocked: ${r.promptFeedback.blockReason}`)
    const cand = r.candidates?.[0]
    const parts = cand?.content?.parts ?? []
    let content = parts.map(p => p.text ?? '').join('')
    if (jsonMode) content = stripFences(content)
    const toolCalls: AiToolCall[] = parts.filter(p => p.functionCall).map((p, i) => ({ id: `call_gen_${i}`, name: p.functionCall!.name, arguments: p.functionCall!.args ?? {} }))
    const u = r.usageMetadata
    const reason = cand?.finishReason ?? ''
    return {
      content,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      model,
      usage: tokenUsage(def.slug, model, u?.promptTokenCount ?? 0, u?.candidatesTokenCount ?? 0),
      stopReason: toolCalls.length ? 'tool_use' : STOP[reason] ?? reason.toLowerCase(),
    }
  }

  return {
    slug: def.slug,
    def,
    configured: () => isConfigured(def, env),
    missing: () => missingEnv(def, env),

    async chat(req: AiChatRequest, model: string, emit?: Emit): Promise<ChatResult> {
      const { system, contents, tools } = toGemini(req)
      const generationConfig: Record<string, unknown> = { temperature: req.temperature ?? 0.2 }
      if (req.maxTokens) generationConfig.maxOutputTokens = req.maxTokens
      if (req.jsonMode && !tools) generationConfig.responseMimeType = 'application/json'
      const body: Record<string, unknown> = { contents, generationConfig }
      if (system) body.systemInstruction = { parts: [{ text: system }] }
      if (tools) body.tools = tools
      const r = parse(await generate(model, body), model, req.jsonMode)
      for (const tc of r.toolCalls ?? []) emit?.({ type: 'tool_call', id: tc.id, name: tc.name })
      if (r.content) emit?.({ type: 'text', text: r.content })
      return r
    },

    async vision(req: VisionRequest, model: string) {
      const parts: Part[] = [...req.images.map(data => ({ inlineData: { mimeType: imageMime(data), data } })), { text: req.prompt }]
      const r = parse(await generate(model, { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.1 } }), model)
      return { text: r.content.trim(), model, usage: r.usage }
    },

    async embed(input: string[], model: string) {
      const dims = Number(modelCfg(model).dimensions) || undefined
      const r = await call<{ embeddings?: { values?: number[] }[] }>(`models/${encodeURIComponent(model)}:batchEmbedContents`, {
        requests: input.map(text => ({ model: `models/${model}`, content: { parts: [{ text }] }, ...(dims ? { outputDimensionality: dims } : {}) })),
      })
      const embeddings = (r.embeddings ?? []).map(e => e.values ?? [])
      if (embeddings.length !== input.length || embeddings.some(e => !e.length)) throw new ProviderError(def.slug, `embeddings returned ${embeddings.length} vectors for ${input.length} inputs`)
      // The API reports no token count for embeddings: estimate ~4 characters a token.
      const tokens = Math.ceil(input.reduce((n, s) => n + s.length, 0) / 4)
      return { embeddings, model: dims ? `${model}@${dims}` : model, usage: tokenUsage(def.slug, model, tokens, 0) }
    },

    async generateImage(req) {
      const parts: Part[] = [{ text: req.negativePrompt ? `${req.prompt}\n\nAvoid: ${req.negativePrompt}` : req.prompt }]
      if (req.referenceImageUrl) {
        const img = await loadImage(def.slug, req.referenceImageUrl)
        parts.push({ inlineData: { mimeType: img.mime, data: img.data } })
      }
      const generationConfig: Record<string, unknown> = { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: nearestAspect(req.width, req.height, ASPECTS) } }
      if (typeof req.seed === 'number') generationConfig.seed = req.seed
      const one = async (): Promise<GeneratedImage> => {
        const r = await generate(req.model, { contents: [{ role: 'user', parts }], generationConfig })
        if (r.promptFeedback?.blockReason) throw new ProviderError(def.slug, `blocked: ${r.promptFeedback.blockReason}`)
        const img = (r.candidates ?? []).flatMap(c => c.content?.parts ?? []).find(p => p.inlineData?.data)
        if (!img?.inlineData) throw new ProviderError(def.slug, `no image returned (${r.candidates?.[0]?.finishReason || 'empty response'})`)
        return toImage(Buffer.from(img.inlineData.data, 'base64'), img.inlineData.mimeType || 'image/png', { width: req.width, height: req.height })
      }
      return { images: await Promise.all(Array.from({ length: req.n }, one)), model: req.model }
    },

    test: () => safeTest(def, env, async () => {
      const res = await send(def, url('models?pageSize=200'), { headers: headers() })
      const r = await res.json() as { models?: { name?: string }[] }
      return (r.models ?? []).map(m => (m.name || '').replace(/^models\//, '')).filter(Boolean)
    }),
  }
}
