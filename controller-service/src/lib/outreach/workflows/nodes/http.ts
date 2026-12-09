import { lookup as dnsLookup } from 'node:dns/promises'
import https from 'node:https'
import { isIP } from 'node:net'
import { HTTP_METHODS } from '../node-manifest/connectors'
import { currentRunLog } from '../run-log'
import { redact, redactHeaders, redactString, redactUrl } from '../redact'
import { resolveSecrets } from '../secrets'
import { applyAuth, ConnectionError, loadConnection, resolveUrl, scrubSecrets, type Connection, type TokenFetch } from '../connections'
import { errText } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// http.request: n8n, Zapier or your own API. https only, the host's addresses must all be public (checked after DNS,
// and the connection is pinned to the address that was checked), 10 s, a 64 KB answer at most, no redirects.

export const HTTP_TIMEOUT_MS = 10_000
export const MAX_RESPONSE_BYTES = 64 * 1024

export class HttpRefused extends Error {
  constructor(public code: string, message: string) {
    super(message)
    this.name = 'HttpRefused'
  }
}

const v4 = (ip: string): number[] => ip.split('.').map(Number)

/** Loopback, private, link-local (incl. cloud metadata 169.254.169.254), CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) {
    const [a, b, c] = v4(ip)
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    )
  }
  if (kind === 6) {
    const s = ip.toLowerCase()
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPrivateAddress(mapped[1])
    const hexMapped = s.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    if (hexMapped) {
      const hi = parseInt(hexMapped[1], 16)
      const lo = parseInt(hexMapped[2], 16)
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`)
    }
    return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || s.startsWith('64:ff9b:') || s.startsWith('2001:db8') || s.startsWith('100:')
  }
  return true
}

export type Lookup = (host: string) => Promise<{ address: string; family: number }[]>
const defaultLookup: Lookup = host => dnsLookup(host, { all: true, verbatim: true })

/** The https URL and the one public address to connect to; throws HttpRefused for anything else. */
export async function vetUrl(raw: string, lookup: Lookup = defaultLookup): Promise<{ url: URL; address: string; family: number }> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new HttpRefused('bad_url', 'Not a valid URL')
  }
  if (url.protocol !== 'https:') throw new HttpRefused('not_https', 'Only https URLs are allowed')
  if (url.username || url.password) throw new HttpRefused('credentials_in_url', 'Put credentials in a header, not the URL')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) throw new HttpRefused('private_address', 'That host is not public')
  let addrs: { address: string; family: number }[]
  if (isIP(host)) addrs = [{ address: host, family: isIP(host) }]
  else {
    try {
      addrs = await lookup(host)
    } catch {
      throw new HttpRefused('dns_failed', 'The host could not be found')
    }
  }
  if (!addrs.length) throw new HttpRefused('dns_failed', 'The host could not be found')
  if (addrs.some(a => isPrivateAddress(a.address))) throw new HttpRefused('private_address', 'That host resolves to a private address')
  return { url, address: addrs[0].address, family: addrs[0].family }
}

interface RawResponse {
  status: number
  body: string
  truncated: boolean
}

export function send(target: { url: URL; address: string; family: number }, method: string, body: string | null, extraHeaders: Record<string, string> = {}, signal?: AbortSignal): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        method,
        hostname: target.url.hostname.replace(/^\[|\]$/g, ''),
        port: target.url.port || 443,
        path: `${target.url.pathname}${target.url.search}`,
        servername: isIP(target.url.hostname.replace(/^\[|\]$/g, '')) ? undefined : target.url.hostname,
        headers: { 'user-agent': 'JeffiStores-Workflow/1', accept: 'application/json', ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}), ...extraHeaders },
        // Pin the connection to the address that was vetted, so a second DNS answer cannot swap in a private one.
        lookup: (_h: string, o: { all?: boolean }, cb: any) => (o?.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family)),
        timeout: HTTP_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      },
      res => {
        const chunks: Buffer[] = []
        let size = 0
        let truncated = false
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > MAX_RESPONSE_BYTES) {
            truncated = true
            chunks.push(c.subarray(0, c.length - (size - MAX_RESPONSE_BYTES)))
            res.destroy()
            return
          }
          chunks.push(c)
        })
        res.on('close', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), truncated }))
        res.on('error', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), truncated }))
      }
    )
    req.on('timeout', () => req.destroy(new HttpRefused('timeout', 'The request timed out')))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

/** The run as JSON for the receiving system: the input item, the run and the recipient's masked number; no contact row, no credentials. */
export function requestBody(ctx: Pick<NodeContext, 'run' | 'contact' | 'workflow' | 'node'>, extra: Record<string, unknown>): Record<string, unknown> {
  const digits = String(ctx.contact?.phone ?? '').replace(/\D/g, '')
  return {
    ...extra,
    workflow: { id: ctx.workflow.id, slug: ctx.workflow.slug },
    input: ctx.run.context.trigger.data ?? {},
    run: { id: ctx.run.id, workflowId: ctx.workflow.id, node: ctx.node.id, trigger: ctx.run.context.trigger, vars: ctx.run.context.vars, nodes: ctx.run.context.nodes },
    recipient: { phone: digits ? `••••${digits.slice(-4)}` : '' },
  }
}

const FORBIDDEN_HEADERS = new Set(['host', 'content-length', 'transfer-encoding', 'connection'])
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const SECRET_TOKEN = /\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}/g
const MAX_HEADERS = 20
const MAX_HEADER_VALUE = 2000
const MAX_LOG_BODY = 16 * 1024

export const stripSecretTokens = (s: string): string => s.replace(SECRET_TOKEN, '')

/** Checked header names and values with {{secrets.NAME}} resolved; the secret values come back for the log's redaction. */
export async function buildHeaders(raw: unknown): Promise<{ headers: Record<string, string>; secrets: string[] }> {
  if (raw == null || raw === '') return { headers: {}, secrets: [] }
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new HttpRefused('bad_header', 'Headers must be name and value pairs')
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > MAX_HEADERS) throw new HttpRefused('bad_header', `At most ${MAX_HEADERS} headers`)
  const checked: [string, string][] = []
  const names = new Set<string>()
  for (const [k, v] of entries) {
    const name = k.trim()
    if (!HEADER_NAME.test(name)) throw new HttpRefused('bad_header', `Bad header name: ${k.slice(0, 40)}`)
    if (FORBIDDEN_HEADERS.has(name.toLowerCase())) throw new HttpRefused('bad_header', `The ${name} header cannot be set`)
    const value = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null
    if (value === null || value.length > MAX_HEADER_VALUE || /[\r\n\0]/.test(value)) throw new HttpRefused('bad_header', `Bad value for header ${name}`)
    names.add(name.toLowerCase())
    checked.push([name.toLowerCase(), value])
  }
  if (names.size !== checked.length) throw new HttpRefused('bad_header', 'A header is set twice')
  const wanted = [...new Set(checked.flatMap(([, v]) => [...v.matchAll(SECRET_TOKEN)].map(m => m[1])))]
  const found: Record<string, string> = wanted.length ? resolveSecrets(wanted) : {}
  const missing = wanted.find(n => typeof found[n] !== 'string')
  if (missing) throw new HttpRefused(`missing_secret:${missing}`, `The secret ${missing} is not set: add WORKFLOW_SECRET_${missing} to the platform secrets`)
  const headers: Record<string, string> = {}
  for (const [name, value] of checked) headers[name] = value.replace(SECRET_TOKEN, (_m, n: string) => found[n])
  return { headers, secrets: Object.values(found) }
}

const logBody = (text: string | null, o: { secrets: string[] }): unknown => {
  if (text == null || text === '') return undefined
  if (text.length <= MAX_LOG_BODY) {
    try {
      return redact(JSON.parse(text), { ...o, maskPhones: true })
    } catch {
      /* plain text */
    }
  }
  const s = redactString(text, { ...o, maskPhones: true })
  return s.length > MAX_LOG_BODY ? `${s.slice(0, MAX_LOG_BODY)}…[truncated]` : s
}

/** Token requests of an OAuth2 connection go through the same vetting, pinning and size limit as any other call. */
export const httpTokenFetch: TokenFetch = {
  async post(tokenUrl, form) {
    const target = await vetUrl(tokenUrl)
    const res = await send(target, 'POST', form, { 'content-type': 'application/x-www-form-urlencoded' })
    if (res.truncated) throw new HttpRefused('response_too_large', 'The token answer was too large')
    return { status: res.status, body: res.body }
  },
}

const MAX_TEST_EXCERPT = 500

export interface ConnectionTestResult {
  ok: boolean
  status: number
  ms: number
  bodyExcerpt: string
  error?: string
}

/** The Test button: a GET to `rawUrl` (or the base URL) with the connection's auth. Everything returned is redacted. */
export async function testConnection(conn: Connection, rawUrl?: string, fetcher: TokenFetch = httpTokenFetch): Promise<ConnectionTestResult> {
  const started = Date.now()
  let secrets: string[] = []
  const done = (r: Omit<ConnectionTestResult, 'ms' | 'bodyExcerpt'> & { body?: string }): ConnectionTestResult => ({
    ok: r.ok,
    status: r.status,
    ms: Date.now() - started,
    bodyExcerpt: redactString(scrubSecrets(r.body ?? '', secrets), { secrets, maskPhones: true }).slice(0, MAX_TEST_EXCERPT),
    ...(r.error ? { error: redactString(r.error, { secrets }) } : {}),
  })
  try {
    const target = await vetUrl(resolveUrl(conn, rawUrl?.trim() || conn.settings.baseUrl || ''))
    const auth = await applyAuth(conn, { url: target.url, method: 'GET', body: null }, fetcher)
    secrets = auth.secrets
    for (const [k, v] of auth.query) target.url.searchParams.set(k, v)
    const res = await send(target, 'GET', null, auth.headers)
    return done({ ok: res.status >= 200 && res.status < 300, status: res.status, body: res.body, ...(res.truncated ? { error: 'response_too_large' } : {}) })
  } catch (e) {
    return done({ ok: false, status: 0, error: e instanceof HttpRefused || e instanceof ConnectionError ? `${e.code}: ${e.message}` : errText(e) })
  }
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Query parameters from name and value pairs; a secret token is dropped, as in the URL. */
function addQuery(url: URL, raw: unknown): void {
  if (!isMap(raw)) return
  for (const [k, v] of Object.entries(raw)) {
    const name = k.trim()
    if (!name || v == null || typeof v === 'object') continue
    url.searchParams.append(name, stripSecretTokens(String(v)))
  }
}

/**
 * The body this request sends, and its content type when it is not JSON. `bodyMode` is read as saved: a node from before it existed
 * has none and sends the run as JSON (a POST, PUT or PATCH), as it always did. A GET or DELETE has no body.
 */
function bodyOf(ctx: NodeContext, method: string): { body: string | null; contentType?: string } {
  if (method === 'GET' || method === 'DELETE') return { body: null }
  const saved = (ctx.node?.config as Record<string, unknown> | undefined)?.bodyMode
  const mode = typeof saved === 'string' && saved ? saved : 'envelope'
  if (mode === 'none') return { body: null }
  if (mode === 'envelope') {
    const extra = (isMap(ctx.config.body) ? JSON.parse(stripSecretTokens(JSON.stringify(ctx.config.body))) : {}) as Record<string, unknown>
    return { body: JSON.stringify(requestBody(ctx, extra)) }
  }
  if (mode === 'json') {
    let v: unknown = ctx.config.json
    if (typeof v === 'string') {
      if (!v.trim()) return { body: null }
      try {
        v = JSON.parse(v)
      } catch {
        throw new HttpRefused('bad_json', 'The JSON body is not valid JSON')
      }
    }
    return v == null ? { body: null } : { body: stripSecretTokens(JSON.stringify(v)) }
  }
  if (mode === 'form') {
    const form = new URLSearchParams()
    if (isMap(ctx.config.body)) for (const [k, v] of Object.entries(ctx.config.body)) if (k.trim() && v != null && typeof v !== 'object') form.append(k.trim(), stripSecretTokens(String(v)))
    return { body: form.toString(), contentType: 'application/x-www-form-urlencoded' }
  }
  if (mode === 'raw') {
    const type = String(ctx.config.contentType || 'text/plain').replace(/[\r\n\0]/g, '').slice(0, 100)
    return { body: stripSecretTokens(String(ctx.config.raw ?? '')), contentType: type }
  }
  throw new HttpRefused('bad_body_mode', 'Unknown body type')
}

export const httpRequest: NodeExecutor = {
  async execute(ctx) {
    const wanted = String(ctx.config.method || 'POST').toUpperCase()
    const method = (HTTP_METHODS as readonly string[]).includes(wanted) ? wanted : 'POST'
    const started = Date.now()
    const log = currentRunLog()
    let rawUrl = stripSecretTokens(String(ctx.config.url ?? ''))
    const connectionId = typeof ctx.config.connectionId === 'string' ? ctx.config.connectionId.trim() : ''
    let secrets: string[] = []
    let reqHeaders: Record<string, string> = {}
    let reqBody: string | null = null
    let status: number | null = null
    let resBody: string | null = null
    let failure: string | null = null
    const note = () => {
      if (!log) return
      try {
        const o = { secrets, maskPhones: true }
        const host = (() => {
          try {
            const u = new URL(rawUrl)
            return `${u.host}${u.pathname}`
          } catch {
            return rawUrl.slice(0, 80)
          }
        })()
        const bad = failure !== null
        log.add({
          level: bad ? 'error' : status !== null && status >= 400 ? 'warn' : 'info',
          kind: 'http',
          message: bad ? `${method} ${host} failed: ${failure}` : `${method} ${host} → ${status}`,
          durationMs: Date.now() - started,
          data: { method, url: redactUrl(rawUrl, o), status, ...(bad ? { error: failure } : {}), request: { headers: redactHeaders(reqHeaders, o), body: logBody(reqBody, { secrets }) }, response: { body: logBody(resBody, { secrets }) } },
        })
      } catch {
        /* logging never breaks a run */
      }
    }
    try {
      let conn: Connection | null = null
      if (connectionId) {
        conn = await loadConnection(connectionId)
        if (!conn) throw new HttpRefused('connection_missing', 'The connection no longer exists')
        rawUrl = resolveUrl(conn, rawUrl)
      }
      const target = await vetUrl(rawUrl)
      addQuery(target.url, ctx.config.query)
      const built = await buildHeaders(ctx.config.headers)
      reqHeaders = built.headers
      secrets = built.secrets
      log?.addSecrets(secrets)
      const made = bodyOf(ctx, method)
      reqBody = made.body
      if (made.contentType && !reqHeaders['content-type']) reqHeaders = { ...reqHeaders, 'content-type': made.contentType }
      if (conn) {
        // Applied at send time; the secret values and any fetched token only go to the redaction list.
        const auth = await applyAuth(conn, { url: target.url, method, body: reqBody }, httpTokenFetch)
        reqHeaders = { ...reqHeaders, ...auth.headers }
        for (const [k, v] of auth.query) target.url.searchParams.set(k, v)
        secrets = [...secrets, ...auth.secrets]
        log?.addSecrets(auth.secrets)
      }
      const res = await send(target, method, reqBody, reqHeaders, ctx.signal)
      status = res.status
      resBody = res.body
      if (res.truncated) {
        failure = 'response_too_large'
        note()
        return { kind: 'next', port: 'error', output: { ok: false, status: res.status, error: 'response_too_large' } }
      }
      let parsed: unknown = res.body
      try {
        parsed = res.body ? JSON.parse(res.body) : null
      } catch {
        /* a plain-text answer is kept as text */
      }
      const output = { ok: res.status >= 200 && res.status < 300, status: res.status, body: scrubSecrets(parsed, secrets) }
      note()
      return res.status >= 200 && res.status < 300 ? { kind: 'next', port: 'ok', output } : { kind: 'next', port: 'error', output: { ...output, error: `http_${res.status}` } }
    } catch (e) {
      const refused = e instanceof HttpRefused || e instanceof ConnectionError ? e : null
      failure = redactString(refused ? refused.code : errText(e), { secrets })
      note()
      return { kind: 'next', port: 'error', output: { ok: false, error: failure, ...(refused ? { message: redactString(refused.message, { secrets }) } : {}) } }
    }
  },
}
