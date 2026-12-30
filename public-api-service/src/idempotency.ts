// Idempotency-Key for /v1 POST and PATCH (table public_api_idempotency, infra/docs/plans/infra/ASYNC_RELIABILITY.md).
// Same key + same request replays the stored response for 24 h; another request on that key is 422; a copy still
// running is 409. Safe across replicas (one atomic claim). A database problem lets the request run without it.
import { createHash, randomUUID } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'

export type Query = (sql: string, params: unknown[]) => Promise<{ rows: any[] }>

export const MAX_STORED_BYTES = 1024 * 1024
// Nothing was done for these (or the server failed), so a retry with the same key runs again.
const RELEASE = new Set([401, 402, 403, 404, 408, 409, 425, 429])
export const keepsKey = (status: number) => status < 500 && !RELEASE.has(status)

const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/** JSON with object keys sorted, so a re-serialised body hashes the same. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(x => stableJson(x ?? null)).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

export const requestHash = (method: string, url: string, body: unknown) => sha(`${method}\n${url}\n${stableJson(body ?? null)}`)

/** What messaging dedupes the send on, so a re-run after a crash doesn't send twice. */
export const dedupeKeyFor = (scope: string, key: string) => `api:${sha(`${scope}\n${key}`)}`

export const idempotencyKey = (req: FastifyRequest): string | null => {
  const k = req.headers['idempotency-key']
  return (req.method === 'POST' || req.method === 'PATCH') && typeof k === 'string' && k ? k : null
}

export type Claim =
  | { kind: 'claimed'; owner: string }
  | { kind: 'replay'; status: number; body: string | null; contentType: string | null }
  | { kind: 'mismatch' }
  | { kind: 'in_progress' }

export interface Held {
  scope: string
  key: string
  owner: string
}

export function idempotencyStore(q: Query) {
  let prunedAt = 0
  const prune = () => {
    if (Date.now() - prunedAt < 3_600_000) return
    prunedAt = Date.now()
    q('DELETE FROM public_api_idempotency WHERE expires_at < now()', []).catch(() => {})
  }
  return {
    async begin(scope: string, key: string, hash: string): Promise<Claim> {
      const owner = randomUUID()
      // New, expired, or the same request abandoned by a pod that died past its 5-minute hold.
      const won = await q(
        `INSERT INTO public_api_idempotency (scope, idem_key, request_hash, status, owner, locked_until, expires_at)
         VALUES ($1, $2, $3, 'in_progress', $4, now() + interval '5 minutes', now() + interval '24 hours')
         ON CONFLICT (scope, idem_key) DO UPDATE
           SET request_hash = EXCLUDED.request_hash, status = 'in_progress', owner = EXCLUDED.owner, response_status = NULL,
               response_body = NULL, content_type = NULL, locked_until = EXCLUDED.locked_until, created_at = now(),
               expires_at = EXCLUDED.expires_at
           WHERE public_api_idempotency.expires_at <= now()
              OR (public_api_idempotency.status = 'in_progress' AND public_api_idempotency.locked_until <= now()
                  AND public_api_idempotency.request_hash = EXCLUDED.request_hash)
         RETURNING owner`,
        [scope, key, hash, owner]
      )
      prune()
      if (won.rows.length) return { kind: 'claimed', owner }
      const row = (await q('SELECT request_hash, status, response_status, response_body, content_type FROM public_api_idempotency WHERE scope = $1 AND idem_key = $2', [scope, key])).rows[0]
      if (row && row.request_hash !== hash) return { kind: 'mismatch' }
      if (!row || row.status !== 'done') return { kind: 'in_progress' }
      return { kind: 'replay', status: Number(row.response_status), body: row.response_body, contentType: row.content_type }
    },
    async complete(h: Held, status: number, body: string | null, contentType: string | null) {
      await q(
        `UPDATE public_api_idempotency SET status = 'done', response_status = $4, response_body = $5, content_type = $6, locked_until = NULL
          WHERE scope = $1 AND idem_key = $2 AND owner = $3`,
        [h.scope, h.key, h.owner, status, body, contentType?.slice(0, 120) ?? null]
      )
    },
    async release(h: Held) {
      await q(`DELETE FROM public_api_idempotency WHERE scope = $1 AND idem_key = $2 AND owner = $3 AND status = 'in_progress'`, [h.scope, h.key, h.owner])
    },
  }
}

export type IdempotencyStore = ReturnType<typeof idempotencyStore>

/** The stored form of a response, or null when it can't be replayed (a stream, a binary, or too large). */
export function storable(payload: unknown, contentType: string): string | null {
  if (payload === null || payload === undefined || payload === '') return ''
  if (!/json|^text\//.test(contentType)) return null
  const text = typeof payload === 'string' ? payload : Buffer.isBuffer(payload) ? payload.toString('utf8') : null
  return text !== null && Buffer.byteLength(text) <= MAX_STORED_BYTES ? text : null
}

const held = new WeakMap<FastifyRequest, Held>()

/** preHandler (after auth) and onSend for the routes it protects; `scope` is who owns the keys. */
export function idempotencyHooks(store: IdempotencyStore, scope: (req: FastifyRequest) => string) {
  const fail = (reply: FastifyReply, status: number, error: string, message: string) => reply.code(status).send({ error, message })

  async function preHandler(req: FastifyRequest, reply: FastifyReply) {
    const key = idempotencyKey(req)
    if (!key) return
    if (!/^[\x20-\x7e]{1,255}$/.test(key)) return fail(reply, 400, 'invalid_idempotency_key', 'Idempotency-Key must be 1 to 255 printable characters')
    const who = scope(req)
    let claim: Claim
    try {
      claim = await store.begin(who, key, requestHash(req.method, req.url, req.body))
    } catch (err) {
      req.log.error({ err }, 'idempotency store unavailable')
      return
    }
    if (claim.kind === 'claimed') {
      held.set(req, { scope: who, key, owner: claim.owner })
      return
    }
    if (claim.kind === 'mismatch') return fail(reply, 422, 'idempotency_key_reused', 'This Idempotency-Key was used for a different request')
    if (claim.kind === 'in_progress') return fail(reply, 409, 'idempotency_in_progress', 'A request with this Idempotency-Key is still running')
    if (claim.body === null) return fail(reply, 409, 'idempotency_not_replayable', 'This request already ran; its response was not kept')
    reply.header('idempotent-replayed', 'true')
    if (claim.contentType) reply.header('content-type', claim.contentType)
    return reply.code(claim.status).send(claim.body)
  }

  async function onSend(req: FastifyRequest, reply: FastifyReply, payload: unknown) {
    const h = held.get(req)
    if (!h) return payload
    held.delete(req)
    const contentType = String(reply.getHeader('content-type') ?? '')
    try {
      if (!keepsKey(reply.statusCode)) await store.release(h)
      else await store.complete(h, reply.statusCode, storable(payload, contentType), contentType || null)
    } catch (err) {
      req.log.error({ err }, 'idempotency result not stored')
    }
    return payload
  }

  return { preHandler, onSend }
}
