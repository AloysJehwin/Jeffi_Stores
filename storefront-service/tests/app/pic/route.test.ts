// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { picturePath } from '@/lib/shared/image-url'

const getPicture = vi.hoisted(() => vi.fn())
const resolveTenantFromHost = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/pictures', () => ({ getPicture, BUSY: 'busy' }))
vi.mock('@/lib/tenant-registry', () => ({ resolveTenantFromHost }))

import { GET } from '@storefront/app/pic/[size]/[file]/route'

const SRC = 'https://dm9rri2wgl1e.cloudfront.net/products/1/photo.jpg'
const get = (pathname: string, host?: string) => {
  const [, , size, file] = pathname.split('/')
  const headers = host ? { host } : undefined
  return GET(new Request(`http://localhost${pathname}`, { headers }), { params: Promise.resolve({ size, file }) })
}

describe('GET /pic/[size]/[file]', () => {
  beforeEach(() => {
    getPicture.mockReset()
    resolveTenantFromHost.mockReset()
  })

  it('serves the size as WebP for a year, saying where it came from', async () => {
    getPicture.mockResolvedValue({ body: Buffer.from('RIFF0000WEBP'), from: 'store' })
    const res = await get(picturePath(SRC, 256))
    expect(res.status).toBe(200)
    expect(getPicture).toHaveBeenCalledWith(SRC, 256, 70, expect.any(Function))
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(res.headers.get('x-picture-cache')).toBe('store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('RIFF0000WEBP')
  })

  it('400s on a path it never writes, without looking anything up', async () => {
    expect((await get('/pic/w250q70/abc.webp')).status).toBe(400)
    expect((await get(picturePath('https://elsewhere.example/a.jpg', 256))).status).toBe(400)
    expect((await get(picturePath(`${SRC}?a=1`, 256))).status).toBe(400)
    expect(getPicture).not.toHaveBeenCalled()
  })

  it("names the bucket of the store the host belongs to, and none for the platform's hosts", async () => {
    getPicture.mockResolvedValue({ body: Buffer.from('RIFF0000WEBP'), from: 'made' })
    resolveTenantFromHost.mockImplementation(async (host: string) => (host === 'shop.jeffistores.in' ? { infra: { s3Bucket: 'jeffi-tenant-shop' } } : null))
    await get(picturePath(SRC, 256), 'shop.jeffistores.in')
    await get(picturePath(SRC, 256), 'jeffistores.in')
    await get(picturePath(SRC, 256))
    const [shop, platform, none] = getPicture.mock.calls.map(c => c[3])
    expect(await shop()).toBe('jeffi-tenant-shop')
    expect(await platform()).toBeNull()
    expect(await none()).toBeNull()
    expect(resolveTenantFromHost.mock.calls).toEqual([['shop.jeffistores.in'], ['jeffistores.in']])
  })

  it('503s without keeping it anywhere when too many sizes wait, so the browser shows the original', async () => {
    getPicture.mockResolvedValue('busy')
    const res = await get(picturePath(SRC, 640))
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('1')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('404s briefly when the original is gone', async () => {
    getPicture.mockResolvedValue(null)
    const res = await get(picturePath(SRC, 640))
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
  })
})
