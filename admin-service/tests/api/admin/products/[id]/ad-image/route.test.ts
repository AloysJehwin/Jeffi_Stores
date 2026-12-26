import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/social/card', () => ({ renderProductCard: vi.fn(), persistCardToBucket: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({
  currentBrandNameAsync: vi.fn(async () => 'Jeffi'),
  storeBaseUrlAsync: vi.fn(async () => 'https://shop.example.com'),
}))

import { GET, POST } from '@admin/app/api/(admin)/admin/products/[id]/ad-image/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { renderProductCard, persistCardToBucket } from '@/lib/social/card'

const admin = { adminId: 'a1', username: 'a', role: 'admin', scopes: [] }
const ctx = { params: Promise.resolve({ id: 'p1' }) }
const get = () => GET(new NextRequest('http://localhost/x'), ctx)
const post = () => POST(new NextRequest('http://localhost/x', { method: 'POST' }), ctx)
const product = { id: 'p1', name: 'Shoe', slug: 'shoe', base_price: '1000', price_ex_gst: '800', mrp: '1250', has_variants: false, primary_image: 'i.png' }

describe('/api/admin/products/[id]/ad-image', () => {
  const oldBucket = process.env.S3_BUCKET_NAME
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin)
    vi.mocked(queryOne).mockResolvedValue(product)
    vi.mocked(renderProductCard).mockResolvedValue(Buffer.from('png') as never)
    process.env.S3_BUCKET_NAME = 'bkt'
  })
  afterEach(() => {
    if (oldBucket === undefined) delete process.env.S3_BUCKET_NAME
    else process.env.S3_BUCKET_NAME = oldBucket
  })

  describe('GET', () => {
    it('returns 401 and 404', async () => {
      vi.mocked(authenticateAdmin).mockResolvedValue(null)
      expect((await get()).status).toBe(401)
      vi.mocked(authenticateAdmin).mockResolvedValue(admin)
      vi.mocked(queryOne).mockResolvedValue(null)
      expect((await get()).status).toBe(404)
    })

    it('renders a card with the price customers pay and the MRP', async () => {
      const res = await get()
      expect(res.status).toBe(200)
      expect(res.headers.get('Content-Type')).toBe('image/png')
      expect(res.headers.get('Content-Disposition')).toContain('jeffi-ad-shoe.png')
      expect(renderProductCard).toHaveBeenCalledWith({
        product: { name: 'Shoe', slug: 'shoe', displayPrice: 1000, originalPrice: 1250, primaryImage: 'i.png' },
        brand: { name: 'Jeffi', url: 'shop.example.com' },
      })
    })

    it('has no original price without an MRP: the tax is no discount', async () => {
      vi.mocked(queryOne).mockResolvedValue({ ...product, mrp: null, primary_image: null })
      await get()
      expect(vi.mocked(renderProductCard).mock.calls[0][0].product).toMatchObject({ displayPrice: 1000, originalPrice: null, primaryImage: null })
    })

    it("takes the lowest option's price, or a whole pack's", async () => {
      vi.mocked(queryOne).mockResolvedValue({ ...product, base_price: '0', mrp: null, has_variants: true, variant_min_price: '100.00', variant_min_mrp: '140.00' })
      await get()
      const box = { unit: 'box', display_label: null, dimension: 'count', factor: 10, min_qty: 1, qty_step: 1 }
      vi.mocked(queryOne).mockResolvedValue({ ...product, base_price: '23.60', mrp: '30.00', sold_as: { price: 23.6, price_ex_gst: 20, mrp: 30, shown: 23.6, prior_price: null, pack: box } })
      await get()
      const shown = vi.mocked(renderProductCard).mock.calls.map(([card]) => [card.product.displayPrice, card.product.originalPrice])
      expect(shown).toEqual([[100, 140], [236, 300]])
    })

    it('propagates a render failure', async () => {
      vi.mocked(renderProductCard).mockRejectedValue(new Error('render'))
      await expect(get()).rejects.toThrow('render')
    })
  })

  describe('POST', () => {
    it('returns 401, 500 without a bucket, and 404', async () => {
      vi.mocked(authenticateAdmin).mockResolvedValue(null)
      expect((await post()).status).toBe(401)
      vi.mocked(authenticateAdmin).mockResolvedValue(admin)
      delete process.env.S3_BUCKET_NAME
      expect((await post()).status).toBe(500)
      process.env.S3_BUCKET_NAME = 'bkt'
      vi.mocked(queryOne).mockResolvedValue(null)
      expect((await post()).status).toBe(404)
    })

    it('stores the card under a timestamped key and returns its URL', async () => {
      vi.mocked(persistCardToBucket).mockResolvedValue('https://cdn/card.png' as never)
      const res = await post()
      expect(await res.json()).toEqual({ url: 'https://cdn/card.png' })
      const [, opts] = vi.mocked(persistCardToBucket).mock.calls[0]
      expect(opts.bucket).toBe('bkt')
      expect(opts.key).toMatch(/^social-cards\/shoe-\d+\.png$/)
    })
  })
})
