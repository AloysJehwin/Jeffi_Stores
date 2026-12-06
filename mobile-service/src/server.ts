import '@jeffi/telemetry/register'
// Mobile backend (mobile.jeffistores.in): the one host the app talks to. Owns the mobile contract
// (/v1/app/*: version gate, store identity, feature flags, the person's language — in the shared DB) and forwards the
// storefront operations under /api/* to the storefront in-cluster with the caller's own bearer token,
// so order creation, payments and auth keep one implementation. Endpoints move off the proxy one at a
// time as they get a native handler here.
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { Readable } from 'node:stream'
import rateLimit from '@fastify/rate-limit'
import Redis from 'ioredis'
import { request as undici } from 'undici'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import type pg from 'pg'
import { DEFAULT_LOCALE, LOCALES, LOCALE_COOKIE, isLocale, matchLocale, parseAcceptLanguage, type Locale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { mainPool } from '@jeffi/tenancy'
import { onClose } from '@jeffi/tenancy/src/lifecycle'
import { shutdownTelemetry } from '@jeffi/telemetry'
import { pingPool, pingRedis, probe, readiness } from '@jeffi/tenancy/src/probes'
import { shutdownOnSignals } from '@jeffi/tenancy/src/node-shutdown'

const STOREFRONT_URL = (process.env.STOREFRONT_URL || 'http://localhost:3000').replace(/\/$/, '')
const PUBLIC_SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://jeffistores.in').replace(/\/$/, '')
const SITE_HOST = new URL(PUBLIC_SITE_URL).host
const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL) : null

let pool: pg.Pool | undefined
function db(): pg.Pool {
  if (pool) return pool
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set')
  pool = mainPool(url, 5)
  return pool
}

// keepAliveTimeout above Traefik's 90 s backend idleConnTimeout, so Traefik drops an idle socket before we do.
const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, genReqId: () => randomUUID(), trustProxy: true, keepAliveTimeout: 95_000 })

// Anything that isn't JSON (multipart uploads, form posts) is forwarded untouched as a stream.
app.addContentTypeParser('*', (_req, payload, done) => done(null, payload))

// Accept an empty JSON body (DELETE / body-less POST with Content-Type: application/json).
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  try { done(null, body ? JSON.parse(body as string) : {}) } catch (e: any) { e.statusCode = 400; done(e, undefined) }
})

// The app's language rides on Accept-Language; `error` stays a stable code, `message` is said in that language.
// i18n-keys: mobile.server.*
const callerLocale = (req: FastifyRequest): Locale => matchLocale(parseAcceptLanguage(req.headers['accept-language'])[0]) ?? DEFAULT_LOCALE
async function fail(req: FastifyRequest, reply: FastifyReply, status: number, error: string, key: string) {
  const t = await getTranslator(callerLocale(req), 'mobile.server')
  return reply.code(status).send({ error, message: t(key) })
}

// Behind CloudFront the peer is an edge, so the user is in CloudFront-Viewer-Address ("ip:port"). Trusted only when
// the request carries the origin secret CloudFront adds; anything else (direct hits) keeps the socket address.
const EDGE_SECRET = Buffer.from(process.env.EDGE_ORIGIN_SECRET || '')
function fromEdge(req: FastifyRequest): boolean {
  const got = req.headers['x-jeffi-edge']
  if (!EDGE_SECRET.length || typeof got !== 'string') return false
  const b = Buffer.from(got)
  return b.length === EDGE_SECRET.length && timingSafeEqual(b, EDGE_SECRET)
}
function clientIp(req: FastifyRequest): string {
  const viewer = req.headers['cloudfront-viewer-address']
  if (typeof viewer === 'string' && fromEdge(req)) {
    const i = viewer.lastIndexOf(':')
    if (i > 0) return viewer.slice(0, i).replace(/^\[|\]$/g, '')
  }
  return req.ip
}

app.get('/healthz', async () => ({ ok: true, service: 'mobile' }))
app.get('/api/health', async () => ({ ok: true, service: 'mobile' }))
const dbReady = probe('db', () => pingPool(db()))
const redisReady = redis ? probe('redis', () => pingRedis(redis)) : null
app.get('/readyz', async (_req, reply) => {
  const r = await readiness({ db: dbReady, ...(redisReady ? { redis: redisReady } : {}) })
  return reply.code(r.status).send(r.body)
})

await app.register(rateLimit, {
  global: true,
  redis: redis ?? undefined,
  max: 240,
  timeWindow: '1 minute',
  keyGenerator: clientIp,
  addHeaders: { 'x-ratelimit-limit': true, 'x-ratelimit-remaining': true, 'x-ratelimit-reset': true, 'retry-after': true },
})

// ── Native: what the app needs before it can do anything else ──
// Bump MIN_APP_VERSION to force an update; the app compares against its own version on launch.
const MIN_APP_VERSION = process.env.MIN_APP_VERSION || '1.0.0'
// The web host's /_next/image serves the app's resized images; APP_IMAGE_RESIZE=false sends it the originals.
const IMAGE_RESIZE = process.env.APP_IMAGE_RESIZE !== 'false'
// On only once the web host resizes a real gallery image: a release can roll this service out before the storefront
// that allows the CDN host. Re-checked hourly when on, every 5 minutes while off.
let resizeProbe: { at: number; ok: boolean } | null = null
async function imageResizeReady(): Promise<boolean> {
  if (!IMAGE_RESIZE) return false
  if (resizeProbe && Date.now() - resizeProbe.at < (resizeProbe.ok ? 3_600_000 : 300_000)) return resizeProbe.ok
  let ok = false
  try {
    const row = (
      await db().query<{ url: string }>(
        `SELECT thumbnail_url AS url FROM gallery_images WHERE thumbnail_url LIKE 'https://%' ORDER BY created_at DESC LIMIT 1`,
      )
    ).rows[0]
    if (row) {
      const res = await undici(`${STOREFRONT_URL}/_next/image?url=${encodeURIComponent(row.url)}&w=64&q=70`, {
        headers: { host: SITE_HOST, accept: 'image/webp' },
        headersTimeout: 5000,
        bodyTimeout: 5000,
      })
      ok = res.statusCode === 200
      await res.body.dump()
    }
  } catch {
    ok = false
  }
  resizeProbe = { at: Date.now(), ok }
  return ok
}
// The store's languages (Settings → Languages), as the storefront reads them: the default is always offered and
// nothing set means English only. The app offers no other language and saves none.
const LOCALE_KEYS = ['locale_default', 'locales_enabled']
type StoreLocales = { default: Locale; enabled: Locale[] }
function parseStoreLocales(def: string | undefined, listed: string | undefined): StoreLocales {
  const wanted = (listed ?? '').split(',').map(v => v.trim())
  const d = isLocale(def) ? def : DEFAULT_LOCALE
  return { default: d, enabled: LOCALES.filter(l => l === d || wanted.includes(l)) }
}
let localesCache: { at: number; value: StoreLocales } | null = null
async function storeLocales(): Promise<StoreLocales> {
  if (localesCache && Date.now() - localesCache.at < 60_000) return localesCache.value
  const rows = (await db().query<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [LOCALE_KEYS])).rows
  const m = new Map(rows.map(r => [r.key, r.value ?? '']))
  localesCache = { at: Date.now(), value: parseStoreLocales(m.get('locale_default'), m.get('locales_enabled')) }
  return localesCache.value
}

const SETTING_KEYS = ['business_name', 'business_logo_url', 'business_phone', 'business_email', 'feature_razorpay_enabled', 'feature_cod_enabled', ...LOCALE_KEYS]
let configCache: { at: number; value: unknown } | null = null
app.get('/v1/app/config', async (_req, reply) => {
  if (configCache && Date.now() - configCache.at < 60_000) return reply.header('cache-control', 'public, max-age=60').send(configCache.value)
  const rows = (await db().query<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [SETTING_KEYS])).rows
  const m = new Map(rows.map(r => [r.key, r.value ?? '']))
  const bool = (k: string, def: boolean) => (m.get(k) ? m.get(k)!.toLowerCase() === 'true' : def)
  const locales = parseStoreLocales(m.get('locale_default'), m.get('locales_enabled'))
  localesCache = { at: Date.now(), value: locales }
  const value = {
    min_app_version: MIN_APP_VERSION,
    site_url: PUBLIC_SITE_URL,
    store: { name: m.get('business_name') || 'Jeffi Stores', logo_url: m.get('business_logo_url') || '', phone: m.get('business_phone') || '', email: m.get('business_email') || '' },
    features: { razorpay: bool('feature_razorpay_enabled', true), cod: bool('feature_cod_enabled', true) },
    locales,
    image_resize: await imageResizeReady(),
  }
  configCache = { at: Date.now(), value }
  return reply.header('cache-control', 'public, max-age=60').send(value)
})

// ── Forwarded: the storefront API, same paths the web uses ──
// Binaries from before the app sized its own images get theirs pointed at the web host's /_next/image here:
// whole-string CDN / bucket image URLs (mirroring image-optimizer.json's hosts) in JSON, at a fixed width.
// Builds that size images themselves send X-Jeffi-Image-Sizing and get the originals.
const SIZED_HOST = /^https:\/\/(?:dm9rri2wgl1e\.cloudfront\.net|jeffi-(?:stores-bucket|tenant-[a-z0-9-]+)\.s3(?:\.us-east-1)?\.amazonaws\.com)\/[^?#\s]+\.(?:png|jpe?g|webp)$/i
const MAX_REWRITE_BYTES = 5_000_000
function sizeImages(v: unknown, key = ''): unknown {
  if (typeof v === 'string')
    return SIZED_HOST.test(v)
      ? `${PUBLIC_SITE_URL}/_next/image?url=${encodeURIComponent(v)}&w=${/thumb/i.test(key) ? 384 : 828}&q=70`
      : v
  if (Array.isArray(v)) return v.map(x => sizeImages(x, key))
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) out[k] = sizeImages(x, k)
    return out
  }
  return v
}

// The edge headers are dropped too: a direct hit could forge them, and upstreamHeaders sets its own.
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authorization', 'proxy-authenticate', 'host', 'content-length', 'x-jeffi-edge', 'cloudfront-viewer-address', 'x-real-ip'])
// Storefront API routes answer in the language of the jeffi_locale cookie (its middleware turns it into x-jeffi-locale)
// and never read Accept-Language. The app names its language in Accept-Language, so it rides on as that cookie.
function withLocaleCookie(cookie: string | undefined, locale: Locale): string {
  const rest = (cookie ?? '').split(';').map(c => c.trim()).filter(c => c && !c.startsWith(`${LOCALE_COOKIE}=`))
  return [...rest, `${LOCALE_COOKIE}=${locale}`].join('; ')
}
/** The caller's own headers as the storefront should see them. */
function upstreamHeaders(req: FastifyRequest): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(req.headers)) if (v && !HOP.has(k)) headers[k] = Array.isArray(v) ? v.join(', ') : v
  // The storefront resolves the store from the host; present the public one so it behaves as for the web.
  headers.host = SITE_HOST
  headers['x-forwarded-host'] = SITE_HOST
  headers['x-forwarded-proto'] = 'https'
  // The storefront's limiter reads x-real-ip first once it has the origin secret, so both carry the resolved caller.
  const ip = clientIp(req)
  headers['x-forwarded-for'] = ip
  headers['x-real-ip'] = ip
  headers['x-request-id'] = req.id
  headers['x-jeffi-client'] = 'mobile'
  const locale = matchLocale(parseAcceptLanguage(headers['accept-language'])[0])
  if (locale) headers.cookie = withLocaleCookie(headers.cookie, locale)
  // The storefront refuses jeffistores.in requests without the origin secret once EDGE_ORIGIN_ENFORCE is on; the site
  // distribution uses this same value (site-cdn.sh stage copies it from jeffi/mobile/production).
  if (EDGE_SECRET.length) headers['x-jeffi-edge'] = EDGE_SECRET.toString()
  return headers
}
async function forward(req: FastifyRequest, reply: FastifyReply) {
  const headers = upstreamHeaders(req)
  const sizeForClient = req.method === 'GET' && !req.headers['x-jeffi-image-sizing'] && (await imageResizeReady())
  // Auth responses (token injection) and image-sized ones are rewritten below, so ask for them uncompressed.
  if (req.url.startsWith('/api/auth/') || req.url.startsWith('/api/business/') || sizeForClient) delete headers['accept-encoding']
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const res = await undici(STOREFRONT_URL + req.url, {
    method: req.method as any,
    headers,
    body: !hasBody
      ? undefined
      : req.body instanceof Readable
        ? req.body
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {}),
    headersTimeout: 30_000,
    bodyTimeout: 120_000,
  })
  const cookies = ([] as string[]).concat((res.headers['set-cookie'] as string | string[] | undefined) ?? [])
  // Sign-in responses carry the session only as a cookie; the app keeps it as a bearer token instead
  // (the storefront accepts `Authorization: Bearer <sid>`), so copy it into the JSON body as `token`.
  // Business sign-ins set business_sid instead.
  const sid = cookies.map(c => /^(?:user|business)_sid=([^;]+)/.exec(c)?.[1]).find(v => v && v !== 'deleted')
  const json = String(res.headers['content-type'] ?? '').includes('application/json')
  for (const [k, v] of Object.entries(res.headers)) {
    if (v && !HOP.has(k) && k !== 'set-cookie' && !(sid && json && k === 'content-encoding')) reply.header(k, v as string)
  }
  if (cookies.length) reply.header('set-cookie', cookies)
  if (sid && json) {
    const body = await res.body.json().catch(() => null)
    if (body && typeof body === 'object' && !Array.isArray(body)) return reply.code(res.statusCode).send({ ...body, token: decodeURIComponent(sid) })
    return reply.code(res.statusCode).send(body)
  }
  if (req.method === 'GET') reply.header('vary', [res.headers.vary, 'x-jeffi-image-sizing'].filter(Boolean).join(', '))
  const size = Number(res.headers['content-length'] ?? 0)
  if (sizeForClient && json && res.statusCode === 200 && !res.headers['content-encoding'] && size <= MAX_REWRITE_BYTES) {
    const text = await res.body.text()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return reply.code(res.statusCode).send(text)
    }
    return reply.code(res.statusCode).removeHeader('etag').send(sizeImages(body))
  }
  return reply.code(res.statusCode).send(res.body)
}
app.all('/api/*', forward)
// Razorpay webhooks and other server-to-server hooks stay on the web host; the app never needs them.

// ── Native: the signed-in person's language (users.preferred_locale), which their emails and messages follow ──
// The storefront says who is calling (same bearer or cookie as every /api call); only that row is read or written.
async function callerId(req: FastifyRequest): Promise<string | null> {
  const headers = upstreamHeaders(req)
  delete headers['accept-encoding']
  delete headers['content-type']
  const me = req.headers['x-auth-portal'] === 'business' ? '/api/business/me' : '/api/auth/me'
  const res = await undici(STOREFRONT_URL + me, { method: 'GET', headers, headersTimeout: 10_000, bodyTimeout: 10_000 })
  if (res.statusCode !== 200) {
    await res.body.dump()
    if (res.statusCode >= 500) throw new Error(`${me} answered ${res.statusCode}`)
    return null
  }
  const data = (await res.body.json()) as { user?: { id?: string } | null }
  return data.user?.id ?? null
}
app.get('/v1/app/locale', async (req, reply) => {
  const id = await callerId(req)
  if (!id) return fail(req, reply, 401, 'unauthorized', 'signIn')
  const row = (await db().query<{ preferred_locale: string | null }>(`SELECT preferred_locale FROM users WHERE id = $1`, [id])).rows[0]
  return { locale: isLocale(row?.preferred_locale) ? row.preferred_locale : null }
})
app.put('/v1/app/locale', async (req, reply) => {
  const locale = (req.body as { locale?: unknown } | null)?.locale
  if (!isLocale(locale) || !(await storeLocales()).enabled.includes(locale)) return fail(req, reply, 400, 'bad_request', 'unsupportedLanguage')
  const id = await callerId(req)
  if (!id) return fail(req, reply, 401, 'unauthorized', 'signIn')
  await db().query(`UPDATE users SET preferred_locale = $2 WHERE id = $1`, [id, locale])
  return { locale }
})

app.setNotFoundHandler((req, reply) => fail(req, reply, 404, 'not_found', 'notFound'))
app.setErrorHandler((err: any, req, reply) => {
  if (err.statusCode === 429) return fail(req, reply, 429, 'rate_limited', 'rateLimited')
  if (err.statusCode && err.statusCode < 500) return fail(req, reply, err.statusCode, 'bad_request', 'badRequest')
  req.log.error(err)
  return fail(req, reply, 502, 'upstream_error', 'unreachable')
})

const port = Number(process.env.PORT || 3103)
await app.listen({ port, host: '0.0.0.0' })

if (!process.env.VITEST) {
  onClose(() => pool?.end())
  onClose(() => redis?.quit())
  onClose(shutdownTelemetry)
  shutdownOnSignals(app)
}
