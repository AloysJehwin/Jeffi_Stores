// Any vendor that speaks the Anthropic Messages API at its own base URL: text with tools, and vision. The coded
// Claude provider (workload identity, effort, refusal fallbacks) stays separate; this one only needs a key.

import type { AiChatRequest, AiToolCall, VisionRequest } from '../../../../sdk/types'
import { costFor } from '../../pricing'
import { toAnthropic } from '../anthropic'
import { imageMime, stripFences } from '../azure'
import { ProviderError } from '../types'
import { apiKey, assertConfigured, authHeaders, isConfigured, joinUrl, missingEnv, safeTest, send } from './http'
import type { ChatResult, CustomProvider, Emit, RegistryProviderDef } from './types'

const VERSION = '2023-06-01'
const MIN_MAX_TOKENS = 8000
const STOP: Record<string, string> = { end_turn: 'end_turn', stop_sequence: 'end_turn', max_tokens: 'max_tokens', tool_use: 'tool_use', refusal: 'refusal' }

interface MessagesResponse {
  model?: string
  content?: { type: string; text?: string; id?: string; name?: string; input?: unknown }[]
  stop_reason?: string | null
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }
}

export function anthropicCompatibleProvider(raw: RegistryProviderDef, env: NodeJS.ProcessEnv = process.env): CustomProvider {
  const def: RegistryProviderDef = { ...raw, config: { authHeader: 'x-api-key', ...raw.config } }
  // Accept a base URL given with or without its /v1.
  const url = (path: string) => joinUrl(def.baseUrl.replace(/\/v1\/?$/, ''), `v1/${path}`)
  const headers = () => ({ ...authHeaders(def, apiKey(def, env)), 'anthropic-version': VERSION, 'Content-Type': 'application/json' })

  const usage = (model: string, u: MessagesResponse['usage']) => {
    const n = (x: number | undefined) => Math.max(0, Math.floor(x || 0))
    const inp = n(u?.input_tokens), out = n(u?.output_tokens), read = n(u?.cache_read_input_tokens), write = n(u?.cache_creation_input_tokens)
    return {
      promptTokens: inp + read + write,
      completionTokens: out,
      costInr: costFor(def.slug, model, { token_1k_in: (inp + write) / 1000, token_1k_out: out / 1000, token_1k_cache_read: read / 1000 }),
    }
  }

  const call = async (body: Record<string, unknown>, signal?: AbortSignal): Promise<MessagesResponse> => {
    assertConfigured(def, env)
    return await (await send(def, url('messages'), { method: 'POST', headers: headers(), body: JSON.stringify(body) }, signal)).json() as MessagesResponse
  }

  const parse = (r: MessagesResponse, model: string, jsonMode?: boolean): ChatResult => {
    const blocks = r.content ?? []
    if (r.stop_reason === 'max_tokens' && blocks.some(b => b.type === 'tool_use')) throw new ProviderError(def.slug, 'tool input truncated by max_tokens')
    let content = blocks.filter(b => b.type === 'text').map(b => b.text ?? '').join('')
    if (jsonMode) content = stripFences(content)
    const toolCalls: AiToolCall[] = blocks.filter(b => b.type === 'tool_use').map((b, i) => ({
      id: b.id || `call_gen_${i}`,
      name: b.name || '',
      arguments: (b.input && typeof b.input === 'object' ? b.input : {}) as Record<string, unknown>,
    }))
    const stop = r.stop_reason ?? ''
    return { content, toolCalls: toolCalls.length ? toolCalls : undefined, model, usage: usage(model, r.usage), stopReason: STOP[stop] ?? stop }
  }

  return {
    slug: def.slug,
    def,
    configured: () => isConfigured(def, env),
    missing: () => missingEnv(def, env),

    async chat(req: AiChatRequest, model: string, emit?: Emit, signal?: AbortSignal): Promise<ChatResult> {
      // Another vendor's replayed Claude blocks (thinking signatures) would be rejected: send plain turns.
      const { system, messages, tools } = toAnthropic({ ...req, messages: req.messages.map(({ providerState: _s, ...m }) => m) })
      const body: Record<string, unknown> = { model, max_tokens: Math.max(req.maxTokens ?? 0, MIN_MAX_TOKENS), messages, temperature: req.temperature ?? 0.2 }
      if (system) body.system = system
      if (tools?.length) body.tools = tools
      const r = parse(await call(body, signal), model, req.jsonMode)
      for (const tc of r.toolCalls ?? []) emit?.({ type: 'tool_call', id: tc.id, name: tc.name })
      if (r.content) emit?.({ type: 'text', text: r.content })
      return r
    },

    async vision(req: VisionRequest, model: string) {
      const content = [
        ...req.images.map(data => ({ type: 'image', source: { type: 'base64', media_type: imageMime(data), data } })),
        { type: 'text', text: req.prompt },
      ]
      const r = parse(await call({ model, max_tokens: MIN_MAX_TOKENS, messages: [{ role: 'user', content }] }), model)
      return { text: r.content.trim(), model, usage: r.usage }
    },

    test: () => safeTest(def, env, async () => {
      const res = await send(def, url('models'), { headers: headers() })
      const r = await res.json() as { data?: { id?: string }[] }
      return (r.data ?? []).map(m => m.id).filter((id): id is string => typeof id === 'string')
    }),
  }
}
