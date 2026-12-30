// Routing + validation for /v1/images/generate, /v1/video/generate, /v1/jobs/:id.
// Kept thin so tests can wire mock providers in.

import { createHash } from 'node:crypto'
import type { Redis } from 'ioredis'
import type {
  GeneratedImageRef, ImageGenerateRequest, ImageGenerateResponse,
  ImageProviderName, ImageQuality, ModelChoice, ProviderStatus, TextProviderName,
  VideoAspect, VideoGenerateRequest, VideoJobResponse, VideoProviderName, VideoStartResponse,
} from '../../sdk/types'
import { NotConfiguredError, UpstreamError, ValidationError } from './errors'
import type { FileStore } from './files'
import { parseModels, type ModelSource } from './models'
import { costFor, round } from './pricing'
import { listOf, registry, resolveOrder, type OrderSource, type RouteCap } from './registry'
import { SLUG_RE } from './providers/registry/types'
import { ProviderError, type BackgroundRemover, type GeneratedImage, type ImageGenInput, type MediaProvider, type VideoGenInput } from './providers/types'
import { createVideoJobStore, resultFrom, toResponse, type VideoJobStore } from './video-jobs'

export const IMAGE_PROVIDER_ORDER: ImageProviderName[] = ['razer', 'google', 'replicate', 'azure']
export const VIDEO_PROVIDER_ORDER: VideoProviderName[] = ['google', 'replicate', 'azure']

export { NotConfiguredError, UpstreamError, ValidationError }

/** A provider's status before its model list is attached (providers-report.ts). */
export type StatusBase<N extends string = string> = Omit<ProviderStatus<N>, 'models'>

export const TRANSPARENT_NEEDS_REPLICATE = 'Transparent background needs the Replicate provider'
// Isolating the subject on a flat contrasting backdrop gives the cutout model clean edges.
const CUTOUT_HINT = 'Single subject isolated and fully in frame, on a plain uniform solid-colour studio background that contrasts strongly with the subject, no scenery, no props, no cast shadows on the background, soft even lighting, crisp clean edges.'

export function withCutoutHint(prompt: string): string {
  return `${prompt.replace(/[\s.]+$/, '')}. ${CUTOUT_HINT}`
}

interface ParsedImageReq extends ImageGenInput {
  provider?: ImageProviderName; providers?: ImageProviderName[]; models?: ModelChoice; namespace: string; cacheKey: string
}
interface ParsedVideoReq extends VideoGenInput { provider?: VideoProviderName; providers?: VideoProviderName[]; models?: ModelChoice; namespace: string }

const TEXT_PROVIDER_SET = new Set<TextProviderName>(['anthropic', 'razer', 'azure'])
const ANTHROPIC_READY = !!process.env.ANTHROPIC_API_KEY || !!(process.env.ANTHROPIC_ORGANIZATION_ID && process.env.ANTHROPIC_IDENTITY_TOKEN_FILE)
/** AI_TEXT_PROVIDERS, else the registry's priorities, else anthropic, razer, azure when Claude auth is configured,
 *  else razer, azure. Computed per call: the registry changes at runtime. */
export function textOrder(raw = process.env.AI_TEXT_PROVIDERS, claude = ANTHROPIC_READY): { order: TextProviderName[]; source: OrderSource } {
  return resolveOrder('text', raw, claude ? ['anthropic', 'razer', 'azure'] : ['razer', 'azure'])
}
export const defaultTextOrder = (raw = process.env.AI_TEXT_PROVIDERS, claude = ANTHROPIC_READY): TextProviderName[] => textOrder(raw, claude).order
const IMAGE_PROVIDER_SET = new Set<ImageProviderName>(['razer', 'google', 'replicate', 'azure'])
const VIDEO_PROVIDER_SET = new Set<VideoProviderName>(['google', 'replicate', 'azure'])
const QUALITIES = new Set<ImageQuality>(['draft', 'standard', 'premium'])
const VIDEO_ASPECTS = new Set<VideoAspect>(['9:16', '16:9', '1:1'])

export const imageOrder = (raw: string | undefined) => resolveOrder('image', raw, IMAGE_PROVIDER_ORDER)
export const videoOrder = (raw: string | undefined) => resolveOrder('video', raw, VIDEO_PROVIDER_ORDER)
export const parseImageProviders = (raw: string | undefined): ImageProviderName[] => imageOrder(raw).order
export const parseVideoProviders = (raw: string | undefined): VideoProviderName[] => videoOrder(raw).order
export function parseProviders<T extends string>(raw: string | undefined, def: T[], allow: Set<T>): T[] {
  if (!raw) return def
  const seen = new Set<T>()
  const out: T[] = []
  for (const p of raw.split(',').map(x => x.trim()).filter(Boolean)) {
    if (allow.has(p as T) && !seen.has(p as T)) { seen.add(p as T); out.push(p as T) }
  }
  return out.length ? out : def
}

const dropped = new Map<string, number>()
function warnDropped(label: string, name: string): void {
  const key = `${label}:${name}`
  const now = Date.now()
  if (now - (dropped.get(key) ?? 0) < 60_000) return
  dropped.set(key, now)
  console.warn(`[ai-gateway] requested ${label} provider "${name}" is unknown or switched off here; ignored`)
}

/** A coded provider of the capability that is not switched off, or a custom one serving it. */
export const serves = (name: string, coded: ReadonlySet<string>, cap: RouteCap): boolean =>
  (coded.has(name) && !registry.isDisabled(name)) || registry.customServes(name, cap)

/**
 * A caller-supplied provider order (tenant policy). Undefined/empty = use the gateway default.
 * Not an array of well-formed names is a 400. A well-formed name the gateway does not serve (never heard of, deleted,
 * switched off) is dropped, so a store's saved order survives a registry change; nothing left = the default.
 */
export function parseRequestedProviders<T extends string>(raw: unknown, allow: Set<T>, label: string, cap: RouteCap = label as RouteCap): T[] | undefined {
  if (raw == null) return undefined
  if (!Array.isArray(raw)) throw new ValidationError(`${label} providers must be an array`)
  const out: T[] = []
  for (const p of raw) {
    if (typeof p !== 'string' || !SLUG_RE.test(p)) throw new ValidationError(`unknown ${label} provider: ${String(p)}`)
    if (!serves(p, allow, cap)) { warnDropped(label, p); continue }
    if (!out.includes(p as T)) out.push(p as T)
  }
  return out.length ? out : undefined
}

export const parseTextOrder = (raw: unknown) => parseRequestedProviders(raw, TEXT_PROVIDER_SET, 'text')
export const parseImageOrder = (raw: unknown) => parseRequestedProviders(raw, IMAGE_PROVIDER_SET, 'image')
export const parseVideoOrder = (raw: unknown) => parseRequestedProviders(raw, VIDEO_PROVIDER_SET, 'video')

/** Text routing: the requested order (the store's Site Controls), else the gateway default. A forced
 *  provider only picks within a requested order, so a provider the store switched off never runs. */
export function textRoute(req: { forceProvider?: string; providers?: unknown }): TextProviderName[] {
  const order = parseTextOrder(req.providers)
  const within = (route: TextProviderName[]) => (order ? route.filter(p => order.includes(p)) : route)
  if (req.forceProvider === 'ollama') return within(['razer'])
  if (req.forceProvider === 'anthropic') return within(['anthropic', 'razer'])
  return order ?? defaultTextOrder()
}

/** Chat: the route minus providers without credentials. razer is skipped while its breaker is open, unless nothing
 *  else is left (then it still serves a cached answer or fails fast). */
export function chatRoute(route: TextProviderName[], ready: (p: TextProviderName) => boolean, razerUp: boolean): TextProviderName[] {
  const usable = route.filter(p => !registry.isDisabled(p) && (p === 'razer' || ready(p)))
  const live = razerUp ? usable : usable.filter(p => p !== 'razer')
  return live.length ? live : usable
}

/** Vision follows the text order: cloud providers in order up to razer (PaddleOCR/Ollama), which ends the route.
 *  While razer is down it is skipped and the providers after it are tried instead. */
export function visionRoute(route: TextProviderName[], ready: (p: TextProviderName) => boolean, razerUp: boolean): TextProviderName[] {
  const out: TextProviderName[] = []
  for (const p of route) {
    if (registry.isDisabled(p)) continue
    if (p === 'razer') {
      if (razerUp) { out.push(p); break }
      continue
    }
    if (ready(p)) out.push(p)
  }
  return out.length || !route.includes('razer') || registry.isDisabled('razer') ? out : ['razer']
}

/** Status entries in the gateway's default order, then the rest. */
export function orderedStatus<N extends string, S extends { name: N }>(order: N[], entries: Record<N, S>): S[] {
  const names = [...order, ...(Object.keys(entries) as N[]).filter(n => !order.includes(n))]
  return names.filter(n => entries[n]).map(n => entries[n])
}

/** Image routing order: pinned provider first, then the requested order (or configured) with quality bias. */
export function imageRoute(req: ImageGenerateRequest, configured: ImageProviderName[]): ImageProviderName[] {
  const base = parseImageOrder(req.providers) ?? configured
  if (req.provider) return [req.provider, ...base.filter(p => p !== req.provider)]
  const biased = [...base]
  if (req.quality === 'premium') biased.sort((a, b) => (a === 'google' ? -1 : b === 'google' ? 1 : 0))
  else if (req.quality === 'draft') biased.sort((a, b) => (a === 'razer' ? -1 : b === 'razer' ? 1 : 0))
  return biased
}

export function videoRoute(req: VideoGenerateRequest, configured: VideoProviderName[]): VideoProviderName[] {
  const base = parseVideoOrder(req.providers) ?? configured
  if (req.provider) return [req.provider, ...base.filter(p => p !== req.provider)]
  return base
}

/** Configured state per provider, in the gateway's default order then the rest. */
export function providerStatus<N extends string>(order: N[], providers: Partial<Record<N, { configured(): boolean }>>): StatusBase<N>[] {
  const names = [...order, ...(Object.keys(providers) as N[]).filter(n => !order.includes(n))]
  return names.map(name => ({ name, configured: !!providers[name]?.configured() }))
}

/** `models` is checked against each provider's image list when a source is given. */
export function parseImageRequest(raw: unknown, source?: ModelSource): ParsedImageReq {
  const r = (raw ?? {}) as Partial<ImageGenerateRequest>
  const prompt = typeof r.prompt === 'string' ? r.prompt.trim() : ''
  if (!prompt) throw new ValidationError('prompt is required')
  const width = clampDim(r.width ?? 1024)
  const height = clampDim(r.height ?? 1024)
  const n = clamp(Math.floor(Number(r.n ?? 1)), 1, 4)
  const quality = (QUALITIES.has(r.quality as ImageQuality) ? r.quality : 'standard') as ImageQuality
  const provider = typeof r.provider === 'string' && serves(r.provider, IMAGE_PROVIDER_SET, 'image') ? (r.provider as ImageProviderName) : undefined
  const providers = parseImageOrder(r.providers)
  const namespace = typeof r.namespace === 'string' && r.namespace ? r.namespace : 'platform'
  const negativePrompt = typeof r.negativePrompt === 'string' && r.negativePrompt ? r.negativePrompt : undefined
  const referenceImageUrl = typeof r.referenceImageUrl === 'string' && r.referenceImageUrl ? r.referenceImageUrl : undefined
  const seed = typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.floor(r.seed) : undefined
  const transparent = r.transparent === true || undefined
  const models = parseModels(r.models, 'image', source)
  const cacheKey = imageCacheKey({ prompt, negativePrompt, width, height, n, quality, provider, providers, models, referenceImageUrl, namespace, transparent })
  return { prompt, negativePrompt, width, height, n, quality, provider, providers, models, referenceImageUrl, seed, transparent, namespace, cacheKey }
}

export function parseVideoRequest(raw: unknown, source?: ModelSource): ParsedVideoReq {
  const r = (raw ?? {}) as Partial<VideoGenerateRequest>
  const prompt = typeof r.prompt === 'string' ? r.prompt.trim() : ''
  if (!prompt) throw new ValidationError('prompt is required')
  const durationSec = clamp(Math.round(Number(r.durationSec ?? 5)), 2, 8)
  const aspect = (VIDEO_ASPECTS.has(r.aspect as VideoAspect) ? r.aspect : '16:9') as VideoAspect
  const provider = typeof r.provider === 'string' && serves(r.provider, VIDEO_PROVIDER_SET, 'video') ? (r.provider as VideoProviderName) : undefined
  const providers = parseVideoOrder(r.providers)
  const namespace = typeof r.namespace === 'string' && r.namespace ? r.namespace : 'platform'
  const imageUrl = typeof r.imageUrl === 'string' && r.imageUrl ? r.imageUrl : undefined
  return { prompt, imageUrl, durationSec, aspect, provider, providers, models: parseModels(r.models, 'video', source), namespace }
}

/** Stable hash of the provider-agnostic request (no seed), partitioned by namespace. */
export function imageCacheKey(req: {
  prompt: string; negativePrompt?: string; width: number; height: number
  n: number; quality: ImageQuality; provider?: ImageProviderName; providers?: ImageProviderName[]; models?: ModelChoice
  referenceImageUrl?: string; namespace: string; transparent?: boolean
}): string {
  const shape = {
    namespace: req.namespace,
    prompt: req.prompt,
    negativePrompt: req.negativePrompt || '',
    width: req.width, height: req.height, n: req.n, quality: req.quality,
    provider: req.provider || '*',
    // A restricted order must not be served an image another provider made; unset keeps old keys.
    ...(req.providers ? { providers: req.providers.join(',') } : {}),
    ...(req.models ? { models: Object.entries(req.models).sort(([a], [b]) => a.localeCompare(b)) } : {}),
    ref: req.referenceImageUrl || '',
    ...(req.transparent ? { transparent: true } : {}),
  }
  return 'ai:image:kv:' + createHash('sha256').update(JSON.stringify(shape)).digest('hex')
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min
  return Math.min(max, Math.max(min, v))
}

function clampDim(v: number): number {
  const n = clamp(Math.round(Number(v) || 0), 256, 1536)
  return Math.round(n / 64) * 64 || 256
}

export interface ImageRouterDeps {
  providers: Partial<Record<ImageProviderName, MediaProvider>>
  /** A function when the order follows the registry. */
  order: ImageProviderName[] | (() => ImageProviderName[])
  files: FileStore
  redis?: Redis | null
  fileBaseUrl?: string
  ttlSec?: number
  /** Cutout step for `transparent` requests (Replicate). */
  cutout?: BackgroundRemover
  /** False while a provider's backend is known down (razer's circuit breaker): skipped like an unconfigured one. */
  available?: (name: ImageProviderName) => boolean
  /** Model lists that `models` is checked against. */
  models?: ModelSource
}

export async function handleImageGenerate(req: ImageGenerateRequest, deps: ImageRouterDeps): Promise<ImageGenerateResponse> {
  const p = parseImageRequest(req, deps.models)
  const start = Date.now()
  const configured = imageRoute(req, listOf(deps.order)).filter(name => deps.providers[name]?.configured() && !registry.isDisabled(name))
  if (!configured.length) throw new NotConfiguredError('no image provider configured')
  const route = configured.filter(name => deps.available?.(name) ?? true)
  if (!route.length) throw new NotConfiguredError(`no image provider available (${configured.join(', ')} down)`)
  if (p.transparent && !deps.cutout?.configured()) throw new ValidationError(TRANSPARENT_NEEDS_REPLICATE)

  const cacheable = typeof p.seed !== 'number'
  if (cacheable && deps.redis) {
    const hit = await readImageCache(deps.redis, p.cacheKey)
    if (hit) return { ...hit, latencyMs: Date.now() - start, cache: 'kv' }
  }

  const tried: { provider: string; error: string }[] = []
  const input = p.transparent ? { ...p, prompt: withCutoutHint(p.prompt) } : p
  for (const name of route) {
    const provider = deps.providers[name]!
    try {
      if (!provider.generateImage) throw new ProviderError(name, 'no image support')
      const out = await provider.generateImage({ ...input, model: p.models?.[name] })
      const { images, removal } = await cutoutImages(out.images, p.transparent ? deps.cutout : undefined)
      const refs = await Promise.all(images.map(img => storeImage(deps, img.bytes, img.mime, img.width, img.height)))
      const costInr = round((out.costInr ?? costFor(name, out.model, { image: refs.length })) + (removal?.costInr ?? 0))
      const response: ImageGenerateResponse = {
        images: refs,
        provider: name,
        model: out.model,
        usage: { units: refs.length, unitType: 'image', costInr },
        ...(removal ? { backgroundRemoval: removal } : {}),
        latencyMs: Date.now() - start,
        cache: null,
      }
      if (cacheable && deps.redis) await writeImageCache(deps.redis, p.cacheKey, response, deps.ttlSec ?? 3600)
      return response
    } catch (err) {
      // A failed cutout must not re-generate on the next provider.
      if (err instanceof CutoutError) throw new UpstreamError('background removal failed', [{ provider: 'replicate', error: err.message }])
      tried.push({ provider: name, error: err instanceof Error ? err.message : String(err) })
    }
  }
  throw new UpstreamError('image generation failed on all providers', tried)
}

class CutoutError extends Error {}

async function cutoutImages(images: GeneratedImage[], cutout: BackgroundRemover | undefined): Promise<{ images: GeneratedImage[]; removal?: ImageGenerateResponse['backgroundRemoval'] }> {
  if (!cutout) return { images }
  let out: GeneratedImage[]
  try {
    out = await Promise.all(images.map(img => cutout.removeBackground(img)))
  } catch (err) {
    throw new CutoutError(err instanceof Error ? err.message : String(err))
  }
  const model = cutout.cutoutModel()
  return { images: out, removal: { provider: 'replicate', model, costInr: costFor('replicate', model, { image: out.length }) } }
}

async function storeImage(deps: ImageRouterDeps, bytes: Buffer, mime: string, width: number, height: number): Promise<GeneratedImageRef> {
  const id = await deps.files.put({ bytes, mime }, deps.ttlSec)
  return { url: `${deps.fileBaseUrl || ''}/v1/files/${id}`, width, height, mime }
}

export async function readImageCache(redis: Redis, key: string): Promise<Omit<ImageGenerateResponse, 'latencyMs' | 'cache'> | null> {
  const raw = await redis.get(key).catch(() => null)
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

async function writeImageCache(redis: Redis, key: string, value: ImageGenerateResponse, ttlSec: number): Promise<void> {
  const { latencyMs, cache, ...rest } = value
  await redis.set(key, JSON.stringify(rest), 'EX', ttlSec).catch(() => undefined)
}

// ── Video ────────────────────────────────────────────────────────────────────
export interface VideoRouterDeps {
  providers: Partial<Record<VideoProviderName, MediaProvider>>
  order: VideoProviderName[] | (() => VideoProviderName[])
  jobs: VideoJobStore
  files: FileStore
  fileBaseUrl?: string
  models?: ModelSource
}

export async function handleVideoStart(req: VideoGenerateRequest, deps: VideoRouterDeps): Promise<VideoStartResponse> {
  const p = parseVideoRequest(req, deps.models)
  const route = videoRoute(req, listOf(deps.order)).filter(name => deps.providers[name]?.configured() && !registry.isDisabled(name))
  if (!route.length) throw new NotConfiguredError('no video provider configured')
  const tried: { provider: string; error: string }[] = []
  for (const name of route) {
    const provider = deps.providers[name]!
    try {
      if (!provider.startVideo) throw new ProviderError(name, 'no video support')
      const start = await provider.startVideo({ ...p, model: p.models?.[name] })
      const state = await deps.jobs.create({
        provider: name,
        model: start.model,
        opId: start.opId,
        durationSec: start.durationSec,
        aspect: start.aspect ?? p.aspect,
        namespace: p.namespace,
        prompt: p.prompt,
        imageUrl: p.imageUrl,
      })
      const estimatedCostInr = costFor(name, start.model, { video_second: start.durationSec })
      return { jobId: state.jobId, provider: name, model: start.model, estimatedCostInr }
    } catch (err) {
      tried.push({ provider: name, error: err instanceof Error ? err.message : String(err) })
    }
  }
  throw new UpstreamError('video job failed to start on all providers', tried)
}

export async function readVideoJob(id: string, deps: VideoRouterDeps): Promise<VideoJobResponse> {
  const state = await deps.jobs.get(id)
  if (!state) throw new ValidationError('unknown job')
  return toResponse(state, deps.fileBaseUrl)
}

/** Advance one open job: polls the provider, stores bytes, finalises cost. */
export async function advanceVideoJob(id: string, deps: VideoRouterDeps): Promise<VideoJobResponse> {
  const state = await deps.jobs.get(id)
  if (!state) throw new ValidationError('unknown job')
  if (state.status === 'done' || state.status === 'failed') return toResponse(state, deps.fileBaseUrl)
  const provider = deps.providers[state.provider]
  if (!provider?.pollVideo) {
    const failed = await deps.jobs.update(id, { status: 'failed', error: `provider ${state.provider} not available` })
    return toResponse(failed ?? state, deps.fileBaseUrl)
  }
  try {
    if (state.status === 'queued') await deps.jobs.update(id, { status: 'running' })
    const poll = await provider.pollVideo(state.opId, state.model)
    if (poll.error) {
      const failed = await deps.jobs.update(id, { status: 'failed', error: poll.error })
      return toResponse(failed ?? state, deps.fileBaseUrl)
    }
    if (!poll.done || !poll.result) return toResponse((await deps.jobs.get(id)) ?? state, deps.fileBaseUrl)
    const fileId = await deps.files.put({ bytes: poll.result.bytes, mime: poll.result.mime })
    const result = resultFrom(poll.result, fileId, state.durationSec, state.aspect)!
    const costInr = costFor(state.provider, state.model, { video_second: result.durationSec })
    const done = await deps.jobs.update(id, {
      status: 'done', result,
      usage: { units: result.durationSec, unitType: 'video_second', costInr },
    })
    return toResponse(done ?? state, deps.fileBaseUrl)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const failed = await deps.jobs.update(id, { status: 'failed', error: msg })
    return toResponse(failed ?? state, deps.fileBaseUrl)
  }
}

export { createVideoJobStore }
