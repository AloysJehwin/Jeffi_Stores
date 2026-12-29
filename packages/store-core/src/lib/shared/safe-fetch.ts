import 'server-only'
import { lookup as lookupNow, type LookupAddress, type LookupAllOptions, type LookupOptions } from 'node:dns'
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { pipeline } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

// Fetching a URL someone else typed in: http(s) on standard ports only, never a private, link-local or reserved
// address in any spelling (an IPv4 address inside an IPv6 one included). Checked on the address each connection
// really uses, so a name that answers differently the second time cannot lead in, and again on every redirect;
// size-capped while streaming.

export class UnsafeFetchError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message)
  }
}

const PRIVATE = 'That link points at a private address'
const PRIVATE_V4 = [
  /^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^22[4-9]\./, /^2[3-5]\d\./,
  /^192\.0\.[02]\./, /^198\.1[89]\./, /^198\.51\.100\./, /^203\.0\.113\./,
]
const v4Private = (ip: string) => PRIVATE_V4.some(r => r.test(ip))

/** An IPv6 address as its 16 bytes, or null. */
function v6Bytes(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0]
  const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1]
  if (dotted) {
    if (isIP(dotted) !== 4) return null
    const [a, b, c, d] = dotted.split('.').map(Number)
    s = `${s.slice(0, -dotted.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const groups = (h: string) => (h ? h.split(':') : [])
  const head = groups(halves[0])
  const tail = halves.length === 2 ? groups(halves[1]) : []
  const all = halves.length === 2 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head
  if (all.length !== 8 || all.some(g => !/^[0-9a-f]{1,4}$/.test(g))) return null
  return all.flatMap(g => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255])
}

/** Not a public internet address. */
export function privateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return v4Private(ip)
  const b = v6Bytes(ip)
  if (!b) return true
  const zero = (from: number, to: number) => b.slice(from, to).every(x => x === 0)
  const v4 = (at: number) => v4Private(b.slice(at, at + 4).join('.'))
  // ::ffff:a.b.c.d, ::a.b.c.d (:: and ::1 too) and 64:ff9b::a.b.c.d reach the IPv4 address inside; 2002::/16 its bytes 2-5.
  if (zero(0, 8)) return zero(8, 10) && ((b[10] === 255 && b[11] === 255) || zero(10, 12)) ? v4(12) : true
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return zero(4, 12) ? v4(12) : true
  // Only 2000::/3 is the public internet; in it Teredo (2001::/32) and documentation (2001:db8::/32) are not.
  if ((b[0] & 0xe0) !== 0x20) return true
  if (b[0] === 0x20 && b[1] === 0x02) return v4(2)
  return b[0] === 0x20 && b[1] === 0x01 && ((b[2] === 0 && b[3] === 0) || (b[2] === 0x0d && b[3] === 0xb8))
}

async function assertPublic(url: URL): Promise<void> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UnsafeFetchError('Only http(s) links are allowed')
  if (url.port && !['80', '443'].includes(url.port)) throw new UnsafeFetchError('Only standard web ports are allowed')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (!addrs.length) throw new UnsafeFetchError(`Could not resolve ${url.hostname}`)
  if (addrs.some(a => privateAddress(a.address))) throw new UnsafeFetchError(PRIVATE)
}

type LookupCb = (err: Error | null, address?: string | LookupAddress[], family?: number) => void

/** A connection's own lookup: it goes on only when every address the name gives now is public. */
export const publicLookup =
  (resolve: typeof lookupNow = lookupNow) =>
  (hostname: string, options: LookupOptions, callback: LookupCb): void =>
    resolve(hostname, { ...options, all: true } as LookupAllOptions, (err, addrs) => {
      if (err) return callback(err)
      if (!addrs?.length || addrs.some(a => privateAddress(a.address))) return callback(new UnsafeFetchError(PRIVATE))
      if (options?.all) return callback(null, addrs)
      callback(null, addrs[0].address, addrs[0].family)
    })
const LOOKUP = publicLookup()

const DECODE: Record<string, () => NodeJS.ReadWriteStream> = { gzip: createGunzip, 'x-gzip': createGunzip, deflate: createInflate, br: createBrotliDecompress }
// As fetch asked: any type, compressed if the server likes (and unpacked here).
const HEADERS = { 'user-agent': 'node', accept: '*/*', 'accept-encoding': 'gzip, deflate, br' }

function get(url: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, { headers: HEADERS, signal, lookup: LOOKUP as never }, res => {
      // A socket that fails after the body is left (a redirect's) must not throw with no one listening.
      res.on('error', () => {})
      resolve(res)
    })
    req.on('error', reject)
  })
}

const failed = (e: unknown) =>
  e instanceof UnsafeFetchError || (e as Error)?.message === PRIVATE ? new UnsafeFetchError(PRIVATE) : new UnsafeFetchError(`Could not download the link: ${(e as Error)?.message}`)

/** `opts.truncate`: past maxBytes, keep the first maxBytes instead of failing (reading a page's head and structure). */
export async function fetchPublic(raw: string, maxBytes: number, opts: { truncate?: boolean } = {}): Promise<{ bytes: Buffer; type: string }> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new UnsafeFetchError('Not a valid link')
  }
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url)
    const res = await get(url, AbortSignal.timeout(15_000)).catch(e => {
      throw failed(e)
    })
    const status = res.statusCode ?? 0
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume()
      url = new URL(res.headers.location, url)
      continue
    }
    if (status < 200 || status >= 300) {
      res.resume()
      throw new UnsafeFetchError(`Downloading the link returned HTTP ${status}`)
    }
    const tooBig = () => new UnsafeFetchError(`The file is larger than ${Math.round(maxBytes / 1048576)} MB`, 413)
    if (!opts.truncate && Number(res.headers['content-length'] ?? 0) > maxBytes) {
      res.destroy()
      throw tooBig()
    }
    const decode = DECODE[String(res.headers['content-encoding'] ?? '').trim().toLowerCase()]
    const body = (decode ? pipeline(res, decode(), () => {}) : res) as AsyncIterable<Buffer>
    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const chunk of body) {
        size += chunk.length
        if (size > maxBytes) {
          if (!opts.truncate) throw tooBig()
          // Leaving the loop releases and cancels the rest of the download.
          chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)))
          break
        }
        chunks.push(chunk)
      }
    } catch (e) {
      throw e instanceof UnsafeFetchError ? e : failed(e)
    } finally {
      res.destroy()
    }
    return { bytes: Buffer.concat(chunks), type: String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() }
  }
  throw new UnsafeFetchError('The link redirects too many times')
}
