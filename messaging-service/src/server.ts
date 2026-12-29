import '@jeffi/telemetry/register'
import Fastify, { type FastifyRequest } from 'fastify'
import formbody from '@fastify/formbody'
import rateLimit from '@fastify/rate-limit'
import { randomUUID } from 'node:crypto'
import { ZodError, z } from 'zod'
import type pg from 'pg'
import { SendMessageRequest, BatchMessageRequest, BulkMessagesRequest, SendPushRequest, UpsertTemplateRequest, UpsertLibraryTemplateRequest, UpdateLibraryTemplateRequest, TemplateQuery, Channel } from '@jeffi/api-contracts'
import { verifyServiceToken, bearer, type ServiceClaims } from '@jeffi/service-auth'
import { followsProviderPrice, mediaPriceInr, usdToInr } from '@jeffi/pricing'
import { ensurePricing } from './pricing-sheet.js'
import * as wallet from '@jeffi/wallet'
import { sendPush } from '@jeffi/push'
import { resolveServiceScope, scopeSql, inScope, verifyLink, endCachedPools } from '@jeffi/tenancy'
import { db, one } from './db.js'
import { assertChannelOn, sendMessage, getMessage, resolveTemplate, systemVars, toApi as msgToApi, SendError, startSendRetryWorker, type MessageRow } from './send.js'
import { listTemplates, upsertTemplate, archiveTemplate, toApi as tplToApi } from './templates.js'
import * as tpl from './templates-v2.js'
import { CATALOG, WA_APPROVED_SIDS, platformOwn } from '../seed/catalog.js'
import { TRANSLATIONS } from '../seed/translations.js'
import * as twContent from './providers/twilio-content.js'
import { priceUsd, twilioSignatureValid } from './providers/twilio.js'
import { poolsForTenant } from './pools.js'
import * as wa from './wa-approval.js'
import { applySmsEvent, applyStatus, startDeliverySync } from './delivery.js'
import * as gov from './governance.js'
import { render as renderVars, missingKeys } from './render.js'
import { storeRegion } from './store-settings.js'
import { DEFAULT_CURRENCY, createFormatters, currencyDigits } from '@jeffi/i18n'
import { shellIn, wrapEmail } from './mail-shell.js'
import { hostMedia, hostUrl, MediaError } from './media.js'
import { randomBytes } from 'node:crypto'
import { createJob, getJob, listJobs, listItems, cancelJob, retryJob, jobToApi, startWorker, BulkItemError } from '@jeffi/bulk'
import { onClose, onStop, onStopAndWait, trackWork } from '@jeffi/tenancy/src/lifecycle'
import { shutdownTelemetry } from '@jeffi/telemetry'
import { pingPool, probe, readiness } from '@jeffi/tenancy/src/probes'
import { shutdownOnSignals } from '@jeffi/tenancy/src/node-shutdown'

// keepAliveTimeout above Traefik's 90 s backend idleConnTimeout, so Traefik drops an idle socket before we do.
export const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, keepAliveTimeout: 95_000 })

// Accept an empty JSON body (DELETE / body-less POST with Content-Type: application/json).
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  try { done(null, body ? JSON.parse(body as string) : {}) } catch (e: any) { e.statusCode = 400; done(e, undefined) }
})
await app.register(formbody)

declare module 'fastify' {
  interface FastifyRequest {
    claims: ServiceClaims
  }
}

const scope = await resolveServiceScope()

// A flood ceiling, not a quota: internal tokens skip it and API keys are limited per key at the gateway.
await app.register(rateLimit, {
  hook: 'preHandler',
  max: Number(process.env.RATE_LIMIT_PER_MIN) || 3000,
  timeWindow: '1 minute',
  allowList: req => !!req.claims?.internal,
  keyGenerator: req => (req.claims ? `t:${req.claims.tenantId}` : String(req.headers['x-real-ip'] || req.ip)),
  errorResponseBuilder: (_req, ctx) => Object.assign(new Error(`Rate limit exceeded, retry in ${ctx.after}`), { status: 429, code: 'rate_limited' }),
})

// An internal send as the platform that goes out from a store's numbers (its staff's verification codes). Only the
// platform tenant's internal tokens carry it, never the public API's.
const platformSendFor = (c: ServiceClaims) => (c.internal && c.tenantId === tpl.PLATFORM_TENANT_ID ? c.senderTenant : undefined)

// Every non-webhook route needs a gateway-issued service token.
app.addHook('onRequest', async (req, reply) => {
  if (req.url.startsWith('/webhooks') || req.url.startsWith('/s/') || req.url === '/healthz' || req.url === '/readyz') return
  const claims = verifyServiceToken(bearer(req as FastifyRequest))
  if (!claims) return reply.code(401).send({ error: 'unauthorized', message: 'Missing or invalid service token' })
  // A store's pod also takes the platform's send of that store's staff code, which its admin pod sends here.
  const ownStoreSend = req.method === 'POST' && req.url === '/messages' && !!scope.tenantId && platformSendFor(claims) === scope.tenantId
  if (!inScope(scope, claims.tenantId) && !ownStoreSend) return reply.code(403).send({ error: 'forbidden', message: 'This service belongs to another tenant' })
  req.claims = claims
})

app.setErrorHandler((err: any, _req, reply) => {
  if (err instanceof SendError) return reply.code(err.status).send({ error: err.code, message: err.message, details: err.details })
  if (err instanceof ZodError) {
    const wrong = err.issues.slice(0, 3).map(i => [i.path.join('.'), i.message].filter(Boolean).join(': ')).join('; ')
    return reply.code(400).send({ error: 'validation_error', message: `Invalid request: ${wrong}`, details: err.issues })
  }
  if (err?.status) return reply.code(err.status).send({ error: typeof err.code === 'string' && !err.code.startsWith('FST_') ? err.code : 'request_error', message: err.message })
  app.log.error(err)
  return reply.code(500).send({ error: 'internal_error', message: 'Something went wrong' })
})

app.get('/healthz', async () => ({ ok: true, service: 'messaging' }))
const dbReady = probe('db', () => pingPool(db))
app.get('/readyz', async (_req, reply) => {
  const r = await readiness({ db: dbReady })
  return reply.code(r.status).send(r.body)
})

// ── messages ──
app.post('/messages', async req => {
  const body = SendMessageRequest.parse(req.body)
  const { tenantId, tenantSlug, apiKeyId, internal } = req.claims
  return msgToApi(await sendMessage({ tenantId, tenantSlug, apiKeyId, internal, space: spaceOf(req), senderTenant: platformSendFor(req.claims) }, body))
})

app.post('/messages/batch', async req => {
  const body = BatchMessageRequest.parse(req.body)
  const { tenantId, tenantSlug, apiKeyId } = req.claims
  const batchId = randomUUID()
  const rejected: { to: string; reason: string }[] = []
  let accepted = 0
  // Sequential on purpose: provider rate limits + wallet row lock. A worker queue comes with scale.
  for (const r of body.recipients) {
    try {
      const m = await sendMessage({ tenantId, tenantSlug, apiKeyId, batchId, space: spaceOf(req) }, {
        channel: body.channel,
        to: r.to,
        template: body.template,
        subject: body.subject,
        variables: { ...(body.variables ?? {}), ...(r.variables ?? {}) },
        reference: r.reference,
        media_url: r.media_url ?? body.media_url,
        button_url: r.button_url ?? body.button_url,
        locale: r.locale,
        localized_variables: r.localized_variables,
      } as SendMessageRequest)
      if (m.status === 'sent') accepted++
      else rejected.push({ to: r.to, reason: m.error ?? m.status })
    } catch (e: any) {
      rejected.push({ to: r.to, reason: e instanceof SendError ? e.code : 'error' })
      if (e instanceof SendError && (e.code === 'insufficient_balance' || e.code === 'channel_disabled')) break
    }
  }
  return { batch_id: batchId, accepted, rejected }
})

// ── media: host an image/video/PDF (a URL from anywhere, or uploaded base64) on the CDN for WhatsApp headers ──
app.post<{ Body: { url?: string; data?: string; content_type?: string } }>('/media', { bodyLimit: 22_000_000 }, async req => {
  const { tenantId } = req.claims
  const b = req.body ?? {}
  if (!b.url && !b.data) throw new SendError(422, 'invalid_request', 'Pass url, or data (base64) with content_type')
  const host = b.url
    ? hostUrl(b.url).then(h => h.url)
    : hostMedia(Buffer.from(b.data!, 'base64'), (b.content_type ?? '').toLowerCase()).then(h => h.url)
  const url = await host.catch(e => { throw e instanceof MediaError ? new SendError(e.status, e.code, e.message) : e })
  const id = randomUUID()
  const priceInr = mediaPriceInr()
  const debit = await wallet.debit({ tenantId, amountInr: priceInr, category: 'media', externalRef: `media:${id}`, note: 'media hosted' })
  if (!debit.ok) throw new SendError(402, 'insufficient_balance', `Wallet balance ₹${debit.balance.toFixed(2)} is below the ₹${priceInr.toFixed(2)} needed.`)
  return { id, url, charged_inr: debit.charged ? priceInr : 0 }
})

// ── push: the store's own app over FCM. Internal callers only; free, so no wallet debit. One log row per token. ──
app.post('/push', async req => {
  if (!req.claims.internal) throw Object.assign(new Error('internal only'), { status: 403, code: 'forbidden' })
  const b = SendPushRequest.parse(req.body)
  const results = await sendPush(b.tokens, { title: b.title, body: b.body, image: b.image, link: b.link, category: b.category, collapseKey: b.collapse_key, data: b.data })
  if (results.length) {
    await db.query(
      `INSERT INTO messages (tenant_id, channel, to_address, subject, body, status, provider, provider_ref, price_inr, error, reference, metadata)
       SELECT $1, 'push', t.token, $2, $3, t.status, 'fcm', t.ref, 0, t.error, $4, $5
       FROM unnest($6::text[], $7::text[], $8::text[], $9::text[]) AS t(token, status, ref, error)`,
      [req.claims.tenantId, b.title, b.body, b.reference ?? null, { internal: true, category: b.category, link: b.link ?? null, ...(b.locale ? { locale: b.locale } : {}) },
        results.map(r => r.token), results.map(r => (r.ok ? 'sent' : 'failed')),
        results.map(r => r.messageId?.split('/').pop()?.slice(0, 80) ?? null), results.map(r => r.error ?? null)]
    ).catch(e => app.log.error({ err: e }, 'push log failed'))
  }
  return { results: results.map(r => ({ token: r.token, ok: r.ok, message_id: r.messageId ?? null, error: r.error ?? null, invalid_token: r.invalidToken })) }
})

// Amazon's SMS delivery event, passed on by the controller, whose webhook Amazon calls. The body sets the wallet charge,
// so only the platform's own token may post it.
const SmsEventBody = z.object({
  message_id: z.string().min(1).max(200),
  status: z.enum(['sent', 'delivered', 'failed']),
  price: z.number().nonnegative().nullish(),
  carrier_fee: z.number().nonnegative().nullish(),
  reason: z.string().max(500).nullish(),
})
app.post('/messages/sms-event', async req => {
  if (!req.claims.internal || req.claims.tenantId !== tpl.PLATFORM_TENANT_ID) throw Object.assign(new Error('platform only'), { status: 403, code: 'forbidden' })
  return { ok: true, applied: await applySmsEvent(SmsEventBody.parse(req.body)) }
})

// ── bulk (async; worker below) ──
app.post('/messages/bulk', { bodyLimit: 10_000_000 }, async (req, reply) => {
  const b = BulkMessagesRequest.parse(req.body)
  const { tenantId, tenantSlug, apiKeyId } = req.claims
  await assertChannelOn(tenantId, b.channel, spaceOf(req))
  if (!(await resolveTemplate(tenantId, b.channel, b.template, spaceOf(req)))) throw new SendError(404, 'template_not_found', `No ${b.channel} template '${b.template}'`)
  const inputs = b.recipients.map(r => ({
    channel: b.channel, to: r.to, template: b.template, subject: b.subject,
    variables: { ...(b.variables ?? {}), ...(r.variables ?? {}) }, reference: r.reference,
    media_url: r.media_url ?? b.media_url, button_url: r.button_url ?? b.button_url,
    locale: r.locale, localized_variables: r.localized_variables,
  }))
  const job = await createJob(db, { kind: 'messages', tenantId, apiKeyId, reference: b.reference, inputs,
    options: { channel: b.channel, template: b.template, space: spaceOf(req), tenantSlug } })
  return reply.code(202).send(jobToApi(job))
})
app.get<{ Querystring: { limit?: string; cursor?: string } }>('/messages/bulk', async req =>
  listJobs(db, req.claims.tenantId, 'messages', { limit: Number(req.query.limit), cursor: req.query.cursor }))
async function bulkJob(req: FastifyRequest<{ Params: { id: string } }>) {
  const job = await getJob(db, req.claims.tenantId, 'messages', req.params.id)
  if (!job) throw new SendError(404, 'not_found', 'Bulk job not found')
  return job
}
app.get<{ Params: { id: string } }>('/messages/bulk/:id', async req => jobToApi(await bulkJob(req)))
app.get<{ Params: { id: string }; Querystring: { status?: string; cursor?: string; limit?: string } }>('/messages/bulk/:id/items', async req => {
  const job = await bulkJob(req)
  const { rows, next_cursor } = await listItems(db, job.id, { status: req.query.status, cursor: req.query.cursor, limit: Number(req.query.limit) })
  const ids = rows.map(r => r.result_id).filter(Boolean)
  const msgs = new Map((await db.query<MessageRow>(`SELECT * FROM messages WHERE id = ANY($1)`, [ids])).rows.map(m => [m.id, m]))
  return {
    items: rows.map(r => ({ seq: r.seq, status: r.status, error: r.error, reference: r.input?.reference ?? null, to: r.input?.to,
      result: r.result_id && msgs.get(r.result_id) ? msgToApi(msgs.get(r.result_id)!) : null })),
    next_cursor,
  }
})
app.post<{ Params: { id: string } }>('/messages/bulk/:id/cancel', async req => jobToApi(await cancelJob(db, await bulkJob(req))))
app.post<{ Params: { id: string } }>('/messages/bulk/:id/retry', async req => jobToApi(await retryJob(db, await bulkJob(req))))

app.get<{ Params: { id: string } }>('/messages/:id', async (req, reply) => {
  const m = await getMessage(req.claims.tenantId, req.params.id)
  if (!m) return reply.code(404).send({ error: 'not_found', message: 'Message not found' })
  return msgToApi(m)
})

app.get<{ Querystring: { limit?: string; cursor?: string; channel?: string; batch_id?: string } }>('/messages', async req => {
  const limit = Math.min(Number(req.query.limit ?? 50), 200)
  const rows = await db.query<MessageRow>(
    `SELECT * FROM messages WHERE tenant_id=$1 AND ($2::text IS NULL OR channel=$2) AND ($3::timestamptz IS NULL OR created_at < $3)
       AND ($5::uuid IS NULL OR batch_id=$5)
     ORDER BY created_at DESC LIMIT $4`,
    [req.claims.tenantId, req.query.channel ?? null, req.query.cursor ?? null, limit, /^[0-9a-f-]{36}$/i.test(req.query.batch_id ?? '') ? req.query.batch_id : null]
  )
  const items = rows.rows.map(msgToApi)
  return { items, next_cursor: items.length === limit ? items[items.length - 1].created_at : null }
})

// ── templates ──
app.get('/templates', async req => {
  const qs = TemplateQuery.parse(req.query)
  return { items: (await listTemplates(req.claims.tenantId, qs.channel, qs.include_system)).map(tplToApi) }
})
app.post('/templates', async req => {
  const body = UpsertTemplateRequest.parse(req.body)
  return tplToApi((await upsertTemplate(req.claims.tenantId, body))!)
})
app.delete<{ Params: { channel: string; slug: string } }>('/templates/:channel/:slug', async (req, reply) => {
  const n = await archiveTemplate(req.claims.tenantId, Channel.parse(req.params.channel), req.params.slug)
  if (!n) return reply.code(404).send({ error: 'not_found', message: 'Template not found' })
  return { ok: true }
})

// ── templates v2 (three-level: family → template → variant → version) ──

const poolFor = (req: FastifyRequest) => poolsForTenant(req.claims.tenantId)
// Store (admin + store sends) and Messaging API (console + API keys) keep separate template copies.
const spaceOf = (req: FastifyRequest): tpl.Space => req.claims.space ?? (req.claims.service === 'public-api' ? 'api' : 'store')
// A store whose currency isn't the rupee reads the shared templates with its own sign before each amount; null keeps them as stored.
const currencyOf = (req: FastifyRequest) =>
  storeRegion(req.claims.tenantId).then(r => (r.currency === DEFAULT_CURRENCY ? null : r.currency), () => null)

// Jeffi's controls apply to API customers (space 'api'), never to admin (internal) calls.
const governed = (req: FastifyRequest) => spaceOf(req) === 'api' && req.claims.tenantId !== tpl.PLATFORM_TENANT_ID
const settingsFor = (req: FastifyRequest) => (governed(req) ? gov.getSettings(req.claims.tenantId) : null)
const isAdmin = (req: FastifyRequest) => !!req.claims.internal
const by = (req: FastifyRequest) => (req.claims as any).actor ?? (isAdmin(req) ? 'jeffi-admin' : null)

// The controller's master control: only its proxy sets `standards` (with internal and the platform tenant), and only it
// edits the standard templates. The flagship's own admin edits the flagship's own templates; stores edit their own.
const isFlagship = (req: FastifyRequest) => req.claims.tenantId === tpl.PLATFORM_TENANT_ID
const isMaster = (req: FastifyRequest) => !!req.claims.internal && req.claims.standards === true && isFlagship(req)
const httpErr = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code })
const standardErr = (message = 'Standard templates are managed by the platform. Make your own copy to change it.') => httpErr(409, 'standard_template', message)

// Store-space write to a template by id: the row it may touch, null = not found; a standard throws 409 for everyone but
// the master. Other spaces return the caller's own row as before.
async function writable(req: FastifyRequest, id: string): Promise<tpl.FullTemplate | null> {
  const { pool, pools } = await poolFor(req)
  const space = spaceOf(req)
  const own = await tpl.findById(pool, req.claims.tenantId, id, space)
  if (space !== 'store') return own
  if (!isFlagship(req)) {
    if (!own) { if (await tpl.findById(pools.platform, tpl.PLATFORM_TENANT_ID, id)) throw standardErr(); return null }
    if (await tpl.isStandard(pools, own.template.channel, own.family.slug, true)) throw standardErr()
    return own
  }
  if (!own) return null
  if (isMaster(req)) return own.family.flagship_only ? null : own
  if (!own.family.flagship_only) throw standardErr()
  return own
}

// Store-space create by slug+channel: throws 409 for a standard (or a slug the flagship's two kinds of template share);
// returns the flag a new flagship family is created with (undefined off the flagship: the column may not exist). The
// master's new template stays in the controller unless it is made with in_stores.
async function createFlag(req: FastifyRequest, channel: string, slug: string, inStores: boolean): Promise<{ flagshipOnly?: boolean; stores?: tpl.StoresState }> {
  if (spaceOf(req) !== 'store') return {}
  const { pools } = await poolFor(req)
  if (!isFlagship(req)) {
    if (await tpl.isStandard(pools, channel, slug)) throw standardErr('That slug belongs to a standard template. Pick another for your own.')
    return {}
  }
  const fam = await tpl.flagshipFamily(pools, slug)
  if (isMaster(req)) {
    if (fam?.flagship_only) throw httpErr(409, 'slug_taken', 'That slug is used by one of the flagship’s own templates. Pick another.')
    return { flagshipOnly: false, stores: inStores ? 'published' : 'private' }
  }
  if (fam && !fam.flagship_only) {
    if (await tpl.isStandard(pools, channel, slug)) throw standardErr()
    throw httpErr(409, 'slug_taken', 'That slug is used by a standard template. Pick another.')
  }
  return { flagshipOnly: true }
}

async function guardEdit(req: FastifyRequest) {
  const s = await settingsFor(req)
  if (s) gov.assertCanEdit(s, isAdmin(req))
  return s
}
async function afterSave(req: FastifyRequest, pool: pg.Pool, saved: tpl.FullTemplate, s: gov.MessagingSettings | null) {
  if (!s || !saved.variant) return saved
  await gov.markReview(pool, saved.variant.id, isAdmin(req) || !s.review_required, by(req))
  return (await tpl.findById(pool, req.claims.tenantId, saved.template.id, spaceOf(req))) ?? saved
}

app.get('/v2/settings', async req => (governed(req) ? gov.getSettings(req.claims.tenantId) : gov.getSettings(tpl.PLATFORM_TENANT_ID)))
app.put('/v2/settings', async req => {
  if (!isAdmin(req)) throw Object.assign(new Error('Only Jeffi can change these settings'), { status: 403, code: 'forbidden' })
  const b = z.object({
    standard_templates: z.enum(['all', 'selected']).optional(),
    allowed: z.array(z.object({ channel: Channel, slug: z.string().min(1).max(120) })).max(1000).optional(),
    editing_enabled: z.boolean().optional(),
    review_required: z.boolean().optional(),
  }).parse(req.body ?? {})
  return gov.putSettings(req.claims.tenantId, b, by(req))
})
app.get('/v2/templates/review', async req => {
  if (!isAdmin(req)) throw Object.assign(new Error('internal only'), { status: 403 })
  const { pool } = await poolFor(req)
  return { items: await gov.reviewQueue(pool, req.claims.tenantId) }
})
app.post<{ Params: { id: string } }>('/v2/templates/:id/review', async (req, reply) => {
  if (!isAdmin(req)) throw Object.assign(new Error('internal only'), { status: 403 })
  const b = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(1000).optional() }).parse(req.body ?? {})
  const { pool } = await poolFor(req)
  const ok = await gov.reviewDecision(pool, req.claims.tenantId, req.params.id, b.decision, b.note ?? null, by(req))
  if (!ok) return reply.code(409).send({ error: 'not_pending', message: 'That template has no change waiting for review' })
  return { ok: true }
})

app.get<{ Params: { channel: string; slug: string }; Querystring: { locale?: string; source?: string } }>(
  '/v2/templates/:channel/:slug',
  async (req, reply) => {
    const { pools } = await poolFor(req)
    const channel = Channel.parse(req.params.channel)
    // ?source=platform: force the platform default (skip tenant override) — "Reset to platform default" uses it.
    const t = req.query.source === 'platform'
      ? await tpl.findPlatformBySlug(pools, channel, req.params.slug, req.query.locale ?? 'en')
      : await tpl.findBySlugWithDefaults(pools, req.claims.tenantId, channel, req.params.slug, req.query.locale ?? 'en', spaceOf(req), { master: isMaster(req) })
    if (!t) return reply.code(404).send({ error: 'not_found' })
    const s = await settingsFor(req)
    if (s && !isAdmin(req) && t.family.tenant_id === tpl.PLATFORM_TENANT_ID && !gov.standardAllowed(s, channel, t.family.slug))
      return reply.code(404).send({ error: 'not_found' })
    return tpl.toApi(t, await currencyOf(req))
  }
)

app.get<{ Params: { id: string } }>('/v2/templates/:id/versions', async req => {
  const { pool } = await poolFor(req)
  const t = await tpl.findById(pool, req.claims.tenantId, req.params.id, spaceOf(req))
  if (!t?.variant || (isMaster(req) && t.family.flagship_only)) return { items: [] }
  const [items, currency] = await Promise.all([tpl.listVersions(pool, t.variant.id), currencyOf(req)])
  return { items: currency ? items.map(v => tpl.inCurrency(v, currency)) : items }
})

// ?tag=page:order keeps one page's templates; ?with_body=1 adds each one's body (one call, no N+1). ?every=1: the
// controller's campaigns and workflows also pick from what it keeps from the stores (its server's call, never an admin page's).
app.get<{ Querystring: { channel?: string; tag?: string; with_body?: string; every?: string } }>('/v2/templates', async req => {
  const { pools } = await poolFor(req)
  const every = req.query.every === '1' && isFlagship(req) && isAdmin(req) && !req.claims.adminId
  let items = await tpl.listTemplatesWithDefaults(pools, req.claims.tenantId, req.query.channel, spaceOf(req), { tag: req.query.tag || undefined, withBody: req.query.with_body === '1', master: isMaster(req), every })
  const s = await settingsFor(req)
  if (s && !isAdmin(req)) items = items.filter((i: any) => i.source !== 'platform' || gov.standardAllowed(s, i.channel, i.slug))
  if (spaceOf(req) === 'store' && !isMaster(req)) items = await withMetaStatus(req.claims.tenantId, items)
  const currency = await currencyOf(req)
  if (currency) items = items.map((i: any) => tpl.inCurrency(i, currency))
  return { items, settings: s ? { editing_enabled: s.editing_enabled, review_required: s.review_required } : null }
})

// A store on its own Meta number: each WhatsApp template's state on its WABA, which the pickers go by (meta_status).
async function withMetaStatus(tenantId: string, items: any[]) {
  if (!items.some(i => i.channel === 'whatsapp')) return items
  const rows = await (await import('./wa-meta.js')).listStoreTemplates(tenantId).catch(() => [])
  if (!rows.length) return items
  const status = new Map(rows.map(r => [`${r.slug}|${r.locale}`, r.status]))
  return items.map(i => (i.channel === 'whatsapp' ? { ...i, meta_status: status.get(`${i.slug}|${i.locale ?? 'en'}`) ?? status.get(`${i.slug}|en`) ?? null } : i))
}

// API-key callers get strict validation; the dashboards post the editor's richer shape.
const upsertBody = (req: FastifyRequest, partial = false) =>
  (req.claims.service === 'public-api' ? (partial ? UpdateLibraryTemplateRequest : UpsertLibraryTemplateRequest).parse(req.body) : req.body) as tpl.UpsertInput

app.post('/v2/templates', async req => {
  const s = await guardEdit(req)
  const { pool } = await poolFor(req)
  const body = upsertBody(req)
  const flag = await createFlag(req, body.channel, body.slug, (body as { in_stores?: boolean }).in_stores === true)
  return tpl.toApi(await afterSave(req, pool, await tpl.upsertTemplate(pool, req.claims.tenantId, body, spaceOf(req), flag), s), await currencyOf(req))
})

app.delete<{ Params: { channel: string; slug: string } }>('/v2/templates/:channel/:slug', async (req, reply) => {
  await guardEdit(req)
  const { pool, pools } = await poolFor(req)
  const channel = Channel.parse(req.params.channel)
  const store = spaceOf(req) === 'store'
  if (store && !isMaster(req) && await tpl.isStandard(pools, channel, req.params.slug, true)) throw standardErr()
  const own = await tpl.findBySlug(pool, req.claims.tenantId, channel, req.params.slug, 'en', spaceOf(req), store && isMaster(req))
  if (!own) return reply.code(404).send({ error: 'not_found', message: 'No template of yours with that slug (standard templates cannot be deleted)' })
  if (store && isFlagship(req) && !isMaster(req) && !own.family.flagship_only) throw standardErr()
  await tpl.archiveTemplate(pool, req.claims.tenantId, own.template.id, spaceOf(req))
  return { ok: true }
})

app.put<{ Params: { id: string } }>('/v2/templates/:id', async (req, reply) => {
  const s = await guardEdit(req)
  const { pool } = await poolFor(req)
  // Store space: a standard is never forked or edited here (409). Api space: a tenant's first save forks the platform default into its own DB.
  const existing = await writable(req, req.params.id)
    ?? (spaceOf(req) !== 'store' && req.claims.tenantId !== tpl.PLATFORM_TENANT_ID ? tpl.given(await tpl.findById(db, tpl.PLATFORM_TENANT_ID, req.params.id)) : null)
  if (!existing) return reply.code(404).send({ error: 'not_found' })
  const patch = upsertBody(req, true) as any
  // An update that leaves out the content (e.g. only tags or the name) keeps the current content.
  const v = existing.version
  const keep = v && patch.body === undefined ? { body: v.body, blocks: v.blocks ?? undefined, blocks_format: v.blocks_format ?? undefined, layout: v.layout } : {}
  const input: tpl.UpsertInput = {
    ...keep,
    ...(v && patch.subject === undefined && v.subject != null ? { subject: v.subject } : {}),
    ...patch,
    slug: existing.family.slug,
    channel: existing.template.channel as any,
    name: (req.body as any).name ?? existing.family.name,
  }
  return tpl.toApi(await afterSave(req, pool, await tpl.upsertTemplate(pool, req.claims.tenantId, input, spaceOf(req)), s), await currencyOf(req))
})

// The controller's mark on a standard: every store gets it, or it stays in the controller.
app.put<{ Params: { id: string } }>('/v2/templates/:id/stores', async (req, reply) => {
  if (!isMaster(req)) throw httpErr(403, 'forbidden', 'Only the controller gives templates to the stores')
  const { in_stores } = z.object({ in_stores: z.boolean() }).parse(req.body ?? {})
  const { pool } = await poolFor(req)
  const marked = (await writable(req, req.params.id)) && (await tpl.setInStores(pool, req.params.id, in_stores))
  if (!marked) return reply.code(404).send({ error: 'not_found' })
  return { in_stores: marked.stores === 'published' }
})

app.post<{ Params: { id: string }; Body: { versionId: string } }>(
  '/v2/templates/:id/publish',
  async (req, reply) => {
    const s = await guardEdit(req)
    const { pool } = await poolFor(req)
    const t = await writable(req, req.params.id)
    if (!t?.variant) return reply.code(404).send({ error: 'not_found' })
    const ok = await tpl.publishVersion(pool, req.claims.tenantId, t.variant.id, req.body.versionId, spaceOf(req))
    if (!ok) return reply.code(404).send({ error: 'version_not_found' })
    if (s) await gov.markReview(pool, t.variant.id, isAdmin(req) || !s.review_required, by(req))
    return { ok: true }
  }
)

const SAMPLES: Record<string, string> = {
  customer_name: 'Priya Sharma', customer_first_name: 'Priya', first_name: 'Priya', store_name: 'Your Store',
  order_number: 'JS-10234', total: '₹2,499', amount: '₹2,499', product_name: 'Classic Cotton Kurta',
  code: '482913', otp: '482913', ttl_minutes: '10', courier: 'Delhivery', awb: '1234567890123',
  short_url: 'https://jeffi.st/x1y2z3', order_url: 'https://example.com/account/orders/JS-10234',
  product_url: 'https://example.com/p/classic-cotton-kurta', vault_url: 'https://example.com/vault/abc',
  discount: '20%', festival: 'Diwali', ticket: 'T-4521', items: '2 items', reason: '',
}
const SAMPLES_ABROAD: Record<string, string> = {
  customer_name: 'Alex Morgan', customer_first_name: 'Alex', first_name: 'Alex', product_name: 'Classic Cotton Shirt',
  courier: 'DHL', product_url: 'https://example.com/p/classic-cotton-shirt', festival: 'New Year',
}
// A store abroad gets bare amounts in its own currency, as real sends pass them (its templates carry the sign).
const MONEY_SAMPLES = new Set(['total', 'amount'])
const sampleAmount = (currency: string) =>
  createFormatters('en', { currency }).number(2499, { minimumFractionDigits: currencyDigits(currency), maximumFractionDigits: currencyDigits(currency) })
const sampleFor = (key: string, currency?: string | null) =>
  currency && MONEY_SAMPLES.has(key) ? sampleAmount(currency) : (currency ? SAMPLES_ABROAD[key] : undefined) ?? SAMPLES[key] ?? (/^\d+$/.test(key) ? `Sample ${key}` : `[${key.replace(/_/g, ' ')}]`)

app.post<{ Body: { channel: string; slug: string; locale?: string; versionId?: string; variables?: Record<string, any> } }>(
  '/v2/templates/preview',
  async (req, reply) => {
    const { pools } = await poolFor(req)
    const t = await tpl.findBySlugWithDefaults(pools, req.claims.tenantId, req.body.channel, req.body.slug, req.body.locale ?? 'en', spaceOf(req), { master: isMaster(req) })
    if (!t?.version) return reply.code(404).send({ error: 'not_found' })
    const currency = await currencyOf(req)
    const v = currency ? tpl.inCurrency(t.version, currency) : t.version
    const given = { ...(await systemVars(req.claims.tenantId)), ...(req.body.variables ?? {}) }
    // Preview = sample data: anything the caller didn't supply gets a sample value.
    const missing = [...new Set([...missingKeys(v.subject ?? '', given), ...missingKeys(v.body, given), ...missingKeys(v.preheader ?? '', given)])]
    const vars = { ...Object.fromEntries(missing.map(k => [k, sampleFor(k, currency)])), ...given }
    const isEmail = t.template.channel === 'email'
    const subject = v.subject ? renderVars(v.subject, vars) : null
    let body = renderVars(v.body, vars, isEmail)
    const b = req.body as any
    const preheader = v.preheader ? renderVars(v.preheader, vars) : null
    if (isEmail && t.version.layout !== 'none') body = wrapEmail(body, { brand: b.brand ?? req.claims.tenantSlug, footerContact: b.footer_contact, footerAddress: b.footer_address, accent: b.accent, preheader, ...(await shellIn(t.variant.locale, b.kicker)) })
    return { channel: t.template.channel, subject, body, missing, sampled: missing }
  }
)

app.post<{ Body: { channel: string; subject?: string; body: string; variables?: Record<string, any> } }>(
  '/v2/templates/validate',
  async req => {
    const b = req.body
    const vars = b.variables ?? {}
    const missing = [...new Set([...missingKeys(b.subject ?? '', vars), ...missingKeys(b.body, vars)])]
    const warnings: string[] = []
    if (b.channel === 'sms') {
      const hasEmoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(b.body)
      const limit = hasEmoji ? 70 : 160
      const segments = Math.max(1, Math.ceil(b.body.length / limit))
      if (segments > 1) warnings.push(`SMS will send as ${segments} segments (${hasEmoji ? 'UCS-2' : 'GSM-7'} ${b.body.length}/${limit}).`)
    }
    return { ok: missing.length === 0, missing, warnings }
  }
)

// A store's own Meta WhatsApp number: its inbox templates live on its own WABA (wa_meta_templates). Loaded on first use.
app.post('/wa/meta/templates/sync', async req => {
  const m = await import('./wa-meta.js')
  await m.submitStoreTemplates(req.claims.tenantId)
  return { templates: await m.syncStoreTemplates(req.claims.tenantId) }
})
app.get('/wa/meta/templates', async req => ({ templates: await (await import('./wa-meta.js')).listStoreTemplates(req.claims.tenantId) }))
app.get('/wa/inbox-templates', async req => {
  const a = (req.query as { audience?: string }).audience
  return (await import('./wa-meta.js')).inboxTemplates(req.claims.tenantId, a === 'inbox' || a === 'ecom' || a === 'team' ? a : 'customer')
})

// The WhatsApp template library (seed/library): browse it, add picks to the store's own templates and its Meta queue, or
// take queued ones out. The store admin and the controller only (internal, store space).
const libraryCaller = (req: FastifyRequest) => {
  if (!isAdmin(req) || spaceOf(req) !== 'store') throw httpErr(403, 'forbidden', 'The template library is for the store admin')
  return import('./wa-library.js')
}
app.get('/wa/library', async req => (await libraryCaller(req)).listLibrary(req.claims.tenantId, req.query))
app.post('/wa/library', async req => (await libraryCaller(req)).addLibrary(req.claims.tenantId, req.body, isMaster(req)))
app.delete('/wa/library', async req => (await libraryCaller(req)).removeFromQueue(req.claims.tenantId, req.body))

// Short-link shortener (first-party, lives in messaging-service).
app.post<{ Body: { destination_url: string; kind?: string; variant_id?: string; expires_at?: string } }>(
  '/short-links',
  async req => {
    const code = randomBytes(6).toString('base64url').slice(0, 8)
    // Always the main DB: the public /s/:code redirect has no tenant context and reads it there.
    await db.query(
      `INSERT INTO short_link (code, tenant_id, variant_id, destination_url, kind, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [code, req.claims.tenantId, req.body.variant_id ?? null, req.body.destination_url, req.body.kind ?? 'page', req.body.expires_at ?? null]
    )
    return { code, url: `${process.env.SHORT_LINK_BASE || 'https://img.jeffistores.in'}/${code}` }
  }
)

app.get<{ Params: { code: string } }>('/s/:code', async (req, reply) => {
  const signed = verifyLink(req.params.code)
  if (signed) return reply.redirect(signed.destination, 302)
  // Public, no auth. onRequest hook skips /s/* via url prefix check — see below.
  const row = (await db.query<{ destination_url: string; tenant_id: string }>(
    `SELECT destination_url, tenant_id FROM short_link WHERE code=$1 AND (expires_at IS NULL OR expires_at > now())`,
    [req.params.code]
  )).rows[0]
  if (!row) return reply.code(404).send({ error: 'not_found' })
  // Fire-and-forget click increment.
  db.query(`UPDATE short_link SET click_count=click_count+1 WHERE code=$1`, [req.params.code]).catch(() => {})
  return reply.redirect(row.destination_url, 302)
})

// WhatsApp approval wiring (Twilio Content API).
// provider: 'twilio' | 'aws' | 'both'; not given → the tenant's active WhatsApp provider.
const submitHandler = async (req: FastifyRequest<{ Body: { templateId: string; name?: string; category?: string; provider?: 'twilio' | 'aws' | 'both' } }>) => {
  await guardEdit(req)
  const provider = req.body.provider
  if (provider !== undefined && provider !== 'twilio' && provider !== 'aws' && provider !== 'both') throw httpErr(400, 'bad_request', "provider must be 'twilio', 'aws' or 'both'")
  const { pool } = await poolFor(req)
  if (spaceOf(req) === 'store' && !(await writable(req, req.body.templateId)) && isMaster(req)) throw httpErr(404, 'not_found', 'Template not found')
  // Meta only sees what Jeffi has approved.
  const t = governed(req) ? await tpl.findById(pool, req.claims.tenantId, req.body.templateId, spaceOf(req)) : null
  if (t?.variant && (t.variant as any).review_status !== 'approved')
    throw Object.assign(new Error('This template is waiting for Jeffi’s review — it can be submitted to WhatsApp once approved.'), { status: 409, code: 'template_pending_review' })
  return wa.submit(pool, req.claims.tenantId, req.claims.tenantSlug, req.body.templateId, { name: req.body.name, category: req.body.category, space: spaceOf(req), provider })
}
app.post('/wa/submit-approval', submitHandler)
app.post('/v2/templates/wa/submit-approval', submitHandler)

const syncHandler = async (req: FastifyRequest) => {
  const { pool } = await poolFor(req)
  return wa.syncTenant(pool, req.claims.tenantId)
}
app.post('/wa/sync-approval', syncHandler)
app.post('/v2/templates/wa/sync-approval', syncHandler)

// Bulk-copy the seed catalog and its translations into the caller's tenant. Idempotent per slug+channel+language.
app.post<{ Querystring: { force?: string } }>('/system-templates/install', async req => {
  if (!req.claims.internal) throw Object.assign(new Error('internal only'), { status: 403 })
  const { pool } = await poolFor(req)
  let created = 0, skipped = 0
  const seeds = [...CATALOG, ...TRANSLATIONS]
  for (const seed of seeds) {
    const locale = seed.locale ?? 'en'
    const existing = await tpl.findBySlug(pool, req.claims.tenantId, seed.channel, seed.slug, locale)
    // A missing language hands back the current copy, so compare the language too.
    if (existing && existing.variant?.locale === locale && req.query.force !== '1') { skipped++; continue }
    // Approved SIDs belong to the catalog's own copy, never to a translation.
    const providerRef = seed.channel === 'whatsapp' && !TRANSLATIONS.includes(seed) ? WA_APPROVED_SIDS[seed.slug] : undefined
    const { dltTemplateId, ...rest } = seed
    const t = await tpl.upsertTemplate(pool, req.claims.tenantId, {
      ...rest,
      dlt_template_id: dltTemplateId,
      provider_ref: providerRef ?? seed.provider_ref,
      publish: true,
    }, 'store', isFlagship(req) && platformOwn(seed) ? { stores: 'private' } : {})
    if (providerRef && t.variant) await tpl.setApprovalStatus(pool, t.variant.id, { status: 'approved', raw: 'approved' })
    created++
  }
  return { created, skipped, total: seeds.length }
})

// ── webhooks ──
// Twilio status callback (form-encoded). ?m=<message id> was set on send. Trues the wallet debit up
// to the exact provider price (USD → INR + margin) and records the delivery event.
app.post<{ Querystring: { m?: string }; Body: Record<string, string> }>('/webhooks/twilio/status', async (req, reply) => {
  const id = req.query.m
  const status = req.body?.MessageStatus
  if (!id || !status) return reply.code(400).send({ ok: false })
  const m = await one<MessageRow>(`SELECT * FROM messages WHERE id=$1`, [id])
  // The body sets the wallet charge, so only Twilio may call this, signed with the platform's token.
  if (!twilioSignatureValid(String(req.headers['x-twilio-signature'] ?? ''), id, req.body ?? {})) return reply.code(403).send({ ok: false })
  if (!m) return { ok: true }
  await applyStatus(id, status, { code: req.body?.ErrorCode, message: req.body?.ErrorMessage, payload: req.body })
  const usd = priceUsd(req.body?.Price)
  await ensurePricing()
  // The pricing sheet decides whether Twilio's reported price replaces the fixed one for this provider and channel.
  if (usd !== null && status !== 'failed' && status !== 'undelivered' && followsProviderPrice(m.channel as any, (m.metadata as any)?.pricing_provider ?? 'twilio')) {
    const { withMargin } = await import('@jeffi/pricing')
    const exact = withMargin(usdToInr(usd))
    await wallet.trueUp({ tenantId: (m.metadata as any)?.billed_to ?? m.tenant_id, amountInr: exact, externalRef: `pub:${id}`, note: `${m.channel} → ${m.to_address} (exact)` })
    await db.query(`UPDATE messages SET charged_inr=$2, updated_at=now() WHERE id=$1`, [id, exact])
  }
  return { ok: true }
})

if (!process.env.VITEST) {
  const port = Number(process.env.PORT || 3101)
  await app.listen({ port, host: '0.0.0.0' })
  // MESSAGING_API_ONLY=1 (local runs on a copy of real data): the API only, no approval sync, delivery sync or bulk sends.
  if (process.env.MESSAGING_API_ONLY !== '1') startBackground()
  onClose(() => db.end())
  onClose(endCachedPools)
  onClose(shutdownTelemetry)
  shutdownOnSignals(app)
}

function startBackground() {
  // The sync loops and the queue take no new work once a drain starts.
  const stopOnDrain = (stop?: () => unknown) => { if (stop) onStop(stop) }
  stopOnDrain(wa.startApprovalSync(m => app.log.info(m), scope))
  import('./wa-meta.js').then(m => stopOnDrain(m.startMetaTemplateSync(msg => app.log.info(msg), scope))).catch(e => app.log.warn({ err: e }, 'meta template sync not started'))
  stopOnDrain(startDeliverySync(m => app.log.warn(m), scope))
  stopOnDrain(startSendRetryWorker(trackWork))
  onStopAndWait(startWorker(db, 'messages', async (item, job) => {
    const o = job.options as { space?: 'store' | 'api'; tenantSlug?: string }
    try {
      const m = await sendMessage({ tenantId: job.tenant_id, tenantSlug: o.tenantSlug, apiKeyId: job.api_key_id ?? undefined, batchId: job.id, space: o.space },
        SendMessageRequest.parse(item.input))
      if (m.status !== 'sent') throw new BulkItemError(m.error ?? m.status)
      return { resultId: m.id, spentInr: Number(m.charged_inr), usage: 'messages' }
    } catch (e: any) {
      if (e instanceof SendError) throw new BulkItemError(e.message, { stop: e.code === 'insufficient_balance' })
      throw e
    }
  }, { concurrency: Number(process.env.MESSAGING_BULK_CONCURRENCY || 2), log: (m, e) => app.log.error({ err: e }, m), where: (c, p) => scopeSql(scope, c, p) }))
}
