// What must never reach a log line or an exported span: credentials, tokens, cookies, emails and phone numbers.
// Pure. Rules are listed in infra/docs/plans/infra/OBSERVABILITY.md.

export const REDACTED = '[redacted]'

// Whole value dropped when the field's name says it is a credential or contact detail.
const SECRET_KEY =
  /(authorization|cookie|secret|password|passwd|token|signature|credentials|api[-_]?key|private[-_]?key|access[-_]?key)$|^(otp|pwd|pin|cvv|admin_sid|biz_sid)$/i
const PII_KEY = /(phone|mobile|msisdn|e[-_]?mail|whatsapp)([-_]?(number|no|address))?$/i

const SECRET_PARAMS =
  'token|access_token|refresh_token|id_token|key|api_key|apikey|client_secret|secret|password|otp|sig|signature|auth|x-amz-signature|x-amz-credential|x-amz-security-token'

// Order matters: connection-string passwords before emails, emails before phone numbers.
const PATTERNS: [RegExp, string][] = [
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@"']*:[^/\s@"']+@/gi, `$1${REDACTED}@`],
  [/\beyJ[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}/g, '[jwt]'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/g, `$1 ${REDACTED}`],
  [/\b(?:jk_live_|jk_test_|sk-ant-|sk-|sk_live_|sk_test_|rk_live_|rzp_live_|rzp_test_|ghp_|github_pat_|xox[abprs]-|whsec_|SG\.|AIza|EAA)[A-Za-z0-9_.-]{16,}/g, '[key]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[key]'],
  [new RegExp(`([?&](?:${SECRET_PARAMS})=)[^&#\\s"']+`, 'gi'), `$1${REDACTED}`],
  [/\b((?:access_|refresh_|id_)?token|api[_-]?key|client_secret|secret|password|passwd|otp|signature)=([^&\s"',;[]+)/gi, `$1=${REDACTED}`],
  [/"((?:access_|refresh_|id_)?token|password|secret|api_?key|client_secret|otp|authorization|cookie)"\s*:\s*"[^"]*"/gi, `"$1":"${REDACTED}"`],
  [/[A-Za-z0-9._+-]+%40[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[email]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[email]'],
  [/(?<![\w+])(?:\+|%2B)\d(?:[ -]?\d){7,14}(?!\d)/gi, '[phone]'],
  // Indian mobiles written without "+". Not after "-" or "." so order numbers and decimals survive.
  [/(?<![\w.-])(?:(?:91|0)[ -]?)?[6-9]\d{4}[ -]?\d{5}(?![\w-]|\.\d)/g, '[phone]'],
]

const MAX_STRING = 8000
const MAX_DEPTH = 5

const applyPatterns = (s: string) => PATTERNS.reduce((out, [re, to]) => out.replace(re, to), s)

// Path segments that are a capability on their own (document links, short links, reset links).
const CAPABILITY_PATH = /\/(view|s|d|reset-password|unsubscribe|invite|magic-link)\/[^/?#\s]{6,}/g

function isOpaque(segment: string): boolean {
  if (/^[0-9a-f]{32,}$/i.test(segment)) return true
  return segment.length >= 24 && /^[\w.~:=%-]+$/.test(segment) && /[a-z]/.test(segment) && /[A-Z]/.test(segment) && /\d/.test(segment)
}

function redactPath(url: string): string {
  const cut = url.search(/[?#]/)
  const path = cut < 0 ? url : url.slice(0, cut)
  const rest = cut < 0 ? '' : url.slice(cut)
  const clean = path
    .replace(CAPABILITY_PATH, `/$1/${REDACTED}`)
    .split('/')
    .map(s => (isOpaque(s) ? '[token]' : s))
    .join('/')
  // `code` is an OAuth code in a URL but an error code in prose, so only URLs lose it.
  return clean + rest.replace(/([?&]code=)[^&#]+/gi, `$1${REDACTED}`)
}

/** Blanks the path segments a route declares as :token or :code, whatever the value looks like. */
export function redactRoute(url: string, route: string | undefined): string {
  if (!route || !/\/:(token|code)\b/.test(route)) return url
  const names = route.split('/')
  const cut = url.search(/[?#]/)
  const path = cut < 0 ? url : url.slice(0, cut)
  const parts = path.split('/').map((s, i) => (/^:(token|code)\b/.test(names[i] ?? '') ? REDACTED : s))
  return parts.join('/') + (cut < 0 ? '' : url.slice(cut))
}

/** Free text, including any URLs inside it. */
export function redactString(value: string): string {
  const s = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}...` : value
  return applyPatterns(s.replace(/\bhttps?:\/\/[^\s"'<>]+/g, redactPath))
}

/** A URL or a bare request path. */
export function redactUrl(url: string): string {
  return applyPatterns(redactPath(url))
}

export function redactField(key: string, value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value != null && typeof value !== 'boolean' && (SECRET_KEY.test(key) || PII_KEY.test(key))) return REDACTED
  if (typeof value === 'string' && /^(url|path|href)$/i.test(key)) return redactUrl(value)
  return redactValue(value, depth, seen)
}

export function redactError(err: Error, depth = 0, seen = new WeakSet<object>()): Record<string, unknown> {
  const e = err as Error & Record<string, unknown>
  const out: Record<string, unknown> = {
    type: e.name,
    message: redactString(String(e.message ?? '')),
    stack: e.stack ? redactString(e.stack) : undefined,
  }
  // pg and provider errors carry the useful part outside `message`; Next's digest is the reference a fault page shows.
  for (const k of ['code', 'status', 'statusCode', 'detail', 'constraint', 'table', 'cause', 'digest']) {
    if (e[k] !== undefined && depth < MAX_DEPTH) out[k] = redactValue(e[k], depth + 1, seen)
  }
  return out
}

export function redactValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return redactString(value)
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return String(value)
  if (typeof value !== 'object') return `[${typeof value}]`
  if (ArrayBuffer.isView(value)) return `[bytes ${value.byteLength}]`
  if (value instanceof Date) return value
  if (seen.has(value)) return '[circular]'
  if (depth >= MAX_DEPTH) return '[deep]'
  seen.add(value)
  let out: unknown
  const json = (value as { toJSON?: unknown }).toJSON
  if (value instanceof Error) out = redactError(value, depth, seen)
  else if (typeof json === 'function') out = redactValue(json.call(value), depth + 1, seen)
  else if (Array.isArray(value)) out = value.slice(0, 50).map(v => redactValue(v, depth + 1, seen))
  else if (value instanceof Map || value instanceof Set) out = `[${value.constructor.name} ${value.size}]`
  else out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactField(k, v, depth + 1, seen)]))
  seen.delete(value)
  return out
}
