// ctx.helpers.httpRequest for the items engine (HTTP Request, GraphQL, RSS): https only, public addresses only (checked
// after DNS and pinned), redirects re-checked hop by hop, connection auth applied at send time, 16 MB answer at most.

import https from 'node:https'
import { isIP } from 'node:net'
import { applyAuth, loadConnection, resolveUrl } from '../connections'
import { httpTokenFetch, HttpRefused, vetUrl } from '../net-guard'
import { currentRunLog } from '../run-log'
import { redactHeaders, redactUrl } from '../redact'
import { NodeError } from './errors'
import type { BinaryRef, HttpRequestOptions, HttpResponse } from './types'

const MAX_BYTES = 16 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 30_000

interface Raw {
  status: number
  headers: Record<string, string>
  body: Buffer
}

function sendOnce(target: { url: URL; address: string; family: number }, method: string, body: Buffer | null, headers: Record<string, string>, timeoutMs: number, signal?: AbortSignal): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const host = target.url.hostname.replace(/^\[|\]$/g, '')
    const req = https.request(
      {
        method,
        hostname: host,
        port: target.url.port || 443,
        path: `${target.url.pathname}${target.url.search}`,
        servername: isIP(host) ? undefined : host,
        headers: { 'user-agent': 'JeffiStores-Workflow/2', ...headers, ...(body ? { 'content-length': String(body.length) } : {}) },
        lookup: (_h: string, o: { all?: boolean }, cb: any) => (o?.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family)),
        timeout: timeoutMs,
        ...(signal ? { signal } : {}),
      },
      res => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > MAX_BYTES) {
            res.destroy(new HttpRefused('response_too_large', 'The answer is larger than 16 MB'))
            return
          }
          chunks.push(c)
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v ?? '')])), body: Buffer.concat(chunks) }))
        res.on('error', reject)
      }
    )
    req.on('timeout', () => req.destroy(new HttpRefused('timeout', `The request took longer than ${Math.round(timeoutMs / 1000)} s`)))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

const MIME_EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'text/csv': 'csv', 'application/zip': 'zip', 'application/json': 'json', 'text/plain': 'txt', 'text/html': 'html', 'application/xml': 'xml', 'text/xml': 'xml' }

function encodeBody(o: HttpRequestOptions): { body: Buffer | null; contentType?: string } {
  if (o.body === undefined || o.body === null || o.method === 'GET' || o.method === 'HEAD') return { body: null }
  const type = o.bodyType ?? (typeof o.body === 'string' ? 'raw' : 'json')
  if (type === 'json') return { body: Buffer.from(typeof o.body === 'string' ? o.body : JSON.stringify(o.body)), contentType: 'application/json' }
  if (type === 'form') {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries((o.body ?? {}) as Record<string, unknown>)) p.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''))
    return { body: Buffer.from(p.toString()), contentType: 'application/x-www-form-urlencoded' }
  }
  if (type === 'multipart') {
    const boundary = `----jeffi${Math.random().toString(16).slice(2)}`
    const parts: Buffer[] = []
    for (const [k, v] of Object.entries((o.body ?? {}) as Record<string, unknown>)) {
      const file = v && typeof v === 'object' && (v as BinaryRef).mimeType ? (v as BinaryRef) : null
      if (file) {
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"; filename="${file.fileName ?? 'file'}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`))
        parts.push(Buffer.from(file.data ?? '', 'base64'))
        parts.push(Buffer.from('\r\n'))
      } else parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')}\r\n`))
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`))
    return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` }
  }
  if (type === 'binary') {
    const file = o.body as BinaryRef
    return { body: Buffer.from(file?.data ?? '', 'base64'), contentType: file?.mimeType ?? 'application/octet-stream' }
  }
  return { body: Buffer.from(String(o.body)), contentType: o.contentType ?? 'text/plain' }
}

function appendQuery(url: URL, q: HttpRequestOptions['query']): void {
  for (const [k, v] of Object.entries(q ?? {})) {
    if (Array.isArray(v)) for (const x of v) url.searchParams.append(k, String(x))
    else if (v !== undefined && v !== null) url.searchParams.append(k, String(v))
  }
}

export async function itemsHttpRequest(o: HttpRequestOptions, signal?: AbortSignal): Promise<HttpResponse> {
  const started = Date.now()
  const method = (o.method || 'GET').toUpperCase()
  let rawUrl = String(o.url ?? '').trim()
  if (!rawUrl) throw new NodeError('The URL is empty')
  const conn = o.connectionId ? await loadConnection(o.connectionId) : null
  if (o.connectionId && !conn) throw new NodeError('The connection no longer exists')
  if (conn) rawUrl = resolveUrl(conn, rawUrl)
  const { body, contentType } = encodeBody({ ...o, method })
  let headers: Record<string, string> = Object.fromEntries(Object.entries(o.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]))
  if (contentType && !headers['content-type']) headers['content-type'] = contentType
  if (!headers.accept) headers.accept = 'application/json, text/plain, */*'
  const timeout = Math.min(o.timeoutMs ?? DEFAULT_TIMEOUT_MS, 300_000)
  const follow = o.followRedirects !== false
  const maxRedirects = Math.max(0, Math.min(o.maxRedirects ?? 21, 21))
  const secrets: string[] = []
  let raw: Raw | null = null
  let current = rawUrl
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const target = await vetUrl(current)
      if (hop === 0) appendQuery(target.url, o.query)
      let sendHeaders = headers
      if (conn && hop === 0) {
        const auth = await applyAuth(conn, { url: target.url, method, body: body?.toString('utf8') ?? null }, httpTokenFetch)
        sendHeaders = { ...headers, ...auth.headers }
        for (const [k, v] of auth.query) target.url.searchParams.set(k, v)
        secrets.push(...auth.secrets)
        currentRunLog()?.addSecrets(auth.secrets)
      }
      raw = await sendOnce(target, hop === 0 ? method : method === 'POST' || method === 'PUT' ? 'GET' : method, hop === 0 ? body : null, sendHeaders, timeout, signal)
      const loc = raw.headers.location
      if (follow && raw.status >= 300 && raw.status < 400 && loc) {
        current = new URL(loc, target.url).toString()
        // Credentials go to the first host only.
        headers = Object.fromEntries(Object.entries(headers).filter(([k]) => k !== 'authorization' && k !== 'cookie'))
        continue
      }
      break
    }
  } catch (e) {
    const msg = e instanceof HttpRefused ? e.message : (e as Error)?.message || 'The request failed'
    currentRunLog()?.add({ level: 'error', kind: 'http', message: `${method} ${redactUrl(rawUrl, { secrets })} failed: ${msg}`, durationMs: Date.now() - started })
    throw new NodeError(msg, { description: e instanceof HttpRefused ? `Refused: ${e.message}` : undefined })
  }
  const res = raw!
  currentRunLog()?.add({ level: res.status >= 400 ? 'warn' : 'info', kind: 'http', message: `${method} ${redactUrl(current, { secrets })} → ${res.status}`, durationMs: Date.now() - started, data: { status: res.status, request: { headers: redactHeaders(headers, { secrets }) } } })
  const ctype = (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  const format = o.responseFormat ?? 'auto'
  const isText = /^text\/|json|xml|javascript|x-www-form-urlencoded/.test(ctype) || (!ctype && res.body.length < 1_000_000)
  if (format === 'file' || (format === 'auto' && !isText && res.body.length)) {
    const name = decodeURIComponent((res.headers['content-disposition'] ?? '').match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i)?.[1] ?? new URL(current).pathname.split('/').pop() ?? 'file')
    const binary: BinaryRef = { mimeType: ctype || 'application/octet-stream', fileName: name || 'file', fileExtension: MIME_EXT[ctype] ?? name.split('.').pop(), fileSize: res.body.length, data: res.body.toString('base64') }
    return { status: res.status, headers: res.headers, body: null, binary }
  }
  const text = res.body.toString('utf8')
  let parsed: unknown = text
  if (format === 'json' || (format === 'auto' && /json/.test(ctype))) {
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      if (format === 'json') throw new NodeError('The answer is not valid JSON', { description: text.slice(0, 300) })
    }
  }
  return { status: res.status, headers: res.headers, body: parsed }
}
