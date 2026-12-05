export const RETRY_STATUSES = new Set([408, 429, 502, 503, 504])
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const KEY_HEADERS = ['idempotency-key', 'x-idempotency-key']

function hasIdempotencyKey(headers: RequestInit['headers']): boolean {
  if (!headers) return false
  const names = Array.isArray(headers)
    ? headers.map(h => h[0])
    : typeof (headers as Headers).forEach === 'function'
      ? KEY_HEADERS.filter(k => (headers as Headers).has(k))
      : Object.keys(headers)
  return names.some(n => KEY_HEADERS.includes(String(n).toLowerCase()))
}

/** May this request be sent twice? A read by method, a write the caller marked safe or gave a key. */
export function isRepeatable(init: RequestInit, idempotent?: boolean): boolean {
  // A streamed body is consumed by the first attempt.
  if (typeof (init.body as { getReader?: unknown } | null | undefined)?.getReader === 'function') return false
  if (idempotent !== undefined) return idempotent
  return IDEMPOTENT_METHODS.has((init.method ?? 'GET').toUpperCase()) || hasIdempotencyKey(init.headers)
}

/** Retry-After as milliseconds (seconds or an HTTP date), or null. */
export function retryAfterMs(value: string | null | undefined, now = Date.now()): number | null {
  const v = value?.trim()
  if (!v) return null
  if (/^\d+$/.test(v)) return Number(v) * 1000
  const at = Date.parse(v)
  return Number.isNaN(at) ? null : Math.max(0, at - now)
}

/** Exponential backoff with full jitter; `attempt` is 0 for the first retry. */
export function backoffMs(attempt: number, baseMs: number, maxMs: number, random = Math.random): number {
  return Math.round(random() * Math.min(maxMs, baseMs * 2 ** attempt))
}
