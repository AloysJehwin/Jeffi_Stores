// Any vendor that speaks the OpenAI API (OpenAI, OpenRouter, Groq, Together, Mistral, DeepSeek, vLLM, LM Studio …):
// chat with tools and streaming, vision, embeddings, images, speech to text and text to speech.

import type { AiChatRequest, VisionRequest } from '../../../../sdk/types'
import { openAiUsage, tokenUsage } from '../../pricing'
import { OPENAI_TTS_FORMATS, STOP, imageMime, parseArgs, readStream, stripFences, toOpenAi, type ChatResponse } from '../azure'
import { ProviderError, audioExt, fetchBytes, toImage, type GeneratedImage } from '../types'
import { apiKey, assertConfigured, authHeaders, isConfigured, joinUrl, missingEnv, safeTest, send } from './http'
import type { ChatResult, CustomProvider, Emit, RegistryProviderDef } from './types'

const EMBED_BATCH = 128
const MIN_MAX_TOKENS = 4000

export function openAiCompatibleProvider(def: RegistryProviderDef, env: NodeJS.ProcessEnv = process.env): CustomProvider {
  const url = (path: string) => joinUrl(def.baseUrl, path, { 'api-version': def.config.apiVersion })
  const headers = (json = true) => ({ ...authHeaders(def, apiKey(def, env)), ...(json ? { 'Content-Type': 'application/json' } : {}) })
  const post = (path: string, body: unknown, signal?: AbortSignal) =>
    (assertConfigured(def, env), send(def, url(path), { method: 'POST', headers: headers(), body: JSON.stringify(body) }, signal))
  const modelCfg = (id: string) => def.models.find(m => m.id === id)?.config ?? {}
  const tokenParam = def.config.maxTokensParam === 'max_completion_tokens' ? 'max_completion_tokens' : 'max_tokens'

  const finish = (r: ChatResponse, model: string, jsonMode?: boolean): ChatResult => {
    const choice = r.choices?.[0]
    const reason = choice?.finish_reason ?? ''
    const calls = choice?.message?.tool_calls ?? []
    if (reason === 'content_filter' && !choice?.message?.content) throw new ProviderError(def.slug, 'blocked by the content filter')
    if (reason === 'length' && calls.length) throw new ProviderError(def.slug, 'tool input truncated by max tokens')
    let content = choice?.message?.content ?? ''
    if (jsonMode) content = stripFences(content)
    const toolCalls = calls.map(c => ({ id: c.id, name: c.function.name, arguments: parseArgs(c.function.arguments) }))
    // Bill under the registry's model id: a vendor may answer with a longer or dated name.
    return { content, toolCalls: toolCalls.length ? toolCalls : undefined, model, usage: openAiUsage(def.slug, model, r.usage), stopReason: STOP[reason] ?? reason }
  }

  return {
    slug: def.slug,
    def,
    configured: () => isConfigured(def, env),
    missing: () => missingEnv(def, env),

    async chat(req: AiChatRequest, model: string, emit?: Emit, signal?: AbortSignal): Promise<ChatResult> {
      const body: Record<string, unknown> = {
        model,
        messages: toOpenAi(req),
        [tokenParam]: Math.max(req.maxTokens ?? 0, MIN_MAX_TOKENS),
        temperature: req.temperature ?? 0.2,
      }
      if (req.tools?.length) body.tools = req.tools
      if (!emit) return finish(await (await post('chat/completions', body, signal)).json() as ChatResponse, model, req.jsonMode)
      const res = await post('chat/completions', { ...body, stream: true, stream_options: { include_usage: true } }, signal)
      return finish(await readStream(res, emit, def.slug), model, req.jsonMode)
    },

    async vision(req: VisionRequest, model: string) {
      const content = [
        { type: 'text', text: req.prompt },
        ...req.images.map(b64 => ({ type: 'image_url', image_url: { url: `data:${imageMime(b64)};base64,${b64}` } })),
      ]
      const res = await post('chat/completions', { model, messages: [{ role: 'user', content }], [tokenParam]: MIN_MAX_TOKENS, temperature: 0.1 })
      const r = finish(await res.json() as ChatResponse, model)
      return { text: r.content.trim(), model, usage: r.usage }
    },

    async embed(input: string[], model: string) {
      const dims = Number(modelCfg(model).dimensions) || undefined
      const embeddings: number[][] = []
      let promptTokens = 0
      for (let i = 0; i < input.length; i += EMBED_BATCH) {
        const batch = input.slice(i, i + EMBED_BATCH)
        const res = await post('embeddings', { model, input: batch, ...(dims ? { dimensions: dims } : {}) })
        const r = await res.json() as { data?: { embedding?: number[]; index?: number }[]; usage?: { prompt_tokens?: number } }
        const rows = [...(r.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        if (rows.length !== batch.length) throw new ProviderError(def.slug, `embeddings returned ${rows.length} vectors for ${batch.length} inputs`)
        for (const row of rows) {
          if (!Array.isArray(row.embedding) || !row.embedding.length) throw new ProviderError(def.slug, 'embedding missing from the response')
          if (dims && row.embedding.length !== dims) throw new ProviderError(def.slug, `embedding has ${row.embedding.length} dimensions, expected ${dims}`)
          embeddings.push(row.embedding)
        }
        promptTokens += Number(r.usage?.prompt_tokens) || 0
      }
      return { embeddings, model: dims ? `${model}@${dims}` : model, usage: tokenUsage(def.slug, model, promptTokens, 0) }
    },

    async generateImage(req) {
      const sizes = Array.isArray(modelCfg(req.model).sizes) ? (modelCfg(req.model).sizes as unknown[]).map(String) : []
      const size = nearestSize(req.width, req.height, sizes)
      const prompt = req.negativePrompt ? `${req.prompt}\n\nAvoid: ${req.negativePrompt}` : req.prompt
      const res = await post('images/generations', { model: req.model, prompt, n: req.n, size })
      const r = await res.json() as { data?: { b64_json?: string; url?: string }[] }
      const [w, h] = size.split('x').map(Number)
      const images: GeneratedImage[] = []
      for (const d of r.data ?? []) {
        if (d.b64_json) images.push(toImage(Buffer.from(d.b64_json, 'base64'), imageMime(d.b64_json), { width: w, height: h }))
        else if (d.url) { const b = await fetchBytes(def.slug, d.url, { timeoutMs: 60_000 }); images.push(toImage(b.bytes, b.mime, { width: w, height: h })) }
      }
      if (!images.length) throw new ProviderError(def.slug, 'no image in the response')
      return { images, model: req.model }
    },

    async transcribe(req) {
      assertConfigured(def, env)
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(req.audio)], { type: req.mimeType.split(';')[0] }), `audio.${audioExt(req.mimeType)}`)
      form.append('model', req.model)
      form.append('response_format', 'json')
      if (req.language) form.append('language', req.language.split('-')[0].toLowerCase())
      const res = await send(def, url('audio/transcriptions'), { method: 'POST', headers: headers(false), body: form })
      const r = await res.json() as { text?: string; language?: string; duration?: number }
      return { text: (r.text ?? '').trim(), language: req.language ?? (r.language || undefined), durationSeconds: typeof r.duration === 'number' ? r.duration : undefined, model: req.model }
    },

    async speak(req) {
      const fmt = OPENAI_TTS_FORMATS[req.format]
      const voice = req.voice || String(modelCfg(req.model).voice || 'alloy')
      const res = await post('audio/speech', { model: req.model, input: req.text, voice, response_format: fmt.format })
      const audio = Buffer.from(await res.arrayBuffer())
      if (!audio.length) throw new ProviderError(def.slug, 'speech returned no audio')
      return { audio, mimeType: fmt.mime, model: req.model }
    },

    test: () => safeTest(def, env, async () => {
      const res = await send(def, url('models'), { headers: headers(false) })
      const r = await res.json() as { data?: { id?: string }[] }
      return (r.data ?? []).map(m => m.id).filter((id): id is string => typeof id === 'string')
    }),
  }
}

/** The model's listed size nearest the request's aspect, else the requested size as is. */
export function nearestSize(width: number, height: number, sizes: string[]): string {
  const valid = sizes.filter(s => /^\d+x\d+$/.test(s))
  if (!valid.length) return `${width}x${height}`
  const want = Math.log(width / height)
  return valid.reduce((best, s) => {
    const [w, h] = s.split('x').map(Number)
    const [bw, bh] = best.split('x').map(Number)
    return Math.abs(Math.log(w / h) - want) < Math.abs(Math.log(bw / bh) - want) ? s : best
  })
}

