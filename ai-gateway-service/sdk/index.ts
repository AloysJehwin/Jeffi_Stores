import { loadConfig, type SdkConfig } from './config'
import { post, get, getHealth, postNdjson, authHeaders } from './transport'
import { AiClientError } from './types'
import type {
  AiChatRequest, AiChatResponse, AiChatStreamEvent,
  EmbedRequest, EmbedResponse,
  VisionRequest, VisionResponse,
  OcrRequest, OcrResponse,
  TranslateRequest, TranslateResponse,
  TransliterateRequest, TransliterateResponse,
  ImageGenerateRequest, ImageGenerateResponse,
  VideoGenerateRequest, VideoStartResponse, VideoJobResponse,
  ProvidersResponse, TranscribeRequest, TranscribeResponse, SpeakRequest, SpeakResponse,
  ActiveCapability, ActiveProvidersResponse, LiveStart,
} from './types'
import { ChatClient, LiveClient, type WsSessionOptions } from './ws'

export * from './types'
export { loadConfig, type SdkConfig } from './config'
export { ChatClient, LiveClient, wsUrl, type WsCtor, type WsLike, type WsSessionOptions } from './ws'

let cached: SdkConfig | null = null
function cfg(): SdkConfig {
  return (cached ??= loadConfig())
}

/** Override config once at boot (tests, or an explicit gateway URL). */
export function configure(overrides: Partial<SdkConfig>): void {
  cached = loadConfig(overrides)
}

/**
 * Chat/completion. Same signature as the app's previous aiChat(): callers still
 * `await` a single response. Durability (queue + retry) and caching happen inside
 * the gateway, invisible to the caller.
 */
export async function aiChat(req: AiChatRequest): Promise<AiChatResponse> {
  return post<AiChatResponse>(cfg(), '/v1/chat', req)
}

/**
 * Streaming chat: calls onEvent for each text delta / tool-call start, resolves with the final
 * response (same shape as aiChat). Abort with `signal`.
 */
export async function aiChatStream(
  req: AiChatRequest,
  opts: { onEvent?: (e: AiChatStreamEvent) => void; signal?: AbortSignal } = {},
): Promise<AiChatResponse> {
  for await (const e of postNdjson<AiChatStreamEvent>(cfg(), '/v1/chat/stream', req, opts.signal)) {
    if (e.type === 'done') return e.response
    if (e.type === 'error') throw new AiClientError(`AI gateway stream: ${e.error}`, 'gateway')
    opts.onEvent?.(e)
  }
  throw new AiClientError('AI gateway stream ended without a result', 'gateway')
}

/** Text embeddings (RAG, semantic cache). `provider` picks razer or azure; store `model` with the vectors. */
export async function embed(req: EmbedRequest): Promise<EmbedResponse> {
  return post<EmbedResponse>(cfg(), '/v1/embed', req)
}

/** Speech-to-text in the stt order (sarvam, azure). `language` is BCP-47 (hi-IN); omit to detect. */
export async function transcribe(req: TranscribeRequest): Promise<TranscribeResponse> {
  return post<TranscribeResponse>(cfg(), '/v1/audio/transcribe', req)
}

/** Text-to-speech in the tts order (sarvam, azure), a voice for `language`; audio comes back as base64. */
export async function speak(req: SpeakRequest): Promise<SpeakResponse> {
  return post<SpeakResponse>(cfg(), '/v1/audio/speak', req)
}

/** Vision / OCR over one or more base64 images. */
export async function vision(req: VisionRequest): Promise<VisionResponse> {
  return post<VisionResponse>(cfg(), '/v1/vision', req)
}

/** PaddleOCR only, no model fallback: text, per-line scores, pages. Throws AiClientError on 400 / 503 (sidecar down). */
export async function ocr(req: OcrRequest): Promise<OcrResponse> {
  return post<OcrResponse>(cfg(), '/v1/ocr', req)
}

/** The platform's own machine translation model, free to the store. Throws AiClientError on 400 / 503 (model down). */
export async function translate(req: TranslateRequest): Promise<TranslateResponse> {
  return post<TranslateResponse>(cfg(), '/v1/translate', req)
}

/** Romanised text into a language's own script (IndicXlit), free to the store. Throws AiClientError on 400 / 503. */
export async function transliterate(req: TransliterateRequest): Promise<TransliterateResponse> {
  return post<TransliterateResponse>(cfg(), '/v1/transliterate', req)
}

/** Text-to-image / image-edit. Returns short-lived gateway URLs the app persists itself. */
export async function generateImage(req: ImageGenerateRequest): Promise<ImageGenerateResponse> {
  const r = await post<ImageGenerateResponse>(cfg(), '/v1/images/generate', req)
  return { ...r, images: r.images.map(i => ({ ...i, url: absolute(i.url) })) }
}

/** Start a text-to-video (or image-to-video) job; poll with videoJob(jobId). */
export async function generateVideo(req: VideoGenerateRequest): Promise<VideoStartResponse> {
  return post<VideoStartResponse>(cfg(), '/v1/video/generate', req)
}

/** State of a video job started with generateVideo(). */
export async function videoJob(jobId: string): Promise<VideoJobResponse> {
  const r = await get<VideoJobResponse>(cfg(), `/v1/jobs/${encodeURIComponent(jobId)}`)
  return r.result ? { ...r, result: { ...r.result, videoUrl: absolute(r.result.videoUrl) } } : r
}

/** Which providers the gateway can route to, the models each offers, and its default order per capability. */
export async function providers(): Promise<ProvidersResponse> {
  return get<ProvidersResponse>(cfg(), '/v1/providers')
}

/** Providers a UI or workflow can offer now (switched on, configured, healthy), each with its models. `providers`
 *  limits it to a store's order; `metered` drops models without a price. */
export async function providersActive(
  capability?: ActiveCapability,
  opts: { providers?: string[]; metered?: boolean } = {},
): Promise<ActiveProvidersResponse> {
  const q = new URLSearchParams()
  if (capability) q.set('capability', capability)
  if (opts.providers?.length) q.set('providers', opts.providers.join(','))
  if (opts.metered) q.set('metered', '1')
  const qs = q.toString()
  return get<ActiveProvidersResponse>(cfg(), `/v1/providers/active${qs ? `?${qs}` : ''}`)
}

/** A realtime audio session (Gemini Live through the gateway); resolves once the provider is ready. */
export function openLiveSession(start: Omit<LiveStart, 'type'>, opts: WsSessionOptions = {}): Promise<LiveClient> {
  return LiveClient.open(cfg(), start, opts)
}

/** Chat requests over one socket (each streamed back); the handshake runs the provider/model checks. */
export function openChatSession(opts: WsSessionOptions = {}): Promise<ChatClient> {
  return ChatClient.open(cfg(), opts)
}

/** Headers to send when fetching a returned gateway file URL (/v1/files/<id>) yourself. */
export function fileHeaders(): Record<string, string> {
  return authHeaders(cfg())
}

// The gateway returns /v1/files/<id> unless AI_PUBLIC_URL is set; resolve against the gateway URL.
function absolute(url: string): string {
  return url.startsWith('/') ? `${cfg().gatewayUrl}${url}` : url
}

/** Is the gateway reachable? (does not guarantee a model is loaded) */
export async function health(): Promise<boolean> {
  return getHealth(cfg())
}
