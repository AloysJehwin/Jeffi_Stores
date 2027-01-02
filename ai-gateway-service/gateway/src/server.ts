import { createServer } from 'node:http'
import IORedis from 'ioredis'
import pg from 'pg'
import { CONFIG, RAZER_MODEL, RETIRED_MODEL_VARS, claudeModelFor } from './config'
import { authorized } from './auth'
import { ollamaCapabilities, ollamaChat, ollamaEmbed, ollamaInstalledModels, ollamaPool } from './providers/ollama'
import { startUsdInrRefresh } from './fx'
import { plainChat } from './providers/plain'
import { anthropicAvailable, anthropicChat, anthropicConfigured, anthropicModels, anthropicVision } from './providers/anthropic'
import { runVision, runOcr, parseOcrRequest, OcrError, OCR_MAX_BASE64, OCR_MODEL, ocrStatus, startOcrProbe, ocrProbe, type OcrHealth } from './providers/paddleocr'
import { parseTranslateRequest, runTranslate, translateProbe, TranslateError, TRANSLATE_MAX_CHARS } from './providers/mt'
import { parseTransliterateRequest, runTransliterate } from './providers/xlit'
import { AZURE_EMBED_MODEL_ID, azureProvider } from './providers/azure'
import { sarvamProvider } from './providers/sarvam'
import { BackendProbe, RazerHealthMonitor, guardedMedia, httpCheck, poolSource } from './razer-health'
import {
  AUDIO_MAX_BASE64, STT_PROVIDER_ORDER, TTS_PROVIDER_ORDER, handleSpeak, handleTranscribe, sttOrder, ttsOrder, type SttRouterDeps, type TtsRouterDeps,
} from './audio'
import { embedDefault, handleEmbed, type EmbedDeps } from './embed'
import { InstalledModels, modelSource, options, parseModels, razerModels, razerRefusal, withRegistry, type ModelList } from './models'
import { registry } from './registry'
import { activeProviders, pinned, resolvePin, type ChoiceDeps, type PinCap } from './choice'
import type { RegistryCapability } from './providers/registry/types'
import { LIVE_PROVIDER_ORDER, liveModels, liveOrder, upstreamUrl } from './live/google'
import { DEFAULT_LIVE_LIMITS, LiveSession, type LiveLimits } from './live/session'
import { accept, connect, refuse } from './ws/handshake'
import { ChatSession, SessionHub } from './ws/chat'
import { handleEnrich, rejectEnrichment, type EnrichDeps } from './enrich'
import { CodedHttpError } from './errors'
import { customImageProviders, customSttProviders, customTtsProviders } from './registry-wrap'
import { handleRegistryReload, handleRegistryTest, registryReport, type RegistryHttpDeps } from './registry-http'
import { providersReport } from './providers-report'
import { runJob, startWorker, queueHealth, pendingWaiters, closeQueue, type JobData } from './queue'
import { redacted, shutdownOnSignals, state as lifecycle } from './lifecycle'
import { policyFor } from './cache/policy'
import { cacheKey, kvGet, kvSet } from './cache/kv'
import { semanticKey, semanticGet, semanticSet, type CacheEmbedder } from './cache/semantic'
import { tokenUsage } from './pricing'
import { createFileStore } from './files'
import { createVideoJobStore } from './video-jobs'
import { sdWebuiProvider } from './providers/sd-webui'
import { googleProvider } from './providers/google'
import { replicateProvider } from './providers/replicate'
import { pexelsProvider } from './providers/pexels'
import { pixabayProvider } from './providers/pixabay'
import { handleStockSearch, handleStockTest, stockOrder, type StockDeps } from './stock'
import {
  handleImageGenerate, handleVideoStart, readVideoJob, advanceVideoJob, readImageCache, IMAGE_PROVIDER_ORDER, VIDEO_PROVIDER_ORDER,
  parseImageRequest, imageOrder, videoOrder, textOrder, textRoute, chatRoute, visionRoute,
  ValidationError, UpstreamError, NotConfiguredError, TRANSPARENT_NEEDS_REPLICATE,
  type ImageRouterDeps, type VideoRouterDeps,
} from './media'
import type {
  AiChatRequest, AiChatResponse, AiChatStreamEvent, EmbedRequest, EmbedResponse, VisionRequest, VisionResponse,
  ImageGenerateRequest, ImageGenerateResponse, ProvidersResponse, OcrResponse, OcrErrorResponse, TextProviderName,
} from '../../sdk/types'

const redis = new IORedis(CONFIG.redisUrl, { maxRetriesPerRequest: 3 })
const pgPool = CONFIG.pgUrl ? new pg.Pool({ connectionString: CONFIG.pgUrl, max: 3 }) : null

// Razer (LLM service) circuit breaker: Ollama via its pool, SD, PaddleOCR and translation via probes.
const sdProbe = new BackendProbe('sd', httpCheck(`${CONFIG.sdWebuiUrl}${CONFIG.sdHealthPath}`, CONFIG.sdHealthTimeoutMs), {
  configured: !!CONFIG.sdWebuiUrl,
  intervalMs: CONFIG.razerProbeIntervalMs,
  failures: CONFIG.razerBreakerFailures,
})
const razer = new RazerHealthMonitor({ ollama: poolSource(ollamaPool), sd: sdProbe, paddleocr: ocrProbe, translate: translateProbe })

// Model lists per provider and capability: requests' `models` are checked against them, /v1/providers reports them.
const ollamaModels = new InstalledModels(ollamaInstalledModels, CONFIG.ollamaProbeIntervalMs * 4)
// What RAZER_MODEL can do (same stale-refresh cache): a tool call it cannot make is refused before it is queued.
const razerCaps = new InstalledModels(() => ollamaCapabilities(RAZER_MODEL), CONFIG.ollamaProbeIntervalMs * 4)
const models = withRegistry(modelSource({
  anthropic: anthropicModels,
  razer: razerModels(() => ollamaModels.list()),
  azure: cap => azureProvider.models(cap),
  google: cap => googleProvider.models(cap),
  replicate: cap => replicateProvider.models(cap),
  sarvam: cap => sarvamProvider.models(cap),
}), registry)

// Media: Redis-backed so any replica can serve a file or advance a job another replica started.
const files = createFileStore(redis)
const codedImage = { razer: guardedMedia(sdWebuiProvider, sdProbe), google: googleProvider, replicate: replicateProvider, azure: azureProvider.asImageProvider() }
const imageDeps: ImageRouterDeps = {
  get providers() { return { ...codedImage, ...customImageProviders() } },
  order: () => imageOrder(CONFIG.imageProviders).order,
  files,
  redis,
  fileBaseUrl: CONFIG.publicUrl,
  ttlSec: CONFIG.imageCacheTtlSeconds,
  cutout: replicateProvider,
  available: name => name !== 'razer' || razer.up('image'),
  models,
}
const azureAudio = azureProvider.asAudioProvider()
const sttDeps: SttRouterDeps = {
  get providers() { return { sarvam: sarvamProvider, azure: azureAudio, ...customSttProviders() } },
  order: () => sttOrder(CONFIG.sttProviders).order, models,
}
const ttsDeps: TtsRouterDeps = {
  get providers() { return { sarvam: sarvamProvider, azure: azureAudio, ...customTtsProviders() } },
  order: () => ttsOrder(CONFIG.ttsProviders).order, models,
}
const embedDeps: EmbedDeps = {
  get defaultProvider() { return embedDefault(process.env.AI_EMBED_PROVIDER).provider },
  razer: {
    available: () => razer.up('embed'),
    reason: () => ollamaPool.status().reason || 'Ollama is not reachable',
    embed: (input, model) => runJob<EmbedResponse>({ kind: 'embed', payload: { input, model } }),
  },
  azure: azureProvider,
  models,
}
const videoDeps: VideoRouterDeps = {
  providers: { google: googleProvider, replicate: replicateProvider, azure: azureProvider.asVideoProvider() },
  order: () => videoOrder(CONFIG.videoProviders).order,
  jobs: createVideoJobStore(redis),
  files,
  fileBaseUrl: CONFIG.publicUrl,
  models,
}
const stockDeps: StockDeps = {
  providers: { pexels: pexelsProvider, pixabay: pixabayProvider },
  order: () => stockOrder(CONFIG.stockProviders).order,
  redis,
}

// ── Chosen provider and model (choice.ts): what each capability may be pinned to, and whether it can serve now ──
const TEXT_CODED = ['anthropic', 'razer', 'azure']
const TRANSLATE_MODEL = 'indictrans2'
const CODED: Record<PinCap, readonly string[]> = {
  text: TEXT_CODED, enrich: TEXT_CODED, vision: TEXT_CODED, embed: ['razer', 'azure'], image: IMAGE_PROVIDER_ORDER,
  video: VIDEO_PROVIDER_ORDER, stt: STT_PROVIDER_ORDER, tts: TTS_PROVIDER_ORDER, translate: ['razer'], live: LIVE_PROVIDER_ORDER,
}
const REG_CAP: Partial<Record<PinCap, RegistryCapability>> = {
  text: 'text', enrich: 'enrich', vision: 'vision', embed: 'embed', image: 'image', video: 'video', stt: 'stt', tts: 'tts',
}
const LABELS: Record<string, string> = {
  anthropic: 'Anthropic', razer: 'Razer (self-hosted)', azure: 'Azure OpenAI', google: 'Google', replicate: 'Replicate', sarvam: 'Sarvam',
}
function baseOrder(cap: PinCap): string[] {
  switch (cap) {
    case 'text': case 'enrich': case 'vision': return textOrder().order
    case 'image': return imageOrder(CONFIG.imageProviders).order
    case 'video': return videoOrder(CONFIG.videoProviders).order
    case 'stt': return sttOrder(CONFIG.sttProviders).order
    case 'tts': return ttsOrder(CONFIG.ttsProviders).order
    case 'embed': return [embedDefault(process.env.AI_EMBED_PROVIDER).provider]
    case 'live': return liveOrder()
    default: return ['razer']
  }
}
function textReady(p: string, req?: AiChatRequest): boolean {
  return p === 'anthropic' ? (req ? anthropicAvailable(req) : anthropicConfigured()) : p === 'azure' ? azureProvider.chatConfigured() : p === 'razer' ? razer.up('text') : false
}
const choiceDeps: ChoiceDeps & { ready(p: string, cap: PinCap, req?: AiChatRequest): boolean } = {
  order(cap) {
    const rc = REG_CAP[cap]
    return [...new Set([...baseOrder(cap), ...CODED[cap], ...(rc ? registry.customFor(rc).map(c => c.slug) : [])])]
  },
  serves(p, cap) {
    if (registry.isDisabled(p)) return false
    const rc = REG_CAP[cap]
    return CODED[cap].includes(p) || (!!rc && registry.customServes(p, rc))
  },
  ready(p: string, cap: PinCap, req?: AiChatRequest) {
    if (registry.isDisabled(p)) return false
    const custom = registry.custom(p)
    switch (cap) {
      case 'text': return custom ? registry.customServes(p, 'text') : textReady(p, req)
      case 'enrich': return custom ? registry.customServes(p, 'enrich') : textReady(p, req)
      case 'vision': return custom ? registry.customServes(p, 'vision') : p === 'razer' ? razer.up('vision') || razer.up('ocr') : textReady(p, req)
      case 'embed': return custom ? !!custom.embed && custom.configured() : p === 'azure' ? azureProvider.embedConfigured() : p === 'razer' && razer.up('embed')
      case 'image': return !!imageDeps.providers[p]?.configured() && (imageDeps.available?.(p) ?? true)
      case 'video': return !!videoDeps.providers[p]?.configured()
      case 'stt': return !!sttDeps.providers[p]?.transcribeConfigured()
      case 'tts': return !!ttsDeps.providers[p]?.speakConfigured()
      case 'translate': return p === 'razer' && razer.up('translate')
      case 'live': return p === 'google' && googleProvider.configured()
    }
  },
  models(p, cap): ModelList | null {
    if (cap === 'live') return liveModels(p)
    if (cap === 'translate') return p === 'razer' ? { models: options([TRANSLATE_MODEL], TRANSLATE_MODEL) } : null
    if ((cap === 'vision' || cap === 'enrich') && registry.custom(p)) {
      const list = registry.customModels(p, cap)
      return list.length ? { models: list } : null
    }
    return models(p, cap === 'vision' || cap === 'enrich' ? 'text' : cap)
  },
  priced: (p, m) => registry.priced(p, m),
  label: p => registry.entry(p)?.label || LABELS[p] || p,
}

/** The request rewritten for its chosen provider and model, or as it came when it names neither. */
function withPin<T extends object>(cap: PinCap, body: T): T {
  const b = (body && typeof body === 'object' ? body : {}) as T & { provider?: unknown; model?: unknown }
  const pin = resolvePin(cap, b, { ...choiceDeps, ready: (p, c) => choiceDeps.ready(p, c, cap === 'text' || cap === 'enrich' ? b as unknown as AiChatRequest : undefined) })
  if (!pin) return b
  const out = pinned(b, pin) as T & { model?: unknown }
  // `model` is the choice, carried in `models`; on embed and vision it is the request's own field.
  if (cap !== 'embed' && cap !== 'vision') delete out.model
  if (cap === 'embed') return { ...out, provider: pin.provider, model: pin.model }
  if (cap === 'vision') return pin.provider === 'razer' ? { ...out, model: pin.model } : { ...out, model: undefined }
  return out
}

// ── Model work (runs inside the queue worker) ────────────────────────────────
async function processJob(data: JobData): Promise<unknown> {
  if (data.kind === 'chat') {
    return ollamaChat(data.payload as AiChatRequest)
  }
  if (data.kind === 'embed') {
    const { input, model } = data.payload as EmbedRequest
    const arr = Array.isArray(input) ? input : [input]
    const m = model || CONFIG.embedModel
    const r = await ollamaEmbed(arr, m)
    const out: EmbedResponse = {
      embeddings: r.embeddings, model: m, provider: 'razer', dimensions: r.embeddings[0]?.length ?? 768,
      usage: tokenUsage('ollama', m, r.promptTokens, 0),
    }
    return out
  }
  if (data.kind === 'image') {
    try {
      return await handleImageGenerate(data.payload as ImageGenerateRequest, imageDeps)
    } catch (err) {
      // The queue keeps only the message, so carry each provider's reason in it.
      if (err instanceof UpstreamError && err.tried.length) {
        throw new Error(`${err.message}: ${err.tried.map(t => `${t.provider}: ${t.error}`.slice(0, 300)).join('; ')}`)
      }
      throw err
    }
  }
  if (data.kind === 'vision') {
    const { images, prompt } = data.payload as VisionRequest
    return runVision(images, prompt)
  }
  throw new Error(`unknown job kind: ${(data as any).kind}`)
}

const worker = startWorker(processJob)
ollamaPool.start()
void ollamaModels.refresh()
void razerCaps.refresh()
const staleVars = RETIRED_MODEL_VARS.filter(v => process.env[v])
if (staleVars.length) console.warn(`[ai-gateway] ${staleVars.join(', ')} no longer read: razer runs ${RAZER_MODEL}`)
startOcrProbe()
translateProbe.start()
sdProbe.start()
startUsdInrRefresh()

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

// Fail fast (503) when the last probe found no Ollama, instead of queueing work that will only
// exhaust its retries; the app falls back to direct Ollama on 5xx.
function assertOllamaUp(): void {
  if (ollamaPool.knownDown()) throw new HttpError(503, ollamaPool.status().reason || 'Ollama is not reachable')
}

/** Truthful dependency check (cached ~probe interval). */
async function readiness(): Promise<{ ok: boolean; reason?: string; queue: boolean; ollama: Awaited<ReturnType<typeof ollamaPool.health>>; ocr: OcrHealth; razer: ReturnType<typeof razer.report> }> {
  const [queue, ollama] = await Promise.all([queueHealth(), ollamaPool.health()])
  // With Claude or Azure chat configured, chat survives an Ollama outage, so Ollama alone does not fail readiness.
  const cloudText = anthropicConfigured() || azureProvider.chatConfigured()
  const reasons = [!queue && 'redis queue unreachable', !ollama.ok && !cloudText && (ollama.reason || 'Ollama unreachable')].filter(Boolean)
  // PaddleOCR, SD and translation are reported, never fail readiness: their breakers route around them.
  return { ok: reasons.length === 0, reason: reasons.join('; ') || undefined, queue, ollama, ocr: ocrStatus(), razer: razer.report() }
}

// ── Chat: providers in route order; each answer goes through the two-tier cache ──────────────
type Emit = (e: AiChatStreamEvent) => void

// `opts.route` (enrichment): providers in order with their registry models already on the request, served as 'enrich'.
async function handleChat(raw: AiChatRequest, emit?: Emit, signal?: AbortSignal, opts: { route?: TextProviderName[]; cap?: 'text' | 'enrich' } = {}): Promise<AiChatResponse> {
  const cap = opts.cap ?? 'text'
  const req: AiChatRequest = opts.route ? raw : { ...raw, models: parseModels(raw.models, 'text', models) }
  const ready = (p: TextProviderName) => (p === 'anthropic' ? anthropicAvailable(req) : p === 'azure' ? azureProvider.chatConfigured() : p === 'razer' ? true : registry.customServes(p, cap))
  const route = chatRoute(opts.route ?? textRoute(req), ready, razer.up('text'))
  if (!route.length) throw new NotConfiguredError('no text provider in the requested order is available')
  const failures: string[] = []
  for (const provider of route) {
    const isLast = provider === route[route.length - 1]
    let emitted = false
    const tracked: Emit | undefined = emit && (e => { emitted = true; emit(e) })
    try {
      const r = provider === 'anthropic' ? await chatAnthropic(req, tracked, signal)
        : provider === 'azure' ? await chatAzure(req, tracked, signal)
          : provider === 'razer' ? await chatRazer(req, tracked)
            : await chatCustom(provider, req, tracked, signal, cap)
      return failures.length ? { ...r, fallbackUsed: true } : r
    } catch (err) {
      // Partial output already reached the client, or nothing left to try: surface the error.
      if (emitted || isLast || signal?.aborted) throw err
      const msg = err instanceof Error ? err.message : String(err)
      failures.push(`${provider}: ${msg}`)
      console.warn(`[ai-gateway] text provider ${provider} failed, trying next: ${msg.slice(0, 300)}`)
    }
  }
  throw new UpstreamError('all text providers failed', failures.map(f => ({ provider: f.split(':')[0], error: f })))
}

// The semantic cache embeds with the gateway's embeddings provider (AI_EMBED_PROVIDER: razer = RAG_EMBED_MODEL, or azure).
const cacheEmbedder: CacheEmbedder = CONFIG.embedProvider === 'azure'
  ? { id: AZURE_EMBED_MODEL_ID, embed: t => azureProvider.embed([t]).then(r => r.embeddings[0]) }
  : { id: CONFIG.embedModel, embed: t => ollamaEmbed([t]).then(r => r.embeddings[0]) }

async function cached(req: AiChatRequest, model: string, provider: AiChatResponse['provider'], start: number): Promise<AiChatResponse | null> {
  const policy = policyFor(req)
  if (policy.kv) {
    const hit = await kvGet(redis, cacheKey(req, model))
    if (hit) return { content: hit.content, provider, model: hit.model, latencyMs: Date.now() - start, fallbackUsed: false, cache: 'kv', usage: FREE }
  }
  const sem = policy.semantic ? semanticKey(req, model, cacheEmbedder.id) : null
  if (sem && pgPool) {
    const hit = await semanticGet(pgPool, sem, policy.similarity, cacheEmbedder)
    if (hit) return { content: hit, provider, model, latencyMs: Date.now() - start, fallbackUsed: false, cache: 'semantic', usage: FREE }
  }
  return null
}

async function remember(req: AiChatRequest, model: string, content: string): Promise<void> {
  const policy = policyFor(req)
  if (policy.kv) await kvSet(redis, cacheKey(req, model), { content, model }, policy.ttlSeconds)
  const sem = policy.semantic ? semanticKey(req, model, cacheEmbedder.id) : null
  if (sem && pgPool) await semanticSet(pgPool, sem, content, cacheEmbedder)
}

async function chatAnthropic(req: AiChatRequest, emit?: Emit, signal?: AbortSignal): Promise<AiChatResponse> {
  const start = Date.now()
  const { model } = claudeModelFor(req)
  const hit = await cached(req, model, 'anthropic', start)
  if (hit) { emit?.({ type: 'text', text: hit.content }); return hit }
  const r = await anthropicChat(req, emit, signal)
  // Only plain, complete text answers are cached (never tool calls).
  if (!r.toolCalls?.length && r.content && r.stopReason === 'end_turn') await remember(req, model, r.content)
  return {
    content: r.content, toolCalls: r.toolCalls, provider: 'anthropic', model: r.model, latencyMs: Date.now() - start,
    fallbackUsed: false, cache: null, usage: r.usage, providerState: r.providerState, stopReason: r.stopReason,
  }
}

async function chatAzure(asked: AiChatRequest, emit?: Emit, signal?: AbortSignal): Promise<AiChatResponse> {
  const req = plainChat(asked)
  const start = Date.now()
  const model = azureProvider.chatModel(req.models?.azure)
  const hit = await cached(req, model, 'azure', start)
  if (hit) { emit?.({ type: 'text', text: hit.content }); return hit }
  const r = await azureProvider.chat(req, emit, signal)
  if (!r.toolCalls?.length && r.content && r.stopReason === 'end_turn') await remember(req, model, r.content)
  return {
    content: r.content, toolCalls: r.toolCalls, provider: 'azure', model: r.model, latencyMs: Date.now() - start,
    fallbackUsed: false, cache: null, usage: r.usage, stopReason: r.stopReason,
  }
}

// A custom provider from the registry: its adapter answers, with the same two-tier cache (keyed by slug and model).
async function chatCustom(slug: string, asked: AiChatRequest, emit?: Emit, signal?: AbortSignal, cap: 'text' | 'enrich' = 'text'): Promise<AiChatResponse> {
  const req = plainChat(asked)
  const start = Date.now()
  const cp = registry.custom(slug)
  const model = registry.pickModel(slug, cap, req.models?.[slug])
  if (!cp?.chat || !model) throw new NotConfiguredError(`text provider ${slug} is not configured`)
  const keyed = `${slug}:${model}`
  const hit = await cached(req, keyed, slug, start)
  if (hit) { emit?.({ type: 'text', text: hit.content }); return { ...hit, model } }
  const r = await cp.chat(req, model, emit, signal)
  if (!r.toolCalls?.length && r.content && r.stopReason === 'end_turn') await remember(req, keyed, r.content)
  return {
    content: r.content, toolCalls: r.toolCalls, provider: slug, model: r.model, latencyMs: Date.now() - start,
    fallbackUsed: false, cache: null, usage: r.usage, stopReason: r.stopReason,
  }
}

async function chatRazer(asked: AiChatRequest, emit?: Emit): Promise<AiChatResponse> {
  const req = plainChat(asked)
  const start = Date.now()
  const refusal = razerRefusal(req, razerCaps.list())
  if (refusal) throw new NotConfiguredError(refusal)
  const model = RAZER_MODEL
  const hit = await cached(req, model, 'ollama', start)
  if (hit) { emit?.({ type: 'text', text: hit.content }); return hit }

  assertOllamaUp()
  const r = await runJob<{ content: string; toolCalls?: AiChatResponse['toolCalls']; model: string; promptTokens?: number; completionTokens?: number }>({ kind: 'chat', payload: req })

  // Only cache plain text answers (never tool calls).
  if (!r.toolCalls?.length && r.content) await remember(req, model, r.content)

  for (const tc of r.toolCalls ?? []) emit?.({ type: 'tool_call', name: tc.name })
  if (r.content) emit?.({ type: 'text', text: r.content })
  const usage = tokenUsage('ollama', r.model, r.promptTokens ?? 0, r.completionTokens ?? 0)
  return { content: r.content, toolCalls: r.toolCalls, provider: 'ollama', model: r.model, latencyMs: Date.now() - start, fallbackUsed: false, cache: null, usage }
}

/** Cloud providers ahead of razer in the text order read the image in turn (with the request's text models);
 *  PaddleOCR/Ollama when razer is reached. razer's text model is not used: an Ollama text model may not read images. */
async function handleVision(raw: VisionRequest): Promise<VisionResponse> {
  const body: VisionRequest = { ...raw, models: parseModels(raw.models, 'text', models) }
  const ready = (p: TextProviderName) => !body.model && (p === 'anthropic' ? anthropicAvailable(body) : p === 'azure' ? azureProvider.chatConfigured() : registry.customServes(p, 'vision'))
  // A single image can still be read by PaddleOCR while Ollama is down.
  const razerUp = razer.up('vision') || (body.images?.length === 1 && razer.up('ocr'))
  const route = visionRoute(textRoute(body), ready, razerUp)
  if (!route.length) throw new NotConfiguredError('no vision provider in the requested order is available')
  for (const [i, provider] of route.entries()) {
    try {
      if (provider === 'razer') return await runJob<VisionResponse>({ kind: 'vision', payload: body })
      if (provider === 'anthropic') return await anthropicVision(body)
      return provider === 'azure' ? await azureProvider.vision(body) : await visionCustom(provider, body)
    } catch (err) {
      if (i === route.length - 1) throw err
      console.warn(`[ai-gateway] ${provider} vision failed, falling back: ${(err as Error).message.slice(0, 300)}`)
    }
  }
  throw new NotConfiguredError('no vision provider in the requested order is available')
}

async function visionCustom(slug: string, body: VisionRequest): Promise<VisionResponse> {
  const cp = registry.custom(slug)
  const model = registry.pickModel(slug, 'vision', body.models?.[slug])
  if (!cp?.vision || !model) throw new NotConfiguredError(`vision provider ${slug} is not configured`)
  const r = await cp.vision(body, model)
  return { ok: !!r.text, text: r.text, model: r.model, provider: slug, pages: body.images.length, usage: r.usage }
}

/** PaddleOCR only, never a model, so a document reads the same every time (KYB). Not queued: an OCR call must not
 *  wait behind long chat jobs, and the sidecar serialises its own inference. 400 bad input, 503 sidecar down. */
async function handleOcr(req: import('node:http').IncomingMessage): Promise<{ status: number; body: OcrResponse | OcrErrorResponse }> {
  try {
    const { data, mime } = parseOcrRequest(await readBody(req, OCR_MAX_BASE64 + 64 * 1024))
    return { status: 200, body: await runOcr(data, mime) }
  } catch (err) {
    const status = err instanceof OcrError || err instanceof HttpError ? err.status : err instanceof SyntaxError ? 400 : 500
    const error = err instanceof SyntaxError ? 'body is not JSON' : err instanceof Error ? err.message : 'internal error'
    if (status >= 500) console.warn(`[ai-gateway] PaddleOCR failed: ${error.slice(0, 300)}`)
    return { status, body: { ok: false, error } }
  }
}

/** Machine translation: free to the store, never a model provider. Not queued: it runs on CPU, away from the GPU
 *  work, and the sidecar serialises itself. 400 bad request, 503 sidecar down. */
async function handleTranslate(req: import('node:http').IncomingMessage): Promise<{ status: number; body: unknown }> {
  try {
    // Characters, not bytes, and JSON may escape them: leave room.
    const body = await readBody(req, TRANSLATE_MAX_CHARS * 6 + 64 * 1024)
    resolvePin('translate', body ?? {}, choiceDeps)
    return { status: 200, body: await runTranslate(parseTranslateRequest(body)) }
  } catch (err) {
    if (err instanceof CodedHttpError) return { status: err.status, body: { error: err.message, code: err.code } }
    const status = err instanceof TranslateError || err instanceof HttpError ? err.status : err instanceof SyntaxError ? 400 : 500
    const error = err instanceof SyntaxError ? 'body is not JSON' : err instanceof Error ? err.message : 'internal error'
    if (status >= 500) console.warn(`[ai-gateway] translate failed: ${error.slice(0, 300)}`)
    return { status, body: { error } }
  }
}

/** Romanised text into native script (IndicXlit beside IndicTrans2 in the same sidecar): free, not queued. 400 bad
 *  request, 503 the sidecar is down or has no transliteration model. */
async function handleTransliterate(req: import('node:http').IncomingMessage): Promise<{ status: number; body: unknown }> {
  try {
    return { status: 200, body: await runTransliterate(parseTransliterateRequest(await readBody(req, TRANSLATE_MAX_CHARS * 6 + 64 * 1024))) }
  } catch (err) {
    const status = err instanceof TranslateError || err instanceof HttpError ? err.status : err instanceof SyntaxError ? 400 : 500
    const error = err instanceof SyntaxError ? 'body is not JSON' : err instanceof Error ? err.message : 'internal error'
    if (status >= 500) console.warn(`[ai-gateway] transliterate failed: ${error.slice(0, 300)}`)
    return { status, body: { error } }
  }
}

// Cached model lists only: the admin reads this with a short timeout, so a slow Ollama must not hold it up.
function report(): ProvidersResponse {
  const text = textOrder(), image = imageOrder(CONFIG.imageProviders), video = videoOrder(CONFIG.videoProviders)
  const stt = sttOrder(CONFIG.sttProviders), tts = ttsOrder(CONFIG.ttsProviders), stock = stockOrder(CONFIG.stockProviders)
  const embed = embedDefault(process.env.AI_EMBED_PROVIDER)
  return providersReport({
    models,
    orderSource: { text: text.source, image: image.source, video: video.source, stt: stt.source, tts: tts.source, embed: embed.source, stock: stock.source },
    text: {
      order: text.order,
      status: {
        anthropic: { name: 'anthropic', configured: anthropicConfigured(), keyFallback: !!CONFIG.anthropicApiKey },
        razer: { name: 'razer', configured: !ollamaPool.knownDown(), healthy: razer.up('text') },
        azure: { name: 'azure', configured: azureProvider.chatConfigured() },
      },
    },
    image: { order: image.order, providers: imageDeps.providers, healthy: { razer: razer.up('image') } },
    video: { order: video.order, providers: videoDeps.providers },
    stt: { order: stt.order, providers: sttDeps.providers },
    tts: { order: tts.order, providers: ttsDeps.providers },
    embed: {
      default: embed.provider,
      status: {
        razer: { name: 'razer', configured: !ollamaPool.knownDown(), healthy: razer.up('embed') },
        azure: { name: 'azure', configured: azureProvider.embedConfigured() },
      },
    },
    ocr: [{ name: 'paddleocr', configured: ocrStatus().ok, healthy: razer.up('ocr') }],
    ocrModel: OCR_MODEL,
    stock: { order: stock.order, providers: stockDeps.providers },
    razer: razer.report(),
  })
}

// Cache hits cost nothing.
const FREE = { promptTokens: 0, completionTokens: 0, costInr: 0 }

// ── Images: cache check up front, then the durable queue (one attempt: the router already
// falls through providers, and a queue retry would pay for paid providers twice) ──────────
async function handleImage(body: ImageGenerateRequest): Promise<ImageGenerateResponse> {
  const start = Date.now()
  const p = parseImageRequest(body, models)
  // Checked here too: inside the queue a 400 would surface as a 502.
  if (p.transparent && !replicateProvider.configured()) throw new ValidationError(TRANSPARENT_NEEDS_REPLICATE)
  if (typeof p.seed !== 'number') {
    const hit = await readImageCache(redis, p.cacheKey)
    if (hit) return { ...hit, latencyMs: Date.now() - start, cache: 'kv' }
  }
  try {
    return await runJob<ImageGenerateResponse>({ kind: 'image', payload: body }, { attempts: 1 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new HttpError(/no image provider (configured|available)/.test(msg) ? 503 : 502, msg)
  }
}

// ── Video poller: advances open jobs; a short Redis lock stops replicas polling the same one ──
async function advanceLocked(jobId: string): Promise<void> {
  const ok = await redis.set(`ai:video:lock:${jobId}`, '1', 'EX', 60, 'NX').catch(() => null)
  if (!ok) return
  try { await advanceVideoJob(jobId, videoDeps) }
  finally { await redis.del(`ai:video:lock:${jobId}`).catch(() => undefined) }
}

let polling = false
const poller = setInterval(async () => {
  if (polling) return
  polling = true
  try {
    for (const j of await videoDeps.jobs.listOpen()) await advanceLocked(j.jobId).catch(() => undefined)
  } finally { polling = false }
}, CONFIG.videoPollMs)
poller.unref()

// ── HTTP ─────────────────────────────────────────────────────────────────────
// Past `limit` chars the rest of the body is drained unread and the call fails with a 400.
function readBody(req: import('node:http').IncomingMessage, limit = Infinity): Promise<any> {
  return new Promise((resolve, reject) => {
    let buf = ''
    req.on('data', (c) => {
      if (buf.length > limit) return
      buf += c
      if (buf.length > limit) reject(new HttpError(400, `request body too large (max ${Math.round(limit / 1024 / 1024)} MB)`))
    })
    req.on('end', () => {
      if (buf.length > limit) return
      try { resolve(buf ? JSON.parse(buf) : {}) } catch (e) { reject(e) }
    })
    req.on('error', reject)
  })
}

function json(res: import('node:http').ServerResponse, status: number, body: unknown): void {
  const s = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(s)
}

function errorStatus(err: unknown): number {
  return err instanceof HttpError || err instanceof ValidationError || err instanceof UpstreamError || err instanceof NotConfiguredError || err instanceof CodedHttpError
    ? err.status : 500
}

// NDJSON: one AiChatStreamEvent per line, ending with 'done' or 'error'. Headers go out with the
// first frame, so a failure before any output is still a plain JSON error with its status.
async function streamChat(body: AiChatRequest, res: import('node:http').ServerResponse): Promise<void> {
  const ac = new AbortController()
  res.on('close', () => { if (!res.writableFinished) ac.abort() })
  const write = (e: AiChatStreamEvent) => {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' })
    res.write(JSON.stringify(e) + '\n')
  }
  try {
    write({ type: 'done', response: await handleChat(body, write, ac.signal) })
  } catch (err) {
    if (!res.headersSent) throw err
    write({ type: 'error', error: err instanceof Error ? err.message : 'internal error', status: errorStatus(err) })
  }
  res.end()
}

// What GET /v1/registry reports for the coded providers: their own configured() states.
const registryDeps: RegistryHttpDeps = {
  registry,
  configured: {
    anthropic: anthropicConfigured, razer: () => !ollamaPool.knownDown(), azure: () => azureProvider.chatConfigured() || azureProvider.embedConfigured(),
    google: () => googleProvider.configured(), replicate: () => replicateProvider.configured(),
    sarvam: () => sarvamProvider.transcribeConfigured() || sarvamProvider.speakConfigured(),
    pexels: () => pexelsProvider.configured(), pixabay: () => pixabayProvider.configured(),
  },
  razerHealthy: () => razer.up('text'),
}
registry.start(pgPool, CONFIG.registryRefreshMs)
const enrichDeps: EnrichDeps = { pool: pgPool, chat: (req, route) => handleChat(req, undefined, undefined, route ? { route, cap: 'enrich' } : {}) }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://gateway')
    const path = url.pathname
    if (!authorized(path, req.headers.authorization, CONFIG.gatewayTokens)) {
      res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' })
      return void res.end(JSON.stringify({ error: 'unauthorized' }))
    }
    if (req.method === 'GET' && (path === '/readyz' || (path === '/healthz' && url.searchParams.has('deep')))) {
      if (lifecycle.draining) return json(res, 503, { ok: false, reason: 'draining' })
      const r = await readiness()
      return json(res, r.ok ? 200 : 503, redacted(r))
    }
    // Liveness: the process answers. Dependency state is reported, never fails the probe.
    if (req.method === 'GET' && path === '/healthz') {
      const o = ollamaPool.status()
      return json(res, 200, redacted({ ok: true, ollama: { ok: o.ok, checkedAt: o.checkedAt }, razer: razer.report(), waiters: pendingWaiters() }))
    }
    if (req.method === 'GET' && path === '/v1/providers') {
      return json(res, 200, report())
    }
    if (req.method === 'GET' && path === '/v1/providers/active') {
      const q = url.searchParams
      return json(res, 200, activeProviders(choiceDeps, { capability: q.get('capability'), providers: q.get('providers') ?? undefined, metered: q.get('metered') === '1' }))
    }
    if (req.method === 'GET' && path === '/v1/registry') return json(res, 200, registryReport(registryDeps))
    if (req.method === 'POST' && path === '/v1/registry/reload') return json(res, 200, await handleRegistryReload(registryDeps))
    if (req.method === 'POST' && path === '/v1/registry/test') return json(res, 200, await handleRegistryTest(await readBody(req, 64 * 1024), registryDeps))
    if (req.method === 'POST' && path === '/v1/chat') {
      const body = await readBody(req)
      rejectEnrichment(body)
      return json(res, 200, await handleChat(withPin('text', body)))
    }
    if (req.method === 'POST' && path === '/v1/chat/stream') {
      const body = await readBody(req)
      rejectEnrichment(body)
      return await streamChat(withPin('text', body), res)
    }
    if (req.method === 'POST' && path === '/v1/enrich') {
      return json(res, 200, await handleEnrich(withPin('enrich', await readBody(req)), enrichDeps))
    }
    if (req.method === 'POST' && path === '/v1/embed') {
      return json(res, 200, await handleEmbed(withPin('embed', await readBody(req)), embedDeps))
    }
    // Not queued: cloud calls, nothing to serialise on the GPU.
    if (req.method === 'POST' && path === '/v1/audio/transcribe') {
      return json(res, 200, await handleTranscribe(withPin('stt', await readBody(req, AUDIO_MAX_BASE64 + 64 * 1024)), sttDeps))
    }
    if (req.method === 'POST' && path === '/v1/audio/speak') {
      return json(res, 200, await handleSpeak(withPin('tts', await readBody(req, 256 * 1024)), ttsDeps))
    }
    if (req.method === 'POST' && path === '/v1/images/generate') {
      return json(res, 200, await handleImage(withPin('image', await readBody(req))))
    }
    // Not queued: a search is one cached HTTP call, never model work.
    if (req.method === 'POST' && path === '/v1/images/stock') {
      return json(res, 200, await handleStockSearch(await readBody(req, 64 * 1024), stockDeps))
    }
    if (req.method === 'POST' && path === '/v1/images/stock/test') {
      return json(res, 200, await handleStockTest(await readBody(req, 4 * 1024), stockDeps))
    }
    if (req.method === 'POST' && path === '/v1/video/generate') {
      return json(res, 200, await handleVideoStart(withPin('video', await readBody(req)), videoDeps))
    }
    const jobMatch = /^\/v1\/jobs\/([A-Za-z0-9-]{8,64})$/.exec(path)
    if (req.method === 'GET' && jobMatch) {
      const id = jobMatch[1]
      const cur = await readVideoJob(id, videoDeps).catch(() => null)
      if (!cur) return json(res, 404, { error: 'unknown job' })
      if (cur.status === 'queued' || cur.status === 'running') await advanceLocked(id).catch(() => undefined)
      return json(res, 200, await readVideoJob(id, videoDeps))
    }
    const fileMatch = /^\/v1\/files\/([A-Za-z0-9-]{8,64})$/.exec(path)
    if (req.method === 'GET' && fileMatch) {
      const f = await files.get(fileMatch[1])
      if (!f) return json(res, 404, { error: 'file expired or unknown' })
      res.writeHead(200, { 'Content-Type': f.mime, 'Content-Length': f.bytes.length, 'Cache-Control': 'private, max-age=3600' })
      return void res.end(f.bytes)
    }
    if (req.method === 'POST' && path === '/v1/vision') {
      // `model` alone keeps its old meaning (razer's vision model); only `provider` pins.
      const body = await readBody(req)
      const r = await handleVision(body?.provider != null && body.provider !== '' ? withPin('vision', body) : body)
      return json(res, !r.ok && ollamaPool.knownDown() ? 503 : 200, r)
    }
    if (req.method === 'POST' && path === '/v1/ocr') {
      const r = await handleOcr(req)
      return json(res, r.status, r.body)
    }
    if (req.method === 'POST' && path === '/v1/translate') {
      const r = await handleTranslate(req)
      return json(res, r.status, r.body)
    }
    if (req.method === 'POST' && path === '/v1/transliterate') {
      const r = await handleTransliterate(req)
      return json(res, r.status, r.body)
    }
    json(res, 404, { error: 'not found' })
  } catch (err) {
    const status = errorStatus(err)
    const body: Record<string, unknown> = { error: err instanceof Error ? err.message : 'internal error' }
    if (err instanceof UpstreamError) body.tried = err.tried
    if (err instanceof CodedHttpError) body.code = err.code
    json(res, status, body)
  }
})

// ── WebSocket sessions (/v1/ws/chat, /v1/ws/live): same token, the tenant context in the query string ─────────
const envNum = (name: string, def: number) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? n : def }
const WS = {
  maxSessions: envNum('AI_WS_MAX_SESSIONS', 100),
  maxMessage: envNum('AI_WS_MAX_MESSAGE_BYTES', 1 << 20),
  maxBuffer: envNum('AI_WS_MAX_BUFFER_BYTES', 8 << 20),
  chatConcurrency: envNum('AI_WS_CHAT_CONCURRENCY', 4),
  pingMs: 20_000,
}
const liveLimits: LiveLimits = {
  ...DEFAULT_LIVE_LIMITS,
  idleS: envNum('AI_WS_IDLE_S', 60), maxSeconds: envNum('AI_LIVE_MAX_SECONDS', 1200), highWater: envNum('AI_WS_HIGH_WATER_BYTES', 1 << 20),
}
const wsHub = new SessionHub()
const wsLog = (entry: Record<string, unknown>) => console.log(`[ai-gateway] ${JSON.stringify(entry)}`)

function handleUpgrade(req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): void {
  socket.on('error', () => socket.destroy())
  const url = new URL(req.url || '/', 'http://gateway')
  const path = url.pathname
  if (!authorized(path, req.headers.authorization, CONFIG.gatewayTokens)) return refuse(socket, 401, { error: 'unauthorized', code: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' })
  if (path !== '/v1/ws/live' && path !== '/v1/ws/chat') return refuse(socket, 404, { error: 'not found', code: 'not_found' })
  if (lifecycle.draining) return refuse(socket, 503, { error: 'the gateway is shutting down', code: 'draining' })
  if (wsHub.size >= WS.maxSessions) return refuse(socket, 503, { error: 'too many sessions on this replica', code: 'session_limit' })
  const q = url.searchParams
  const namespace = q.get('namespace') || undefined
  const rawBudget = q.get('budgetInr')
  const budgetInr = rawBudget == null || rawBudget === '' ? undefined : Number(rawBudget)
  if (budgetInr !== undefined && !(Number.isFinite(budgetInr) && budgetInr > 0)) return refuse(socket, 400, { error: 'budgetInr must be a positive number', code: 'bad_request' })
  const providers = q.get('providers')?.split(',').map(x => x.trim()).filter(Boolean)
  const choice = { provider: q.get('provider') ?? undefined, model: q.get('model') ?? undefined, providers: providers?.length ? providers : undefined, metered: q.get('metered') === '1' }
  const connOpts = { maxMessage: WS.maxMessage, pingMs: WS.pingMs, maxBuffer: WS.maxBuffer }
  try {
    if (path === '/v1/ws/live') {
      let pin = resolvePin('live', choice, choiceDeps)
      if (!pin) {
        const first = liveOrder().find(p => (!choice.providers || choice.providers.includes(p)) && choiceDeps.ready(p, 'live'))
        if (!first) return refuse(socket, 503, { error: 'no live provider is configured', code: 'not_configured' })
        pin = resolvePin('live', { ...choice, provider: first }, choiceDeps)!
      }
      const list = liveModels(pin.provider)?.models ?? []
      const model = pin.model ?? (list.find(m => m.default) ?? list[0])?.id
      if (!model) return refuse(socket, 503, { error: `${pin.provider} offers no live model`, code: 'not_configured' })
      const conn = accept(req, socket, head, connOpts)
      if (!conn) return
      const key = process.env.GOOGLE_AI_API_KEY || ''
      wsHub.add(new LiveSession(conn, { provider: pin.provider, model, namespace, budgetInr }, {
        dial: () => connect(upstreamUrl(key), { maxMessage: 16 << 20, timeoutMs: 10_000 }),
        limits: liveLimits,
        log: wsLog,
      }))
      return
    }
    // Checked at the handshake; each request is checked again (it may name its own).
    const pin = resolvePin('text', choice, choiceDeps)
    const conn = accept(req, socket, head, connOpts)
    if (!conn) return
    wsHub.add(new ChatSession(conn, {
      provider: pin?.exact ? pin.provider : undefined, model: pin?.model, providers: choice.providers, namespace, metered: choice.metered, budgetInr,
    }, {
      run: (r, emit, signal) => handleChat(r, emit, signal),
      prepare: r => { rejectEnrichment(r); return withPin('text', r) },
      status: errorStatus,
      limits: { concurrency: WS.chatConcurrency, idleS: liveLimits.idleS },
      log: wsLog,
    }))
  } catch (err) {
    const status = errorStatus(err)
    const code = err instanceof CodedHttpError ? err.code : status === 400 ? 'bad_request' : status === 503 ? 'not_configured' : 'internal'
    refuse(socket, status, { error: err instanceof Error ? err.message : 'internal error', code })
  }
}
server.on('upgrade', handleUpgrade)

server.listen(CONFIG.port, () => {
  // eslint-disable-next-line no-console
  console.log(`[ai-gateway] listening on :${CONFIG.port} -> ollama [${CONFIG.ollamaBaseUrls.join(', ')}], text order [${textOrder().order.join(', ')}], stt [${sttOrder(CONFIG.sttProviders).order.join(', ')}], tts [${ttsOrder(CONFIG.ttsProviders).order.join(', ')}], embed ${embedDeps.defaultProvider}, auth ${CONFIG.gatewayTokens.length ? 'on' : 'OFF (AI_GATEWAY_TOKEN unset)'}`)
})

shutdownOnSignals({
  server,
  stop: () => {
    clearInterval(poller)
    registry.stop()
    ollamaPool.stop()
    ocrProbe.stop()
    translateProbe.stop()
    sdProbe.stop()
  },
  // Open sessions run on for the shutdown grace, then close with 1001.
  waiting: () => pendingWaiters() + wsHub.size,
  closeWorker: () => worker.close(),
  closeClients: async () => {
    wsHub.closeAll()
    await new Promise(r => setTimeout(r, 300))
    return Promise.allSettled([closeQueue(), redis.quit(), pgPool?.end()])
  },
})
