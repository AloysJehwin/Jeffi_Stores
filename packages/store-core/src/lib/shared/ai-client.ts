// App-side AI client: the only way app code reaches a model. Every call goes to the ai-platform gateway, which
// owns provider order, fallback (incl. the Razer circuit breaker), queueing and caching. There is no direct path:
// when the gateway or every provider fails, the call throws (vision reports ok: false).
import { meterAiCost } from '@/lib/ai/cost-meter'
import { isRejected, resilientFetch } from '@jeffi/resilience'

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: Array<{ id?: string; function: { name: string; arguments: Record<string, unknown> } }>
  tool_call_id?: string
  /** Provider-native assistant content echoed from AiChatResponse.providerState (Claude tool loops). */
  providerState?: { provider: 'anthropic'; content: unknown[] }
}

export interface AiToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export interface AiChatRequest {
  messages: AiChatMessage[]
  temperature?: number
  maxTokens?: number
  jsonMode?: boolean
  modelHint?: 'sql' | 'copy' | 'agent' | 'fast' | 'enrich' | 'email' | 'deep'
  forceProvider?: 'openai' | 'ollama' | 'anthropic'
  tools?: AiToolDef[]
  noCache?: boolean
  /** Cache partition. Defaults to the current tenant; background jobs must pass it explicitly. */
  cacheNamespace?: string
  /** Billing feature key (lib/ai/billing). Omit to log under 'text'. */
  feature?: string
  /** Set false to skip usage logging + wallet charge (health checks, probes). Default true. */
  billing?: boolean
}

export interface AiToolCall {
  id?: string
  name: string
  arguments: Record<string, unknown>
}

export interface AiChatUsage {
  promptTokens?: number
  completionTokens?: number
  costInr?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  /** Input tokens weighted to the uncached input price; tenant billing uses this. */
  billedPromptTokens?: number
}

export interface AiChatResponse {
  content: string
  toolCalls?: AiToolCall[]
  provider: 'openai' | 'ollama' | 'anthropic' | 'azure'
  model: string
  latencyMs: number
  fallbackUsed: boolean
  cache?: 'kv' | 'semantic' | null
  /** Gateway usage block (ai-platform/gateway). May be absent until stream A lands; treat as zero. */
  usage?: AiChatUsage
  /** Echo on the next request's assistant message so Claude tool loops replay unchanged. */
  providerState?: { provider: 'anthropic'; content: unknown[] }
  stopReason?: string
}

/** Streaming chat events (aiChatStream). */
export type AiChatStreamEvent = { type: 'text'; text: string } | { type: 'tool_call'; id?: string; name: string }

export class AiClientError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly cause?: unknown
  ) {
    super(message)
    this.name = 'AiClientError'
  }
}

const DEFAULT_GATEWAY_URL = 'http://100.82.208.8:8080'
const GATEWAY_URL = (process.env.AI_GATEWAY_URL || DEFAULT_GATEWAY_URL).replace(/\/$/, '')
const GATEWAY_TIMEOUT_MS = Number(process.env.AI_GATEWAY_TIMEOUT_MS) || 130_000
// Short reachability check, so a dead gateway costs seconds, not the full generation timeout.
const GATEWAY_CONNECT_TIMEOUT_MS = Number(process.env.AI_GATEWAY_CONNECT_TIMEOUT_MS) || 3_000
const GATEWAY_DOWN_COOLDOWN_MS = 30_000
const GATEWAY_FRESH_MS = 60_000

let lastContactAt = 0
let downUntil = 0
let preflight: Promise<boolean> | null = null

/** The gateway every AI call goes to, with the client's fallback (read live, so tests can stub it). */
export function aiGatewayUrl(): string {
  return (process.env.AI_GATEWAY_URL || DEFAULT_GATEWAY_URL).replace(/\/$/, '')
}

/** Bearer auth for every gateway /v1 call (the gateway enforces it once AI_GATEWAY_TOKEN is set there). */
export function aiGatewayHeaders(): Record<string, string> {
  const token = (process.env.AI_GATEWAY_TOKEN || '').trim()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** Test hook: forget gateway reachability state. */
export function __resetAiClientState(): void {
  lastContactAt = 0
  downUntil = 0
  preflight = null
}

class GatewayFailure extends AiClientError {
  constructor(message: string, readonly retryable: boolean, cause?: unknown) {
    super(message, 'gateway', cause)
  }
}

// Recent contact → assume up; otherwise one shared short GET /healthz. Any HTTP answer counts
// as reachable (a 5xx is handled per request); a connect error/timeout opens a 30s cooldown.
async function gatewayReachable(): Promise<boolean> {
  const now = Date.now()
  if (now < downUntil) return false
  if (now - lastContactAt < GATEWAY_FRESH_MS) return true
  preflight ??= (async () => {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), GATEWAY_CONNECT_TIMEOUT_MS)
    try {
      await fetch(`${GATEWAY_URL}/healthz`, { signal: ctrl.signal })
      lastContactAt = Date.now()
      return true
    } catch {
      downUntil = Date.now() + GATEWAY_DOWN_COOLDOWN_MS
      return false
    } finally {
      clearTimeout(t)
      preflight = null
    }
  })()
  return preflight
}

async function gatewayPost(path: string, body: unknown, label: string, withBody: boolean): Promise<any> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), GATEWAY_TIMEOUT_MS)
  let res: Response
  try {
    // One breaker per capability (/v1/<capability>/…): OCR being down must not stop chat.
    res = await resilientFetch(`ai-gateway:${path.split('/')[2]}`, `${GATEWAY_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...aiGatewayHeaders() },
      signal: ctrl.signal,
      body: JSON.stringify(body),
    }, { signalIsTimeout: true })
  } catch (err) {
    clearTimeout(t)
    // A refused call never reached the gateway, so it says nothing about reachability.
    if ((err as Error)?.name !== 'AbortError' && !isRejected(err)) downUntil = Date.now() + GATEWAY_DOWN_COOLDOWN_MS
    throw new GatewayFailure(err instanceof Error ? err.message : 'AI gateway request failed', true, err)
  }
  try {
    lastContactAt = Date.now()
    if (!res.ok) {
      const detail = withBody ? `: ${await res.text().catch(() => '')}` : ''
      throw new GatewayFailure(`AI gateway ${label}HTTP ${res.status}${detail}`, res.status >= 500)
    }
    return await res.json()
  } finally {
    clearTimeout(t)
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function currentTenant(): Promise<string | null> {
  try {
    const { billedTenantId } = await import('@/lib/ai/billing')
    const billed = billedTenantId()
    if (billed) return billed
  } catch {}
  try {
    const { resolveTenantId } = await import('@/lib/tenancy/tenant-context')
    return (await resolveTenantId()) ?? null
  } catch {
    return null
  }
}

type Routing = {
  text?: string[]
  stt?: string[]
  tts?: string[]
  embed?: string
  models?: Partial<Record<string, Record<string, string>>>
}

/** Policy follows the store the work is for: a tenant-id namespace, the flagship for 'platform',
 *  else (undefined) the tenant in the current request scope. */
async function routingFor(cacheNamespace: string | undefined): Promise<Routing> {
  const ns = cacheNamespace ?? (await currentTenant()) ?? 'platform'
  const store = UUID_RE.test(ns) ? ns : ns === 'platform' ? null : undefined
  const policy = await import('@/lib/providers/policy')
  return Promise.resolve()
    .then(() => policy.getAiRouting(store))
    .catch(() => ({}) as Routing)
}

/** Per-request gateway context: cache partition, the store's provider order and its Claude identity. */
async function gatewayContext(cacheNamespace: string | undefined) {
  const ns = cacheNamespace ?? (await currentTenant()) ?? 'platform'
  const store = UUID_RE.test(ns) ? ns : ns === 'platform' ? null : undefined
  const policy = await import('@/lib/providers/policy')
  const [routing, anthropicIdentity] = await Promise.all([
    Promise.resolve()
      .then(() => policy.getAiRouting(store))
      .catch(() => ({}) as Routing),
    Promise.resolve()
      .then(() => policy.getAnthropicIdentity())
      .catch(() => null),
  ])
  return {
    cacheNamespace: ns,
    providers: routing.text,
    ...(routing.models?.text ? { models: routing.models.text } : {}),
    anthropicIdentity: anthropicIdentity ?? undefined,
  }
}

/** Refuses (AiWalletError, 402) before a billed call when the payer's wallet can't cover its estimated price. */
async function walletGate(capability: 'text' | 'embed' | 'vision' | 'audio', units: { type: 'token_1k_in' | 'token_1k_out' | 'call' | 'audio_minute' | 'tts_1k_chars'; qty: number }[]): Promise<void> {
  const { ensureWalletCanPay } = await import('@/lib/ai/billing')
  await ensureWalletCanPay(capability, units)
}

const chatGate = (req: AiChatRequest) =>
  walletGate('text', [
    { type: 'token_1k_in', qty: estTokens(req.messages.map(m => m.content || '').join('\n')) / 1000 },
    { type: 'token_1k_out', qty: (req.maxTokens ?? 1000) / 1000 },
  ])

export async function aiChat(req: AiChatRequest): Promise<AiChatResponse> {
  if (req.billing !== false) await chatGate(req)
  const ctx = await gatewayContext(req.cacheNamespace)
  const res = (await gatewayPost('/v1/chat', { ...req, ...ctx }, '', true)) as AiChatResponse
  meterAiCost(res.usage?.costInr)
  if (req.billing !== false) {
    void logChatUsage(req, res).catch(err => console.warn('[ai-client] usage log failed:', (err as Error).message))
  }
  return res
}

/**
 * Streaming variant of aiChat: text deltas and tool-call starts arrive through onEvent while the
 * model runs; resolves with the same final response. Usage is recorded once, at the end. When the
 * gateway stream fails before any output, the same request is retried once as a plain aiChat.
 */
export async function aiChatStream(
  req: AiChatRequest,
  opts: { onEvent?: (e: AiChatStreamEvent) => void; signal?: AbortSignal } = {}
): Promise<AiChatResponse> {
  let emitted = false
  let res: AiChatResponse | null = null
  if (!(await gatewayReachable())) throw new AiClientError(`AI gateway ${GATEWAY_URL} unreachable`, 'gateway')
  if (req.billing !== false) await chatGate(req)
  try {
    res = await gatewayStream(req, e => {
      emitted = true
      opts.onEvent?.(e)
    }, opts.signal)
  } catch (err) {
    if (emitted || opts.signal?.aborted) throw err
    console.error(`[ai-client] gateway stream failed (${(err as Error).message.slice(0, 300)}); retrying without streaming`)
  }
  if (!res) {
    const r = await aiChat(req)
    if (r.toolCalls?.length) for (const tc of r.toolCalls) opts.onEvent?.({ type: 'tool_call', id: tc.id, name: tc.name })
    if (r.content) opts.onEvent?.({ type: 'text', text: r.content })
    return r
  }
  meterAiCost(res.usage?.costInr)
  if (req.billing !== false) {
    void logChatUsage(req, res).catch(err => console.warn('[ai-client] usage log failed:', (err as Error).message))
  }
  return res
}

async function gatewayStream(req: AiChatRequest, onEvent: (e: AiChatStreamEvent) => void, signal?: AbortSignal): Promise<AiChatResponse> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), GATEWAY_TIMEOUT_MS)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const body = { ...req, ...(await gatewayContext(req.cacheNamespace)) }
    const res = await resilientFetch('ai-gateway:chat', `${GATEWAY_URL}/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...aiGatewayHeaders() },
      signal: ctrl.signal,
      body: JSON.stringify(body),
    }, { timeoutScope: 'headers' })
    lastContactAt = Date.now()
    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => '')
      throw new GatewayFailure(`AI gateway stream HTTP ${res.status}: ${detail}`, res.status >= 500)
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (value) buf += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0 || (done && buf.trim())) {
        const line = (nl >= 0 ? buf.slice(0, nl) : buf).trim()
        buf = nl >= 0 ? buf.slice(nl + 1) : ''
        if (!line) continue
        const e = JSON.parse(line)
        if (e.type === 'done') return e.response as AiChatResponse
        if (e.type === 'error') throw new AiClientError(`AI gateway: ${e.error}`, 'gateway')
        onEvent(e as AiChatStreamEvent)
      }
      if (done) break
    }
    throw new AiClientError('AI gateway stream ended without a result', 'gateway')
  } finally {
    clearTimeout(t)
    signal?.removeEventListener('abort', onAbort)
  }
}

let providersCache: {
  at: number
  text: { name: string; configured: boolean; keyFallback?: boolean }[]
  defaults: string[]
} | null = null

/** The text provider the next chat will most likely run on ('anthropic' or 'razer'). */
export async function activeTextProvider(cacheNamespace?: string): Promise<'anthropic' | 'razer'> {
  try {
    if (!providersCache || Date.now() - providersCache.at > 60_000) {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), GATEWAY_CONNECT_TIMEOUT_MS)
      try {
        const r = await resilientFetch('ai-gateway:providers', `${GATEWAY_URL}/v1/providers`, { headers: aiGatewayHeaders(), signal: ctrl.signal }, { signalIsTimeout: true })
        const d = await r.json()
        providersCache = { at: Date.now(), text: d.text ?? [], defaults: d.defaults?.text ?? [] }
      } finally {
        clearTimeout(t)
      }
    }
    const ctx = await gatewayContext(cacheNamespace)
    const order = ctx.providers?.length ? ctx.providers : providersCache.defaults
    // Claude serves this store only with its workload identity, or via the gateway's dev key.
    const usable = (p: string) =>
      providersCache!.text.some(
        t => t.name === p && t.configured && (p !== 'anthropic' || !!ctx.anthropicIdentity || !!t.keyFallback)
      )
    return order.find(usable) === 'anthropic' ? 'anthropic' : 'razer'
  } catch {
    return 'razer'
  }
}

/** Fire-and-forget: record and charge for a completed chat call. Text charging runs AFTER the
 *  call because the token counts are only known then; a shortfall still returns the result and
 *  logs the row with status 'unpaid'. Opt out with `billing: false`. */
async function logChatUsage(req: AiChatRequest, res: AiChatResponse): Promise<void> {
  const { recordUsage } = await import('@/lib/ai/billing')
  const costInr = Number(res.usage?.costInr ?? 0)
  try {
    await recordUsage({
      feature: req.feature ?? 'text',
      capability: 'text',
      provider: res.provider || 'ollama',
      model: res.model || '',
      units: chatUnits(req, res),
      costInr,
      latencyMs: res.latencyMs,
      cache: res.cache ?? null,
    })
  } catch (err) {
    // AiWalletError already left an 'unpaid' row; the call succeeded, so swallow.
    const { AiWalletError } = await import('@/lib/ai/billing')
    if (!(err instanceof AiWalletError)) throw err
    console.warn('[ai-client] text call succeeded but wallet could not pay; usage marked unpaid')
  }
}

function chatUnits(req: Pick<AiChatRequest, 'messages'>, res: Pick<AiChatResponse, 'usage' | 'cache' | 'content'>) {
  const { billedIn, ct } = chatBillableTokens(req, res)
  return [
    { type: 'token_1k_in' as const, qty: billedIn / 1000 },
    { type: 'token_1k_out' as const, qty: ct / 1000 },
  ]
}

/** The payer's wallet debit for a chat response (what logChatUsage charges, rounded like the ledger); 0 when unbilled. */
export async function chatPriceInr(req: AiChatRequest, res: AiChatResponse): Promise<number> {
  if (req.billing === false) return 0
  const { aiChargeInr } = await import('@/lib/ai/billing')
  const price = await aiChargeInr('text', res.provider || 'ollama', res.model || '', chatUnits(req, res), Number(res.usage?.costInr ?? 0))
  return Math.round(price * 100) / 100
}

const estTokens = (text: string) => Math.ceil(text.length / 4)

/** Tokens a chat is billed for. A gateway cache hit reports zero usage, so it is billed for the tokens the
 *  answer would have cost (~4 characters a token), at the answering model's price: a store pays per answer
 *  served, whether or not the platform's cache produced it (cost_inr stays the real cost, 0). */
export function chatBillableTokens(req: Pick<AiChatRequest, 'messages'>, res: Pick<AiChatResponse, 'usage' | 'cache' | 'content'>): { billedIn: number; ct: number } {
  const pt = Number(res.usage?.promptTokens ?? 0)
  const ct = Number(res.usage?.completionTokens ?? 0)
  if (res.cache && !pt && !ct) {
    return { billedIn: estTokens(req.messages.map(m => m.content || '').join('\n')), ct: estTokens(res.content || '') }
  }
  // Claude prompts bill cache-weighted (reads/writes scaled to the input price).
  return { billedIn: Number(res.usage?.billedPromptTokens ?? pt), ct }
}

export interface AiEmbedResult {
  vectors: number[][]
  /** Model that produced the vectors ('nomic-embed-text', 'text-embedding-3-small@768', ...). */
  model: string
  provider: string
}

/** Embeddings via the gateway, with the model and provider that produced them. The store's
 *  embeddings provider (Settings → Providers) and its model are sent along. */
export async function aiEmbedWithModel(
  input: string | string[],
  model?: string,
  opts: { feature?: string; billing?: boolean } = {}
): Promise<AiEmbedResult> {
  let usedModel = model || ''
  let usedProvider = ''
  const started = Date.now()
  if (opts.billing !== false) {
    const chars = (Array.isArray(input) ? input : [input]).reduce((n, t) => n + String(t).length, 0)
    await walletGate('embed', [{ type: 'token_1k_in', qty: Math.ceil(chars / 4) / 1000 }])
  }
  const routing = await routingFor(undefined)
  const provider = routing.embed
  const embedModel = provider ? routing.models?.embed?.[provider] : undefined
  const r = await gatewayPost('/v1/embed', { input, model: embedModel ?? model, ...(provider ? { provider } : {}) }, 'embed ', false)
  const usage: AiChatResponse['usage'] = r.usage
  const out = r.embeddings as number[][]
  usedModel = r.model || usedModel
  usedProvider = r.provider || provider || ''
  meterAiCost(usage?.costInr)
  if (opts.billing !== false) {
    void (async () => {
      const { recordUsage, AiWalletError } = await import('@/lib/ai/billing')
      await recordUsage({
        feature: opts.feature ?? 'embed',
        capability: 'embed',
        provider: usedProvider === 'azure' ? 'azure' : 'ollama',
        model: usedModel,
        units: [{ type: 'token_1k_in', qty: Number(usage?.promptTokens ?? 0) / 1000 }],
        costInr: Number(usage?.costInr ?? 0),
        latencyMs: Date.now() - started,
      }).catch(err => {
        if (!(err instanceof AiWalletError)) throw err
      })
    })().catch(err => console.warn('[ai-client] embed usage log failed:', (err as Error).message))
  }
  return {
    vectors: out,
    model: usedModel || (usedProvider === 'azure' ? 'text-embedding-3-small@768' : 'nomic-embed-text'),
    provider: usedProvider || 'razer',
  }
}

/** Embeddings via the gateway (used by RAG). Returns one vector per input. */
export async function aiEmbed(
  input: string | string[],
  model?: string,
  opts: { feature?: string; billing?: boolean } = {}
): Promise<number[][]> {
  return (await aiEmbedWithModel(input, model, opts)).vectors
}

export interface AiTranscribeResult {
  text: string
  language: string
  durationSeconds: number
  provider: string
  model: string
}

export interface AiSpeakResult {
  audio: Buffer
  mimeType: string
  provider: string
  model: string
}

async function logAudioUsage(
  feature: string,
  r: { provider: string; model: string; usage?: AiChatUsage },
  unit: { type: 'audio_minute' | 'tts_1k_chars'; qty: number },
  latencyMs: number
): Promise<void> {
  try {
    const { recordUsage, AiWalletError } = await import('@/lib/ai/billing')
    await recordUsage({
      feature,
      capability: 'audio',
      provider: r.provider,
      model: r.model || '',
      units: [unit],
      costInr: Number(r.usage?.costInr ?? 0),
      latencyMs,
    }).catch(err => {
      if (!(err instanceof AiWalletError)) throw err
    })
  } catch (err) {
    console.warn('[ai-client] audio usage log failed:', (err as Error).message)
  }
}

/** Speech to text through the gateway (`/v1/audio/transcribe`), in the store's speech order. Metered under
 *  capability 'audio' by the minute. Throws when the gateway or every provider fails. */
export async function aiTranscribe(opts: {
  audio: Buffer
  mimeType: string
  language?: string
  feature: string
  billing?: boolean
  cacheNamespace?: string
}): Promise<AiTranscribeResult> {
  const started = Date.now()
  // ~16 kB of audio a second is a safe over-estimate for compressed speech.
  if (opts.billing !== false) await walletGate('audio', [{ type: 'audio_minute', qty: Math.max(1, opts.audio.length / (16_000 * 60)) }])
  const routing = await routingFor(opts.cacheNamespace)
  const r = await gatewayPost(
    '/v1/audio/transcribe',
    {
      audioBase64: opts.audio.toString('base64'),
      mimeType: opts.mimeType,
      ...(opts.language ? { language: opts.language } : {}),
      ...(routing.stt?.length ? { providers: routing.stt } : {}),
      ...(routing.models?.stt ? { models: routing.models.stt } : {}),
    },
    'transcribe ',
    true
  )
  const res: AiTranscribeResult = {
    text: String(r.text ?? ''),
    language: String(r.language ?? opts.language ?? ''),
    durationSeconds: Number(r.durationSeconds ?? 0),
    provider: String(r.provider ?? ''),
    model: String(r.model ?? ''),
  }
  meterAiCost(r.usage?.costInr)
  if (opts.billing !== false) {
    void logAudioUsage(opts.feature, { ...res, usage: r.usage }, { type: 'audio_minute', qty: res.durationSeconds / 60 }, Date.now() - started)
  }
  return res
}

/** Text to speech through the gateway (`/v1/audio/speak`), in the store's speech order. Metered under
 *  capability 'audio' per 1k characters. Throws when the gateway or every provider fails. */
export async function aiSpeak(opts: {
  text: string
  language: string
  voice?: string
  format?: 'mp3' | 'wav' | 'ogg'
  feature: string
  billing?: boolean
  cacheNamespace?: string
}): Promise<AiSpeakResult> {
  const started = Date.now()
  if (opts.billing !== false) await walletGate('audio', [{ type: 'tts_1k_chars', qty: opts.text.length / 1000 }])
  const routing = await routingFor(opts.cacheNamespace)
  const r = await gatewayPost(
    '/v1/audio/speak',
    {
      text: opts.text,
      language: opts.language,
      ...(opts.voice ? { voice: opts.voice } : {}),
      ...(opts.format ? { format: opts.format } : {}),
      ...(routing.tts?.length ? { providers: routing.tts } : {}),
      ...(routing.models?.tts ? { models: routing.models.tts } : {}),
    },
    'speak ',
    true
  )
  if (typeof r.audioBase64 !== 'string') throw new AiClientError('AI gateway speak returned no audio', 'gateway')
  const res: AiSpeakResult = {
    audio: Buffer.from(r.audioBase64, 'base64'),
    mimeType: String(r.mimeType ?? 'audio/mpeg'),
    provider: String(r.provider ?? ''),
    model: String(r.model ?? ''),
  }
  meterAiCost(r.usage?.costInr)
  if (opts.billing !== false) {
    const chars = Number(r.characters ?? opts.text.length)
    void logAudioUsage(opts.feature, { ...res, usage: r.usage }, { type: 'tts_1k_chars', qty: chars / 1000 }, Date.now() - started)
  }
  return res
}

export interface AiVisionResult {
  ok: boolean
  text: string
  model: string
  pages?: number
  error?: string
  hint?: string
  provider?: string
  usage?: AiChatUsage
  /** True when the gateway answered with a later provider in the order. */
  fallbackUsed?: boolean
}

export interface AiOcrResult {
  ok: boolean
  text: string
  lines?: { text: string; score?: number }[]
  meanScore?: number | null
  pages?: number
  error?: string
}

/** Text read by the gateway's PaddleOCR (`/v1/ocr`), with no model in between: an image or a PDF as base64 (no
 *  data: prefix). Never throws; `ok: false` when PaddleOCR is down or the gateway predates the route.
 *  With `feature`, the read is billed to the store as one vision call (an empty wallet reads as not ok). */
export async function aiOcr(data: string, mimeType: string, opts: { feature?: string } = {}): Promise<AiOcrResult> {
  const started = Date.now()
  try {
    if (opts.feature) await walletGate('vision', [{ type: 'call', qty: 1 }])
    const r = (await gatewayPost('/v1/ocr', { data, mime_type: mimeType }, 'ocr ', true)) as AiOcrResult
    if (opts.feature && r?.ok) void logVisionUsage({ ok: true, text: '', model: 'paddleocr', provider: 'ollama' }, opts.feature, Date.now() - started)
    return r?.ok && typeof r.text === 'string' ? r : { ok: false, text: '', error: r?.error || 'OCR returned nothing' }
  } catch (err) {
    return { ok: false, text: '', error: err instanceof Error ? err.message : 'OCR request failed' }
  }
}

/** The gateway's machine translation model is down or not set up: try later, nothing is wrong with the text. */
export class AiTranslateUnavailable extends AiClientError {
  constructor(message: string) {
    super(message, 'gateway')
    this.name = 'AiTranslateUnavailable'
  }
}

export interface AiTranslateResult {
  translations: string[]
  model: string
}

/** Machine translation by the gateway's own model (`/v1/translate`): free to the store, so nothing is metered. */
export async function aiTranslate(req: { source: string; target: string; segments: string[]; keep?: string[] }): Promise<AiTranslateResult> {
  let r: AiTranslateResult
  try {
    r = (await gatewayPost('/v1/translate', req, 'translate ', true)) as AiTranslateResult
  } catch (err) {
    // 404: a gateway deployed before the route.
    const message = err instanceof Error ? err.message : String(err)
    if ((err instanceof GatewayFailure && err.retryable) || /HTTP 404/.test(message)) throw new AiTranslateUnavailable(message)
    throw err
  }
  if (!Array.isArray(r?.translations) || r.translations.length !== req.segments.length) {
    throw new AiClientError('AI gateway translate returned a different number of segments', 'gateway')
  }
  return r
}

/** Romanised text written in `lang`'s own script by the gateway's transliterator (`/v1/transliterate`, IndicXlit): free,
 *  nothing metered. Throws AiTranslateUnavailable when it is not deployed or down. */
export async function aiTransliterate(req: { lang: string; segments: string[] }): Promise<{ transliterations: string[]; model: string }> {
  let r: { transliterations: string[]; model: string }
  try {
    r = (await gatewayPost('/v1/transliterate', req, 'transliterate ', true)) as typeof r
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if ((err instanceof GatewayFailure && err.retryable) || /HTTP 40[04]|HTTP 501/.test(message)) throw new AiTranslateUnavailable(message)
    throw err
  }
  if (!Array.isArray(r?.transliterations) || r.transliterations.length !== req.segments.length) {
    throw new AiClientError('AI gateway transliterate returned a different number of segments', 'gateway')
  }
  return r
}

/** Vision/OCR via the gateway. `images` are base64 (no data: prefix). Never throws. Usage is
 *  recorded under capability 'vision' (Claude by tokens, OCR/Ollama per call). */
export async function aiVision(
  images: string[],
  prompt: string,
  model?: string,
  opts: { feature?: string; billing?: boolean; cacheNamespace?: string } = {}
): Promise<AiVisionResult> {
  const started = Date.now()
  let r: AiVisionResult
  try {
    if (opts.billing !== false) await walletGate('vision', [{ type: 'token_1k_in', qty: 4 }, { type: 'token_1k_out', qty: 1 }, { type: 'call', qty: 1 }])
    const ctx = await gatewayContext(opts.cacheNamespace)
    r = (await gatewayPost('/v1/vision', { images, prompt, model, ...ctx }, 'vision ', false)) as AiVisionResult
  } catch (err) {
    return {
      ok: false,
      text: '',
      model: model || '',
      error: err instanceof Error ? err.message : 'vision request failed',
    }
  }
  if (r.ok) meterAiCost(r.usage?.costInr)
  if (r.ok && opts.billing !== false) void logVisionUsage(r, opts.feature ?? 'vision', Date.now() - started)
  return r
}

async function logVisionUsage(r: AiVisionResult, feature: string, latencyMs: number): Promise<void> {
  try {
    const { recordUsage, AiWalletError } = await import('@/lib/ai/billing')
    // Claude and Azure report tokens; the Razer box (priced as ollama) is one call.
    const tokens = r.provider === 'anthropic' || r.provider === 'azure'
    const units = tokens
      ? [
          { type: 'token_1k_in' as const, qty: Number(r.usage?.billedPromptTokens ?? r.usage?.promptTokens ?? 0) / 1000 },
          { type: 'token_1k_out' as const, qty: Number(r.usage?.completionTokens ?? 0) / 1000 },
        ]
      : [{ type: 'call' as const, qty: 1 }]
    await recordUsage({
      feature,
      capability: 'vision',
      provider: tokens ? r.provider! : 'ollama',
      model: r.model || '',
      units,
      costInr: Number(r.usage?.costInr ?? 0),
      latencyMs,
    }).catch(err => {
      if (!(err instanceof AiWalletError)) throw err
    })
  } catch (err) {
    console.warn('[ai-client] vision usage log failed:', (err as Error).message)
  }
}
