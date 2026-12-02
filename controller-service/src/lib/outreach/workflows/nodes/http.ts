import { lookup as dnsLookup } from 'node:dns/promises'
import https from 'node:https'
import { isIP } from 'node:net'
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

function send(target: { url: URL; address: string; family: number }, method: string, body: string | null): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        method,
        hostname: target.url.hostname.replace(/^\[|\]$/g, ''),
        port: target.url.port || 443,
        path: `${target.url.pathname}${target.url.search}`,
        servername: isIP(target.url.hostname.replace(/^\[|\]$/g, '')) ? undefined : target.url.hostname,
        headers: { 'user-agent': 'JeffiStores-Workflow/1', accept: 'application/json', ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) },
        // Pin the connection to the address that was vetted, so a second DNS answer cannot swap in a private one.
        lookup: (_h: string, o: { all?: boolean }, cb: any) => (o?.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family)),
        timeout: HTTP_TIMEOUT_MS,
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

/** The run as JSON for the receiving system: the context and the contact without its phone number or credentials. */
export function requestBody(ctx: Pick<NodeContext, 'run' | 'contact' | 'workflow' | 'node'>, extra: Record<string, unknown>): Record<string, unknown> {
  const c = ctx.contact
  return {
    ...extra,
    workflow: { id: ctx.workflow.id, slug: ctx.workflow.slug },
    run: { id: ctx.run.id, node: ctx.node.id, trigger: ctx.run.context.trigger, vars: ctx.run.context.vars, nodes: ctx.run.context.nodes },
    contact: {
      id: c.id,
      kind: c.kind ?? 'lead',
      business_name: c.business_name,
      owner_name: c.owner_name,
      category: c.category,
      city: c.city,
      address: c.address,
      language: c.language,
      status: c.status,
      extra: c.extra ?? {},
    },
  }
}

export const httpRequest: NodeExecutor = {
  async execute(ctx) {
    const method = String(ctx.config.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST'
    try {
      const target = await vetUrl(String(ctx.config.url ?? ''))
      const extra = (ctx.config.body && typeof ctx.config.body === 'object' ? ctx.config.body : {}) as Record<string, unknown>
      const res = await send(target, method, method === 'POST' ? JSON.stringify(requestBody(ctx, extra)) : null)
      if (res.truncated) return { kind: 'next', port: 'error', output: { ok: false, status: res.status, error: 'response_too_large' } }
      let parsed: unknown = res.body
      try {
        parsed = res.body ? JSON.parse(res.body) : null
      } catch {
        /* a plain-text answer is kept as text */
      }
      const output = { ok: res.status >= 200 && res.status < 300, status: res.status, body: parsed }
      return res.status >= 200 && res.status < 300 ? { kind: 'next', port: 'ok', output } : { kind: 'next', port: 'error', output: { ...output, error: `http_${res.status}` } }
    } catch (e) {
      return { kind: 'next', port: 'error', output: { ok: false, error: e instanceof HttpRefused ? e.code : errText(e), ...(e instanceof HttpRefused ? { message: e.message } : {}) } }
    }
  },
}
