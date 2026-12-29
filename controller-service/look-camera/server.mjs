// The look check's camera (showcase custom design, controller lib/showcase-custom/look.ts): POST /shoot with the
// controller's token opens one page of ours in a fresh Chromium, sends back its pictures and measures, and closes it.
// One page at a time, a time limit, only the hosts in LOOK_ALLOWED_HOSTS. GET /healthz for the probes.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { SIZES, shoot } from './chrome.mjs'

const MAX_BODY = 8 * 1024

/** The controller's token: base64url claims {a: 'look-camera', e: seconds}, a dot, their HMAC-SHA256 under `key`. */
export function tokenOk(header, key, now = Date.now()) {
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(header ?? '')
  if (!m || !key?.length) return false
  const want = createHmac('sha256', key).update(m[1]).digest()
  const got = Buffer.from(m[2], 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false
  try {
    const c = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'))
    const secs = now / 1000
    return c.a === 'look-camera' && typeof c.e === 'number' && c.e > secs && c.e < secs + 300
  } catch {
    return false
  }
}

/** The asked-for shot inside what this camera allows; null when it is not one. */
export function requestOf(body, hosts) {
  if (!body || typeof body !== 'object' || typeof body.url !== 'string') return null
  let host
  try {
    const u = new URL(body.url)
    if (u.protocol !== 'https:') return null
    host = u.hostname.toLowerCase()
  } catch {
    return null
  }
  if (!hosts.includes(host)) return null
  const asked = Array.isArray(body.allow) ? body.allow.filter(h => typeof h === 'string').map(h => h.toLowerCase()) : []
  const allow = [...new Set([host, ...asked.filter(h => hosts.includes(h))])]
  const sizes = Array.isArray(body.sizes) ? body.sizes.filter(s => Object.hasOwn(SIZES, s)) : []
  const maxHeight = Math.min(Math.max(Number(body.maxHeight) || 6000, 844), 8000)
  return { url: body.url, allow, sizes: sizes.length ? [...new Set(sizes)] : ['phone', 'computer'], maxHeight }
}

/** The container's highest memory use so far in MB (cgroup v2), null where it can't be read. */
export function memoryPeakMb() {
  for (const f of ['/sys/fs/cgroup/memory.peak', '/sys/fs/cgroup/memory/memory.max_usage_in_bytes']) {
    try {
      return Math.round(Number(readFileSync(f, 'utf8').trim()) / 1048576)
    } catch {}
  }
  return null
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const parts = []
    req.on('data', c => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('too large'))
        req.destroy()
      } else parts.push(c)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))
      } catch {
        resolve(null)
      }
    })
    req.on('error', reject)
  })
}

const answer = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function startCamera(env = process.env) {
  const key = env.LOOK_CAMERA_KEY ? Buffer.from(env.LOOK_CAMERA_KEY, 'hex') : null
  const hosts = (env.LOOK_ALLOWED_HOSTS ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  const timeoutMs = Number(env.LOOK_TIME_LIMIT_MS) || 60_000
  const chrome = env.LOOK_CHROME || '/usr/bin/chromium'
  const sandbox = env.LOOK_CHROME_SANDBOX === '1'
  let busy = false
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') return answer(res, 200, { ok: true, busy })
    if (req.method !== 'POST' || req.url !== '/shoot') return answer(res, 404, { error: 'not_found' })
    if (env.LOOK_CAMERA_OFF === '1') return answer(res, 503, { error: 'off' })
    if (!tokenOk(req.headers.authorization, key)) return answer(res, 401, { error: 'unauthorized' })
    if (busy) return answer(res, 429, { error: 'busy' })
    busy = true
    try {
      const asked = requestOf(await readJson(req).catch(() => null), hosts)
      if (!asked) return answer(res, 400, { error: 'bad_request' })
      const started = Date.now()
      const { shots, blocked } = await shoot({ ...asked, timeoutMs, chrome, sandbox })
      answer(res, 200, { ok: true, shots, blocked, ms: Date.now() - started, memoryPeakMb: memoryPeakMb() })
    } catch (err) {
      // The reason stays in the pod's log, without the address's one-time token.
      console.error(`[look-camera] ${String(err?.message ?? err).replace(/\?\S*/g, '').slice(0, 200)}`)
      answer(res, 502, { error: 'shoot_failed' })
    } finally {
      busy = false
    }
  })
  server.listen(Number(env.PORT) || 8790, '0.0.0.0')
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startCamera()
