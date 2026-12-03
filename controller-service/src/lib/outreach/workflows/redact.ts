export const REDACTED = '[redacted]'

export interface RedactOptions {
  /** Exact secret values to blank wherever they appear (length >= 4). */
  secrets?: readonly string[]
  maskPhones?: boolean
}

const MAX_DEPTH = 12
const CRED_SUBSTR = ['password', 'passwd', 'secret', 'token', 'api_key', 'apikey', 'authorization', 'cookie', 'session', 'signature', 'credential', 'private_key', 'privatekey', 'access_key', 'client_secret', 'bearer']
const CRED_SEGMENT = new Set(['auth', 'sig', 'otp', 'pwd', 'jwt'])
// Token counts are not credentials.
const COUNT_KEY = /^(?:[a-z0-9_]*_)?(?:input|output|prompt|completion|total|max|cached?|reasoning|used)_tokens?$|^tokens(?:_(?:used|count|left|total))?$|^token_(?:count|usage|limit|budget)$/

const norm = (k: string): string => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_')

export function isCredentialKey(key: string): boolean {
  const k = norm(key)
  if (!k || COUNT_KEY.test(k)) return false
  if (CRED_SUBSTR.some(s => k.includes(s))) return true
  return k.split('_').some(seg => CRED_SEGMENT.has(seg))
}

const mask4 = (digits: string): string => `••••${digits.slice(-4)}`

export function redactString(s: string, o: RedactOptions = {}): string {
  let out = String(s)
  const secrets = (o.secrets ?? []).filter(v => typeof v === 'string' && v.length >= 4).sort((a, b) => b.length - a.length)
  for (const v of secrets) if (out.includes(v)) out = out.split(v).join(REDACTED)
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{4,}/gi, (_m, scheme: string) => `${scheme} ${REDACTED}`)
  out = out.replace(/eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, REDACTED)
  if (o.maskPhones) {
    out = out.replace(/\+\d[\d\s-]{8,18}\d/g, m => (m.replace(/\D/g, '').length >= 10 ? mask4(m.replace(/\D/g, '')) : m))
    out = out.replace(/(?<![\d.])\d{10,15}(?![\d.])/g, m => mask4(m))
  }
  return out
}

export function redact<T>(value: T, o: RedactOptions = {}): T {
  const seen = new WeakMap<object, unknown>()
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') return redactString(v, o)
    if (v === null || typeof v !== 'object') return v
    if (v instanceof Date) return v.toISOString()
    if (depth >= MAX_DEPTH) return '[truncated]'
    if (seen.has(v)) return seen.get(v)
    if (Array.isArray(v)) {
      const arr: unknown[] = []
      seen.set(v, arr)
      for (const x of v) arr.push(walk(x, depth + 1))
      return arr
    }
    const obj: Record<string, unknown> = {}
    seen.set(v, obj)
    const src = v instanceof Error ? { name: v.name, message: v.message } : (v as Record<string, unknown>)
    for (const [k, x] of Object.entries(src)) obj[k] = isCredentialKey(k) && x != null && x !== '' ? REDACTED : walk(x, depth + 1)
    return obj
  }
  return walk(value, 0) as T
}

export function redactUrl(url: string, o: RedactOptions = {}): string {
  try {
    const u = new URL(url)
    const parts: string[] = []
    u.searchParams.forEach((val, name) => {
      const n = norm(name)
      const cred = isCredentialKey(name) || n === 'key' || n === 'code'
      parts.push(`${encodeURIComponent(name)}=${cred && val !== '' ? REDACTED : encodeURIComponent(val)}`)
    })
    const clean = `${u.protocol}//${u.host}${u.pathname}${parts.length ? `?${parts.join('&')}` : ''}${u.hash}`
    return redactString(clean, o)
  } catch {
    return redactString(String(url), o)
  }
}

const SENSITIVE_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie', 'x-api-key'])
const SENSITIVE_HEADER_PART = /token|secret|key|auth|signature|password|session/

export function redactHeaders(h: unknown, o: RedactOptions = {}): Record<string, string> {
  const pairs: [string, string][] = []
  try {
    if (h && typeof (h as Headers).forEach === 'function' && !Array.isArray(h)) (h as Headers).forEach((v, k) => pairs.push([k, String(v)]))
    else if (Array.isArray(h)) {
      for (const p of h) if (Array.isArray(p) && p.length >= 2) pairs.push([String(p[0]), String(p[1])])
    } else if (h && typeof h === 'object') {
      for (const [k, v] of Object.entries(h)) if (v != null) pairs.push([k, Array.isArray(v) ? v.join(', ') : String(v)])
    }
  } catch {
    /* unreadable headers are logged as none */
  }
  const out: Record<string, string> = {}
  for (const [k, v] of pairs) {
    const name = k.toLowerCase()
    out[name] = SENSITIVE_HEADERS.has(name) || SENSITIVE_HEADER_PART.test(name) ? REDACTED : redactString(v, o)
  }
  return out
}
