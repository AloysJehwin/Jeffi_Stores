import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: vi.fn() }))
const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { GET } from '@admin/app/api/(admin)/admin/mailer/products/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany } from '@/lib/shared/db'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'

const req = (qs: string) => new NextRequest(`http://localhost/api/admin/mailer/products${qs}`)

describe('GET mailer/products', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
    vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], scope: string) => scope === 'campaigns:write') as any)
    vi.mocked(storeBaseUrlAsync).mockResolvedValue('https://shop.in/')
    vi.mocked(queryMany).mockResolvedValue([{ name: 'Shirt', slug: 'shirt', price: '1299.5', mrp: null, image: 'i.jpg' }] as any)
    region.getStoreRegion.mockResolvedValue(INDIA_REGION)
  })

  it('401s without a session', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(req('?q=shirt'))).status).toBe(401)
  })

  it('403s without any of mailer, campaigns or templates write', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    expect((await GET(req('?q=shirt'))).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('manager', [], 'mailer:write')
    expect(hasScope).toHaveBeenCalledWith('manager', [], 'templates:write')
  })

  it('returns nothing for a short query', async () => {
    expect(await (await GET(req('?q=a'))).json()).toEqual({ items: [] })
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('returns product tiles with absolute urls and formatted prices', async () => {
    const j = await (await GET(req('?q=shirt'))).json()
    expect(j.items).toEqual([{ name: 'Shirt', slug: 'shirt', url: 'https://shop.in/products/shirt', image: 'i.jpg', amount: 1299.5, price: '1,299.5', mrp: null }])
    expect(vi.mocked(queryMany).mock.calls[0][1]).toContain('%shirt%')
  })

  it("says that a price is the lowest of its options'", async () => {
    vi.mocked(queryMany).mockResolvedValue([{ name: 'Shirt', slug: 'shirt', price: '450', varies: true, mrp: null, image: null }] as any)
    expect((await (await GET(req('?q=shirt'))).json()).items[0]).toMatchObject({ amount: 450, price: '450', from: true })
  })

  it('names the pack that the price and the MRP are for', async () => {
    vi.mocked(queryMany).mockResolvedValue([{ name: 'Nails', slug: 'nails', price: '236.00', pack: 'box', mrp: '300.00', image: null }] as any)
    expect((await (await GET(req('?q=nails'))).json()).items[0]).toMatchObject({ amount: 236, price: '236', mrp: '300', pack: 'box' })
  })

  it('lists the featured products while nothing is typed', async () => {
    expect((await (await GET(req('?featured=1'))).json()).items).toHaveLength(1)
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('p.is_featured = true')
    expect(params).toEqual([])
  })

  it("abroad groups prices as the store's currency and tags each pick with it", async () => {
    region.getStoreRegion.mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    vi.mocked(queryMany).mockResolvedValue([{ name: 'Shirt', slug: 'shirt', price: '1299.5', mrp: '1500', image: null }] as any)
    const j = await (await GET(req('?q=shirt'))).json()
    expect(j.items).toEqual([{ name: 'Shirt', slug: 'shirt', url: 'https://shop.in/products/shirt', image: null, amount: 1299.5, price: '1,299.50', mrp: '1,500.00', currency: 'EUR' }])
  })

  it('propagates a query failure', async () => {
    vi.mocked(queryMany).mockRejectedValue(new Error('db'))
    await expect(GET(req('?q=shirt'))).rejects.toThrow('db')
  })
})
