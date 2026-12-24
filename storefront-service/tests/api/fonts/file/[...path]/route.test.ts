// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { GET } from '@storefront/app/api/(public)/fonts/file/[...path]/route'

const call = (path: string[]) => GET(new Request('http://localhost/api/fonts/file'), { params: Promise.resolve({ path }) })

afterEach(() => vi.unstubAllGlobals())

describe('GET /api/fonts/file/[...path]', () => {
  it('refuses a path that is not a woff2 file', async () => {
    expect((await call(['..', 'secret'])).status).toBe(400)
    expect((await call(['s', 'inter', 'v18', 'abc.ttf'])).status).toBe(400)
  })

  it('serves the woff2 file, cached for a year', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0]), { headers: { 'content-type': 'font/woff2' } })))
    const res = await call(['s', 'inter', 'v18', 'abc.woff2'])
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('max-age=31536000')
  })
})
