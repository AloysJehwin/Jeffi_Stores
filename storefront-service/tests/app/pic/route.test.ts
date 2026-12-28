import { describe, it, expect, vi, beforeEach } from 'vitest'
import { picturePath } from '@/lib/shared/image-url'

const getPicture = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/pictures', () => ({ getPicture }))

import { GET } from '@storefront/app/pic/[size]/[file]/route'

const SRC = 'https://dm9rri2wgl1e.cloudfront.net/products/1/photo.jpg'
const get = (pathname: string) => {
  const [, , size, file] = pathname.split('/')
  return GET(new Request(`http://localhost${pathname}`), { params: Promise.resolve({ size, file }) })
}

describe('GET /pic/[size]/[file]', () => {
  beforeEach(() => getPicture.mockReset())

  it('serves the size as WebP for a year, saying where it came from', async () => {
    getPicture.mockResolvedValue({ body: Buffer.from('RIFF0000WEBP'), from: 'store' })
    const res = await get(picturePath(SRC, 256))
    expect(res.status).toBe(200)
    expect(getPicture).toHaveBeenCalledWith(SRC, 256, 70)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(res.headers.get('x-picture-cache')).toBe('store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('RIFF0000WEBP')
  })

  it('400s on a path it never writes, without looking anything up', async () => {
    expect((await get('/pic/w250q70/abc.webp')).status).toBe(400)
    expect((await get(picturePath('https://elsewhere.example/a.jpg', 256))).status).toBe(400)
    expect(getPicture).not.toHaveBeenCalled()
  })

  it('404s briefly when the original is gone', async () => {
    getPicture.mockResolvedValue(null)
    const res = await get(picturePath(SRC, 640))
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
  })
})
