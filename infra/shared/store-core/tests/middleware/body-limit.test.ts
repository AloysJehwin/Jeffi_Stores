// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ verifyToken: vi.fn(), verifyBusinessToken: vi.fn(), authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/rate-limit', () => ({ applyRateLimit: vi.fn().mockResolvedValue(null) }))

import { middleware } from '@/middleware'

const MB = 1024 * 1024

function post(path: string, body: BodyInit, declared?: number) {
  const headers: Record<string, string> = declared ? { 'content-length': String(declared) } : {}
  return new NextRequest(`http://localhost${path}`, { method: 'POST', body, headers, duplex: 'half' } as ConstructorParameters<typeof NextRequest>[1])
}

// Sent as a stream, so there is no Content-Length to read.
function chunked(path: string, mb: number) {
  let left = mb
  const body = new ReadableStream({ pull: c => (left-- > 0 ? c.enqueue(new Uint8Array(MB)) : c.close()) })
  return post(path, body)
}

describe('request body limit', () => {
  it('reads a request body to the end before returning', async () => {
    const req = post('/api/products', 'x'.repeat(50_000))
    await middleware(req)
    expect(req.bodyUsed).toBe(true)
  })

  it('refuses a body over 10 MB on an ordinary path', async () => {
    const res = await middleware(post('/api/auth/login', 'x', 12 * MB))
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'Uploads can be up to 10 MB in total', code: 'body_too_large' })
  })

  it('lets an upload path carry more, up to 25 MB', async () => {
    expect((await middleware(post('/api/reviews', 'x', 12 * MB))).status).not.toBe(413)
    expect((await middleware(post('/api/reviews', 'x', 26 * MB))).status).toBe(413)
  })

  it('measures a body sent without Content-Length', async () => {
    expect((await middleware(chunked('/api/auth/login', 11))).status).toBe(413)
    expect((await middleware(chunked('/api/reviews', 11))).status).not.toBe(413)
  })
})
