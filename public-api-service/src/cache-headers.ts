import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'

// The same for every caller of a host, so a CDN may keep them. The rest of /v1 and /d is per key or per token.
const SHARED = new Set(['/v1/pricing', '/openapi.json'])
const SHARED_CACHE = 'public, max-age=300'
const PERSONAL = /^\/(v1|d)(\/|$)/

/** Sets Cache-Control where a route set none, and an ETag on the shared documents. */
export function addCacheHeaders(app: FastifyInstance) {
  app.addHook('onSend', async (req, reply, payload) => {
    const path = req.url.split('?')[0]
    const shared = SHARED.has(path) && req.method === 'GET' && reply.statusCode === 200
    if (!reply.getHeader('cache-control')) {
      if (shared) reply.header('cache-control', SHARED_CACHE)
      else if (PERSONAL.test(path)) reply.header('cache-control', 'private, no-store')
    }
    if (!shared || typeof payload !== 'string') return payload
    const etag = `"${createHash('sha1').update(payload).digest('base64url')}"`
    reply.header('etag', etag)
    if (req.headers['if-none-match'] !== etag) return payload
    reply.code(304)
    return null
  })
}
