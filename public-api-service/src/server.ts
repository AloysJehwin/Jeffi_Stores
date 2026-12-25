import '@jeffi/telemetry/register'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import rateLimit from '@fastify/rate-limit'
import apiReference from '@scalar/fastify-api-reference'
import Redis from 'ioredis'
import { request as undici } from 'undici'
import { randomUUID } from 'node:crypto'
import { signServiceToken } from '@jeffi/service-auth'
import { priceList, toPaise } from '@jeffi/pricing'
import * as wallet from '@jeffi/wallet'
import type { ApiScope } from '@jeffi/api-contracts'
import { FLAGSHIP_GOOGLE_TAG_ID, gtagHeadSnippet } from '@jeffi/api-contracts'
import { cp, lookupKey, touchKey, type ApiKeyRow } from './keys.js'
import { buildOpenApi } from './openapi.js'
import { classifyHost, registerAdminGateway, requestHost, storeLookup, tokenLookup } from './admin-gateway.js'
import { specFor } from './admin-docs.js'
import { onClose } from '@jeffi/tenancy/src/lifecycle'
import { shutdownTelemetry } from '@jeffi/telemetry'
import { pingPool, pingRedis, probe, readiness } from '@jeffi/tenancy/src/probes'
import { shutdownOnSignals } from '@jeffi/tenancy/src/node-shutdown'
import { dedupeKeyFor, idempotencyHooks, idempotencyKey, idempotencyStore } from './idempotency.js'
import { addCacheHeaders } from './cache-headers.js'

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')
const DOCUMENTS_URL = (process.env.DOCUMENTS_URL || 'http://localhost:3102').replace(/\/$/, '')
const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL) : null

// keepAliveTimeout above Traefik's 90 s backend idleConnTimeout, so Traefik drops an idle socket before we do.
const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, genReqId: () => randomUUID(), keepAliveTimeout: 95_000 })
addCacheHeaders(app)

// Accept an empty JSON body (DELETE / body-less POST with Content-Type: application/json).
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  try { done(null, body ? JSON.parse(body as string) : {}) } catch (e: any) { e.statusCode = 400; done(e, undefined) }
})

declare module 'fastify' {
  interface FastifyRequest {
    key: ApiKeyRow
  }
}

const cpQuery = (sql: string, params: unknown[]) => cp().query(sql, params)
const lookupAdminToken = tokenLookup(cpQuery)
const resolveStore = storeLookup(cpQuery)
const ADMIN_RATE_PER_MIN = Number(process.env.ADMIN_GATEWAY_RATE_PER_MIN || 120)

// A store's own host (public-{slug}) serves only its admin API and its docs; everything else is the flagship's.
const STORE_HOST_PATHS = /^\/(v1\/admin\/|openapi\.json(\?|$)|docs(\/|\?|$)|healthz$|readyz$|$|\?)/
app.addHook('onRequest', async (req, reply) => {
  if (classifyHost(requestHost(req.headers)).kind === 'store' && !STORE_HOST_PATHS.test(req.url)) {
    return reply.code(404).send({ error: 'not_found', message: 'No such endpoint — see /docs' })
  }
})

// ── public, unauthenticated ──
app.get('/healthz', async () => ({ ok: true, service: 'public-api' }))
// API keys are looked up in the control plane; Redis holds rate limits and idempotency keys.
const dbReady = probe('db', () => pingPool(cp()))
const redisReady = redis ? probe('redis', () => pingRedis(redis)) : null
app.get('/readyz', async (_req, reply) => {
  const r = await readiness({ db: dbReady, ...(redisReady ? { redis: redisReady } : {}) })
  return reply.code(r.status).send(r.body)
})
const openapi = buildOpenApi()
// Per host: a store's host documents that store's admin API; public. the full API.
app.get('/openapi.json', async (req, reply) => {
  const ph = classifyHost(requestHost(req.headers))
  if (ph.kind === 'other') return openapi
  const store = await resolveStore(ph)
  if (!store) return reply.code(404).send({ error: 'not_found', message: 'No such store' })
  reply.header('cache-control', 'public, max-age=300')
  return specFor(openapi, ph, store)
})
await app.register(apiReference, {
  routePrefix: '/docs',
  configuration: {
    url: '/openapi.json',
    theme: 'kepler',
    metaData: {
      title: 'Jeffi API Reference',
      description: 'Messaging and document rendering API for Jeffi Stores.',
    },
  },
})
// The browser tab reads the HTML <title>. Scalar's default ("Scalar API Reference") is rewritten
// to Jeffi's here so both the /docs 301-served HTML and /docs/ match, and the platform Google tag
// goes in the head so docs visits show up next to ecom.jeffistores.in. (Favicon left as-is.)
const DOCS_GTAG = gtagHeadSnippet(FLAGSHIP_GOOGLE_TAG_ID, { contentGroup: 'api_docs' })
const brandDocHtml = (html: string, title = 'Jeffi API Reference') =>
  html
    .replace(/<title>[^<]*<\/title>/i, `<title>${title.replace(/[<>&"]/g, '')}</title>`)
    // /docs re-renders /docs/ through this hook, so skip HTML that already has the tag.
    .replace(/<\/head>/i, m => (html.includes('googletagmanager.com/gtag/js') ? m : `${DOCS_GTAG}</head>`))

// Scalar's /docs → /docs/ 301 bounces with Next's trailingSlash:false (which 308s /docs/ back
// to /docs), creating an infinite redirect loop behind the public.* Next rewrite. Serve
// /docs/'s HTML directly on /docs with a 200 AND rewrite the HTML's relative asset paths
// (`js/scalar.js`, `./openapi.json`) to absolute `/docs/*` so the browser resolves them
// against the right directory regardless of the URL having no trailing slash.
const docsTitle = async (req: FastifyRequest) => {
  const ph = classifyHost(requestHost(req.headers))
  if (ph.kind !== 'store') return undefined
  const store = await resolveStore(ph).catch(() => null)
  return store ? `${store.name} API Reference` : undefined
}
app.addHook('onSend', async (req, reply, payload) => {
  if (req.url === '/docs' && reply.statusCode === 301) {
    const r = await app.inject({ method: 'GET', url: '/docs/' })
    const html = brandDocHtml(
      r.payload
        .replace(/(src|href)="(?!https?:|\/|data:)([^"]+)"/g, '$1="/docs/$2"')
        .replace(/"\.?\/?openapi\.json"/g, '"/openapi.json"'),
      await docsTitle(req)
    )
    reply.code(200)
    const ct = r.headers['content-type']
    if (ct) reply.header('content-type', ct)
    reply.header('content-length', Buffer.byteLength(html))
    return html
  }
  // Direct /docs/ hit (and any other Scalar HTML): rebrand the tab in place.
  if (req.url.startsWith('/docs') && typeof payload === 'string' && String(reply.getHeader('content-type') || '').includes('text/html')) {
    const html = brandDocHtml(payload, await docsTitle(req))
    reply.header('content-length', Buffer.byteLength(html))
    return html
  }
  return payload
})
app.get('/', async (_req, reply) => reply.redirect('/docs'))
app.get('/v1/pricing', async () => priceList())

// ── API-key auth for /v1/* ──
await app.register(rateLimit, {
  global: false,
  redis: redis ?? undefined,
  keyGenerator: req => (req as FastifyRequest).key?.id ?? ((req as FastifyRequest).adminToken ? `adm:${(req as FastifyRequest).adminToken!.id}` : req.ip),
  max: req => (req as FastifyRequest).key?.rate_limit_per_min ?? ((req as FastifyRequest).adminToken ? ADMIN_RATE_PER_MIN : 30),
  timeWindow: '1 minute',
  addHeadersOnExceeding: { 'x-ratelimit-limit': true, 'x-ratelimit-remaining': true, 'x-ratelimit-reset': true },
  addHeaders: { 'x-ratelimit-limit': true, 'x-ratelimit-remaining': true, 'x-ratelimit-reset': true, 'retry-after': true },
})

const fail = (reply: FastifyReply, status: number, error: string, message: string) => reply.code(status).send({ error, message })

async function auth(req: FastifyRequest, reply: FastifyReply) {
  const h = req.headers.authorization
  const plain = h?.startsWith('Bearer ') ? h.slice(7).trim() : ''
  if (!plain.startsWith('jk_')) return fail(reply, 401, 'unauthorized', 'Pass your API key as `Authorization: Bearer jk_live_…`')
  const key = await lookupKey(plain)
  if (!key) return fail(reply, 401, 'unauthorized', 'Unknown or revoked API key')
  req.key = key
}

const need =
  (scope: ApiScope, service: 'messaging' | 'documents') =>
  async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.key.scopes.includes(scope)) return fail(reply, 403, 'forbidden', `This key lacks the '${scope}' scope`)
    if (!req.key.service_types.includes(service)) return fail(reply, 403, 'service_not_enabled', `Enable the ${service} service in your dashboard first`)
    // Sending/rendering waits for Jeffi's approval; reads and previews don't.
    const gate = req.key.pending_services.find(p => p.service === service)
    if (gate && (scope === 'messages:send' || scope === 'documents:render')) {
      return gate.status === 'rejected'
        ? fail(reply, 403, 'service_rejected', `Your ${service} access was not approved. Contact support@jeffistores.in.`)
        : fail(reply, 403, 'service_pending_approval', `Your ${service} access is under review — sending starts once Jeffi approves it (usually the same day).`)
    }
  }

// Idempotency-Key on POST/PATCH: the stored response is replayed for 24 h (idempotency.ts).
const idem = idempotencyHooks(idempotencyStore(cpQuery), req => req.key.id)

// A keyed send carries its dedupe key to messaging, so a re-run after a lost answer doesn't send twice.
function forwardBody(req: FastifyRequest, path: string): unknown {
  const body = (req.body ?? {}) as Record<string, unknown>
  const key = path === '/messages' ? idempotencyKey(req) : null
  const meta = body.metadata ?? {}
  if (!key || typeof meta !== 'object' || Array.isArray(meta)) return body
  return { ...body, metadata: { ...meta, dedupe_key: dedupeKeyFor(req.key.id, key) } }
}

/** Forward to a service with a short-lived HMAC token carrying the tenant. */
async function proxy(req: FastifyRequest, reply: FastifyReply, base: string, path: string, kind: 'messages' | 'documents' | null, map?: (body: any) => any) {
  const token = signServiceToken({ service: 'public-api', tenantId: req.key.tenant_id, tenantSlug: req.key.tenant_slug, apiKeyId: req.key.id }, 60)
  const res = await undici(base + path, {
    method: req.method as 'GET' | 'POST' | 'PUT' | 'DELETE',
    headers: { authorization: `Bearer ${token}`, 'x-request-id': req.id, ...(req.method === 'POST' || req.method === 'PUT' ? { 'content-type': 'application/json' } : {}) },
    body: req.method === 'POST' || req.method === 'PUT' ? JSON.stringify(forwardBody(req, path)) : undefined,
  })
  const ctype = String(res.headers['content-type'] ?? '')
  if (!ctype.includes('json')) {
    // Binary passthrough (PDFs, images, ZIPs) — streamed, not buffered.
    touchKey(req.key.id, null)
    for (const h of ['content-type', 'content-disposition', 'cache-control']) if (res.headers[h]) reply.header(h, res.headers[h] as string)
    return reply.code(res.statusCode).send(res.body)
  }
  const text = await res.body.text()
  let body: any = text
  try {
    body = JSON.parse(text)
  } catch {}
  const spend = res.statusCode === 200 && kind ? toPaise(Number(body?.charged_inr ?? body?.price_inr ?? 0)) : 0
  touchKey(req.key.id, res.statusCode === 200 ? kind : null, spend)
  if (map && res.statusCode === 200) body = map(body)
  return reply.code(res.statusCode).send(body)
}

const enc = (s: string) => encodeURIComponent(s)
const publicBase = (req: FastifyRequest) => (process.env.PUBLIC_API_URL || `${req.protocol}://${req.host}`).replace(/\/$/, '')
const qs = (req: FastifyRequest) => {
  const i = req.url.indexOf('?')
  return i === -1 ? '' : req.url.slice(i)
}

app.register(async v1 => {
  v1.addHook('preHandler', auth)
  v1.addHook('preHandler', v1.rateLimit())
  v1.addHook('preHandler', idem.preHandler)
  v1.addHook('onSend', idem.onSend)

  v1.post('/messages', { preHandler: need('messages:send', 'messaging') }, (req, reply) => proxy(req, reply, MESSAGING_URL, '/messages', 'messages'))
  v1.post('/media', { preHandler: need('messages:send', 'messaging'), bodyLimit: 22_000_000 }, (req, reply) => proxy(req, reply, MESSAGING_URL, '/media', null))
  v1.post('/messages/batch', { preHandler: need('messages:send', 'messaging') }, (req, reply) => proxy(req, reply, MESSAGING_URL, '/messages/batch', 'messages'))
  // Bulk = async jobs: POST returns 202 + the job; poll GET …/bulk/:id, then page through …/items.
  const msgBulk = { preHandler: need('messages:send', 'messaging') }
  v1.post('/messages/bulk', { ...msgBulk, bodyLimit: 10_000_000 }, (req, reply) => proxy(req, reply, MESSAGING_URL, '/messages/bulk', null))
  v1.get('/messages/bulk', msgBulk, (req, reply) => proxy(req, reply, MESSAGING_URL, '/messages/bulk' + qs(req), null))
  v1.get<{ Params: { id: string } }>('/messages/bulk/:id', msgBulk, (req, reply) => proxy(req, reply, MESSAGING_URL, `/messages/bulk/${enc(req.params.id)}`, null))
  v1.get<{ Params: { id: string } }>('/messages/bulk/:id/items', msgBulk, (req, reply) => proxy(req, reply, MESSAGING_URL, `/messages/bulk/${enc(req.params.id)}/items` + qs(req), null))
  v1.post<{ Params: { id: string } }>('/messages/bulk/:id/cancel', msgBulk, (req, reply) => proxy(req, reply, MESSAGING_URL, `/messages/bulk/${enc(req.params.id)}/cancel`, null))
  v1.post<{ Params: { id: string } }>('/messages/bulk/:id/retry', msgBulk, (req, reply) => proxy(req, reply, MESSAGING_URL, `/messages/bulk/${enc(req.params.id)}/retry`, null))
  v1.get('/messages', { preHandler: need('messages:send', 'messaging') }, (req, reply) => proxy(req, reply, MESSAGING_URL, '/messages' + qs(req), null))
  v1.get<{ Params: { id: string } }>('/messages/:id', { preHandler: need('messages:send', 'messaging') }, (req, reply) => proxy(req, reply, MESSAGING_URL, `/messages/${req.params.id}`, null))
  // Templates = the templates library (the same records as the dashboard's Messaging → Templates):
  // your copies plus the standard templates; saving a standard slug creates your own copy.
  // Slugs contain '/', so URL-encode them in paths (cart%2Fabandoned).
  const read = { preHandler: need('templates:read', 'messaging') }
  const write = { preHandler: need('templates:write', 'messaging') }
  v1.get('/templates', read, (req, reply) => proxy(req, reply, MESSAGING_URL, '/v2/templates' + qs(req), null))
  v1.get<{ Params: { channel: string; slug: string } }>('/templates/:channel/:slug', read, (req, reply) =>
    proxy(req, reply, MESSAGING_URL, `/v2/templates/${req.params.channel}/${enc(req.params.slug)}` + qs(req), null))
  v1.get<{ Params: { channel: string } }>('/templates/:channel/versions', read, (req, reply) => proxy(req, reply, MESSAGING_URL, `/v2/templates/${req.params.channel}/versions`, null)) // :channel = template id
  v1.post('/templates/preview', read, (req, reply) => proxy(req, reply, MESSAGING_URL, '/v2/templates/preview', null))
  v1.post('/templates/validate', read, (req, reply) => proxy(req, reply, MESSAGING_URL, '/v2/templates/validate', null))
  v1.post('/templates', write, (req, reply) => proxy(req, reply, MESSAGING_URL, '/v2/templates', null))
  v1.put<{ Params: { id: string } }>('/templates/:id', write, (req, reply) => proxy(req, reply, MESSAGING_URL, `/v2/templates/${req.params.id}`, null))
  v1.post<{ Params: { id: string } }>('/templates/:id/publish', write, (req, reply) => proxy(req, reply, MESSAGING_URL, `/v2/templates/${req.params.id}/publish`, null))
  v1.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/templates/:id/submit-approval', write, (req, reply) => {
    req.body = { ...(req.body ?? {}), templateId: req.params.id }
    return proxy(req, reply, MESSAGING_URL, '/v2/templates/wa/submit-approval', null)
  })
  v1.post('/templates/sync-approval', write, (req, reply) => proxy(req, reply, MESSAGING_URL, '/v2/templates/wa/sync-approval', null))
  v1.delete<{ Params: { channel: string; slug: string } }>('/templates/:channel/:slug', write, (req, reply) =>
    proxy(req, reply, MESSAGING_URL, `/v2/templates/${req.params.channel}/${enc(req.params.slug)}`, null))
  v1.post<{ Params: { type: string } }>('/documents/:type', { preHandler: need('documents:render', 'documents') }, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/${req.params.type}`, 'documents'))
  const docsRead = { preHandler: need('documents:read', 'documents') }
  v1.get('/documents', docsRead, (req, reply) => proxy(req, reply, DOCUMENTS_URL, '/documents' + qs(req), null))
  const docsRender = { preHandler: need('documents:render', 'documents') }
  const zipUrl = (req: FastifyRequest) => (j: any) => ({ ...j, zip_url: j.zip_url ? `${publicBase(req)}/v1${j.zip_url}` : undefined })
  v1.post('/documents/bulk', { ...docsRender, bodyLimit: 10_000_000 }, (req, reply) => proxy(req, reply, DOCUMENTS_URL, '/documents/bulk', null, zipUrl(req)))
  v1.get('/documents/bulk', docsRead, (req, reply) => proxy(req, reply, DOCUMENTS_URL, '/documents/bulk' + qs(req), null, b => ({ ...b, items: b.items.map(zipUrl(req)) })))
  v1.get<{ Params: { id: string } }>('/documents/bulk/:id', docsRead, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/bulk/${enc(req.params.id)}`, null, zipUrl(req)))
  v1.get<{ Params: { id: string } }>('/documents/bulk/:id/items', docsRead, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/bulk/${enc(req.params.id)}/items` + qs(req), null))
  v1.get<{ Params: { id: string } }>('/documents/bulk/:id/zip', docsRead, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/bulk/${enc(req.params.id)}/zip`, null))
  v1.post<{ Params: { id: string } }>('/documents/bulk/:id/cancel', docsRender, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/bulk/${enc(req.params.id)}/cancel`, null, zipUrl(req)))
  v1.post<{ Params: { id: string } }>('/documents/bulk/:id/retry', docsRender, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/bulk/${enc(req.params.id)}/retry`, null, zipUrl(req)))
  v1.get('/documents/designs', docsRead, (req, reply) => proxy(req, reply, DOCUMENTS_URL, '/designs', null, b => ({
    ...b, designs: b.designs.map((d: any) => ({ ...d, thumbnail_url: `${publicBase(req)}/v1/documents${d.thumbnail_url}` })),
  })))
  v1.get<{ Params: { key: string; type: string } }>('/documents/designs/:key/preview/:type', docsRead, (req, reply) =>
    proxy(req, reply, DOCUMENTS_URL, `/designs/${encodeURIComponent(req.params.key)}/preview/${encodeURIComponent(req.params.type)}` + qs(req), null))
  v1.get<{ Params: { id: string } }>('/documents/:id', { preHandler: need('documents:read', 'documents') }, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/${req.params.id}`, null))
  v1.get<{ Params: { id: string } }>('/documents/:id/pdf', { preHandler: need('documents:read', 'documents') }, (req, reply) => proxy(req, reply, DOCUMENTS_URL, `/documents/${req.params.id}/pdf`, null))
  v1.get('/wallet', { preHandler: async (req, reply) => { if (!req.key.scopes.includes('wallet:read')) return fail(reply, 403, 'forbidden', "This key lacks the 'wallet:read' scope") } }, async req => {
    const since = new Date()
    since.setHours(0, 0, 0, 0)
    const [balance, spent] = await Promise.all([wallet.getBalance(req.key.tenant_id), wallet.spendSince(req.key.tenant_id, since)])
    touchKey(req.key.id, null)
    return { balance_inr: balance, spent_today_inr: spent, currency: 'INR' }
  })
}, { prefix: '/v1' })

// /v1/admin/* and /v1/platform/*: jfc_/jsa_ tokens, forwarded to the store's admin (or the controller).
registerAdminGateway(app, {
  lookupToken: lookupAdminToken,
  resolveStore,
  send: (url, opts) => undici(url, { ...opts, headersTimeout: 120_000, bodyTimeout: 300_000 }),
  idem: redis
    ? {
        get: k => redis.get(k),
        set: (k, v) => redis.set(k, v, 'EX', 86400),
        claim: async (k, v, ttl) => (await redis.set(k, v, 'EX', ttl, 'NX')) === 'OK',
        del: k => redis.del(k),
      }
    : null,
  rateLimit: app.rateLimit(),
})

// Design thumbnails need no key (usable as plain <img> sources): one set, and one for stores outside India (?sample=abroad).
app.get<{ Params: { key: string }; Querystring: { sample?: string } }>('/v1/documents/designs/:key/thumbnail.png', async (req, reply) => {
  const res = await undici(`${DOCUMENTS_URL}/designs/${encodeURIComponent(req.params.key)}/thumbnail.png${req.query.sample === 'abroad' ? '?sample=abroad' : ''}`)
  if (res.statusCode !== 200) { await res.body.dump(); return fail(reply, 404, 'not_found', 'Unknown design') }
  return reply.header('content-type', 'image/png').header('cache-control', 'public, max-age=86400').send(Buffer.from(await res.body.arrayBuffer()))
})

// Public document viewer (token-only; no API key) — proxied to the document service.
app.get<{ Params: { token: string } }>('/d/:token/pdf', async (req, reply) => {
  const res = await undici(`${DOCUMENTS_URL}/view/${encodeURIComponent(req.params.token)}/pdf`)
  if (res.statusCode !== 200) { await res.body.dump(); return fail(reply, 404, 'not_found', 'Document not found') }
  for (const h of ['content-type', 'content-disposition']) if (res.headers[h]) reply.header(h, res.headers[h] as string)
  return reply.send(Buffer.from(await res.body.arrayBuffer()))
})
app.get<{ Params: { token: string } }>('/d/:token', async (req, reply) => {
  const res = await undici(`${DOCUMENTS_URL}/view/${encodeURIComponent(req.params.token)}`)
  reply.header('content-type', res.headers['content-type'] ?? 'text/html')
  return reply.code(res.statusCode).send(await res.body.text())
})

app.setNotFoundHandler((_req, reply) => fail(reply, 404, 'not_found', 'No such endpoint — see /docs'))
app.setErrorHandler((err: any, req, reply) => {
  if (err.statusCode === 429) return reply.code(429).send({ error: 'rate_limited', message: 'Too many requests; slow down' })
  if (err.validation) return fail(reply, 400, 'validation_error', err.message)
  req.log.error(err)
  return fail(reply, 502, 'upstream_error', 'A downstream service failed')
})

const port = Number(process.env.PORT || 3100)
await app.listen({ port, host: '0.0.0.0' })

if (!process.env.VITEST) {
  onClose(() => cp().end())
  onClose(() => redis?.quit())
  onClose(shutdownTelemetry)
  shutdownOnSignals(app)
}
