import { CONFIG } from '../config'
import type { TranslateRequest, TranslateResponse } from '../../../sdk/types'
import { BackendProbe, httpCheck } from '../razer-health'

// Machine translation sidecar (ai-platform/translate: IndicTrans2) behind /v1/translate. Free to the store: no usage
// or price comes back, so there is nothing to meter, and no model provider is ever a fallback.

export const TRANSLATE_MAX_SEGMENTS = 64
export const TRANSLATE_MAX_CHARS = 40_000
const MAX_KEEP = 50
const MAX_KEEP_CHARS = 200
const LANGUAGE = /^[a-z]{2,3}$/

/** 400: the request is wrong (or a language it has no model for). 503: the sidecar is down or failed. */
export class TranslateError extends Error {
  constructor(readonly status: 400 | 503, message: string) { super(message) }
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string')

export function parseTranslateRequest(body: any): TranslateRequest {
  const { source, target, segments, keep } = body ?? {}
  for (const code of [source, target]) {
    if (typeof code !== 'string' || !LANGUAGE.test(code)) throw new TranslateError(400, 'source and target language codes are required')
  }
  if (!isStrings(segments) || !segments.length) throw new TranslateError(400, 'segments (strings) are required')
  if (segments.length > TRANSLATE_MAX_SEGMENTS || segments.reduce((n, s) => n + s.length, 0) > TRANSLATE_MAX_CHARS) {
    throw new TranslateError(400, `at most ${TRANSLATE_MAX_SEGMENTS} segments and ${TRANSLATE_MAX_CHARS} characters`)
  }
  if (keep !== undefined && (!isStrings(keep) || keep.length > MAX_KEEP || keep.some(k => k.length > MAX_KEEP_CHARS))) {
    throw new TranslateError(400, `keep must be at most ${MAX_KEEP} short strings`)
  }
  return { source, target, segments, ...(keep?.length ? { keep } : {}) }
}

/** The sidecar's circuit breaker (probed on the razer cadence; see razer-health.ts). */
export const translateProbe = new BackendProbe('translate', httpCheck(`${CONFIG.translateUrl}/health?ready=1`, CONFIG.ollamaHealthTimeoutMs), {
  intervalMs: CONFIG.razerProbeIntervalMs,
  failures: CONFIG.razerBreakerFailures,
})

export async function runTranslate(req: TranslateRequest, timeoutMs = CONFIG.translateTimeoutMs): Promise<TranslateResponse> {
  if (translateProbe.isOpen()) throw new TranslateError(503, `translation is down (${translateProbe.status().reason}); retry once it recovers`)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let status: number
  let raw: string
  try {
    const res = await fetch(`${CONFIG.translateUrl}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      signal: ctrl.signal,
    })
    status = res.status
    raw = await res.text()
  } catch (e: any) {
    translateProbe.recordFailure()
    throw new TranslateError(503, e?.name === 'AbortError'
      ? `translation timed out after ${timeoutMs / 1000}s`
      : `translation unreachable: ${e?.cause?.code || e?.message || e}`)
  } finally {
    clearTimeout(timer)
  }
  let body: { translations?: unknown; model?: unknown; detail?: unknown } | null = null
  try { body = JSON.parse(raw) } catch {}
  if (status === 400) throw new TranslateError(400, typeof body?.detail === 'string' ? body.detail : 'translation rejected the request')
  if (status !== 200 || !isStrings(body?.translations) || body.translations.length !== req.segments.length) {
    if (status >= 502) translateProbe.recordFailure()
    throw new TranslateError(503, `translation HTTP ${status}: ${raw.slice(0, 200)}`)
  }
  return { translations: body.translations, model: String(body.model || 'indictrans2') }
}
