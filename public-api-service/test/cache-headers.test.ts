import { describe, it, expect, beforeAll } from 'vitest'
import Fastify from 'fastify'
import { addCacheHeaders } from '../src/cache-headers'

const app = Fastify()

beforeAll(async () => {
  addCacheHeaders(app)
  app.get('/v1/pricing', async () => ({ price: 1 }))
  app.get('/v1/wallet', async () => ({ balance_inr: 1 }))
  app.get('/d/:token', async () => 'doc')
  app.get('/v1/thumb', async (_req, reply) => reply.header('cache-control', 'public, max-age=86400').send('png'))
  app.get('/healthz', async () => ({ ok: true }))
  await app.ready()
})

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers })

describe('public API cache headers', () => {
  it('lets the price list be shared and revalidated', async () => {
    const first = await get('/v1/pricing?x=1')
    expect(first.headers['cache-control']).toBe('public, max-age=300')
    const again = await get('/v1/pricing', { 'if-none-match': String(first.headers.etag) })
    expect(again.statusCode).toBe(304)
    expect(again.body).toBe('')
  })

  it('marks per key and per token answers private', async () => {
    for (const url of ['/v1/wallet', '/d/abc', '/v1/nothing']) {
      const res = await get(url)
      expect(res.headers['cache-control']).toBe('private, no-store')
      expect(res.headers.etag).toBeUndefined()
    }
  })

  it('keeps what a route set, and leaves the rest alone', async () => {
    expect((await get('/v1/thumb')).headers['cache-control']).toBe('public, max-age=86400')
    expect((await get('/healthz')).headers['cache-control']).toBeUndefined()
  })
})
