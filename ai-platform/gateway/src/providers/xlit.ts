import { CONFIG } from '../config'
import type { TransliterateRequest, TransliterateResponse } from '../../../sdk/types'
import { TRANSLATE_MAX_CHARS, TRANSLATE_MAX_SEGMENTS, TranslateError, translateProbe } from './mt'

// Transliteration (IndicXlit, in the translation sidecar beside IndicTrans2) behind /v1/transliterate: romanised
// "Tanglish" or "Hinglish" into the language's own script, so the translation model can read it. Free to the store.
// The sidecar answers 503 until it has the model (XLIT_ENABLED), which callers treat as "use the AI engine instead".

const LANGUAGE = /^[a-z]{2,3}$/
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string')

export function parseTransliterateRequest(body: any): TransliterateRequest {
  const { lang, segments } = body ?? {}
  if (typeof lang !== 'string' || !LANGUAGE.test(lang)) throw new TranslateError(400, 'lang (a language code) is required')
  if (!isStrings(segments) || !segments.length) throw new TranslateError(400, 'segments (strings) are required')
  if (segments.length > TRANSLATE_MAX_SEGMENTS || segments.reduce((n, s) => n + s.length, 0) > TRANSLATE_MAX_CHARS) {
    throw new TranslateError(400, `at most ${TRANSLATE_MAX_SEGMENTS} segments and ${TRANSLATE_MAX_CHARS} characters`)
  }
  return { lang, segments }
}

export async function runTransliterate(req: TransliterateRequest, timeoutMs = CONFIG.translateTimeoutMs): Promise<TransliterateResponse> {
  if (translateProbe.isOpen()) throw new TranslateError(503, `transliteration is down (${translateProbe.status().reason}); retry once it recovers`)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let status: number
  let raw: string
  try {
    const res = await fetch(`${CONFIG.translateUrl}/transliterate`, {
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
      ? `transliteration timed out after ${timeoutMs / 1000}s`
      : `transliteration unreachable: ${e?.cause?.code || e?.message || e}`)
  } finally {
    clearTimeout(timer)
  }
  let body: { transliterations?: unknown; model?: unknown; detail?: unknown } | null = null
  try { body = JSON.parse(raw) } catch {}
  if (status === 400) throw new TranslateError(400, typeof body?.detail === 'string' ? body.detail : 'transliteration rejected the request')
  if (status !== 200 || !isStrings(body?.transliterations) || body.transliterations.length !== req.segments.length) {
    // 501 is "no model in this image": not a failure of the sidecar, so the breaker is left alone.
    if (status >= 502) translateProbe.recordFailure()
    throw new TranslateError(503, `transliteration HTTP ${status}: ${raw.slice(0, 200)}`)
  }
  return { transliterations: body.transliterations, model: String(body.model || 'indicxlit') }
}
