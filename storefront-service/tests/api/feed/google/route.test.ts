import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── hoisted mocks ────────────────────────────────────────────────────────────
const { queryManyMock } = vi.hoisted(() => ({
  queryManyMock: vi.fn(),
}))
// The store's country and currency; India unless a test sets another.
const feed = vi.hoisted(() => ({ plan: null as any }))
vi.mock('@/lib/merchant/feed-plan', async () => {
  const { INDIA_PLAN } = await import('@/lib/merchant/feed-target')
  return { loadFeedPlan: async () => feed.plan ?? INDIA_PLAN, loadFeedTarget: async () => (feed.plan ?? INDIA_PLAN).target }
})

vi.mock('@/lib/catalog/product-media', () => ({ loadProductMediaMany: vi.fn().mockResolvedValue(new Map()), resolveImageUrls: vi.fn().mockReturnValue([]) }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: queryManyMock,
  queryCount: vi.fn(),
}))

vi.mock('@/lib/shared/customer-links', () => ({
  catalogBaseUrl: vi.fn().mockResolvedValue('https://shop.example.com'),
}))

vi.mock('@/lib/shared/google-merchant-helpers', () => ({
  getGoogleProductCategory: vi.fn().mockReturnValue('Hardware > Fasteners'),
  buildProductType: vi.fn().mockReturnValue('Bolts > Hex Bolts'),
  buildProductHighlights: vi.fn().mockReturnValue(['Made of steel']),
  buildProductDetails: vi.fn().mockReturnValue([]),
  buildCustomLabels: vi.fn().mockReturnValue(['label0', '', '', '', '']),
}))

// ── import module AFTER mocks ────────────────────────────────────────────────
import * as feedModule from '@storefront/app/api/(public)/feed/google/route'
const { GET } = feedModule

// ── helpers ──────────────────────────────────────────────────────────────────
function makeReq(token?: string) {
  const url = new URL('http://localhost/api/feed/google')
  if (token) url.searchParams.set('token', token)
  return new Request(url.toString())
}

// Minimal product without variants
const simpleProduct = {
  id: 'prod-1',
  name: 'Hex Bolt M8',
  slug: 'hex-bolt-m8',
  sku: 'HB-M8',
  is_active: true,
  base_price: '50.00',
  mrp: '60.00',
  has_variants: false,
  stock_status: 'In Stock',
  description: 'A reliable hex bolt',
  material: 'Stainless Steel',
  weight: '0.1',
  categories: {
    id: 'cat-1',
    name: 'Hex Bolts',
    slug: 'hex-bolts',
    google_product_category: 'Hardware > Fasteners',
    parent_name: 'Bolts',
    parent_google_product_category: 'Hardware',
  },
  brands: { id: 'brand-1', name: 'Unbrako' },
  product_images: [
    {
      id: 'img-1',
      image_url: 'https://cdn.example.com/img.jpg',
      thumbnail_url: null,
      is_primary: true,
      display_order: 1,
    },
  ],
  product_variants: [],
}

// Product with variants
const variantProduct = {
  ...simpleProduct,
  id: 'prod-2',
  name: 'Socket Cap Screw',
  slug: 'socket-cap-screw',
  sku: 'SCS',
  base_price: null,
  mrp: null,
  has_variants: true,
  product_variants: [
    {
      id: 'var-1',
      sku: 'SCS-M6-10',
      variant_name: 'M6x10',
      price: '12.00',
      mrp: '15.00',
      stock_status: 'In Stock',
      is_active: true,
      mpn: null,
      gtin: null,
    },
    {
      id: 'var-2',
      sku: 'SCS-M8-20',
      variant_name: 'M8x20',
      price: '18.00',
      mrp: '22.00',
      stock_status: 'Out of Stock',
      is_active: true,
      mpn: null,
      gtin: null,
    },
  ],
}

describe('feed/google — module-level export', () => {
  it('exports dynamic = force-dynamic', () => {
    expect((feedModule as any).dynamic).toBe('force-dynamic')
  })
})

describe('GET /api/feed/google', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.FEED_SECRET
    feed.plan = null
  })

  it('returns 200 with XML content-type', async () => {
    queryManyMock.mockResolvedValue([simpleProduct])

    const res = await GET(makeReq() as any)
    expect(res.status).toBe(200)

    const ct = res.headers.get('Content-Type') || ''
    expect(ct.toLowerCase()).toMatch(/xml/)
  })

  it('sets Cache-Control: public, s-maxage=3600 header', async () => {
    queryManyMock.mockResolvedValue([simpleProduct])

    const res = await GET(makeReq() as any)

    const cc = res.headers.get('Cache-Control') || ''
    expect(cc).toMatch(/public/)
    expect(cc).toMatch(/s-maxage=3600/)
  })

  it('response body starts with XML declaration and contains <rss> root', async () => {
    queryManyMock.mockResolvedValue([simpleProduct])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    expect(xml).toMatch(/^<\?xml/)
    expect(xml).toContain('<rss')
    expect(xml).toContain('</rss>')
  })

  it('includes required Google Merchant fields for a simple product', async () => {
    queryManyMock.mockResolvedValue([simpleProduct])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    expect(xml).toContain('<g:id>HB-M8</g:id>')
    expect(xml).toContain('<title>Hex Bolt M8</title>')
    expect(xml).toContain('<g:price>')
    expect(xml).toContain('<g:availability>in_stock</g:availability>')
    expect(xml).toContain('<g:condition>new</g:condition>')
  })

  it('marks out-of-stock product correctly', async () => {
    queryManyMock.mockResolvedValue([{ ...simpleProduct, stock_status: 'Out of Stock' }])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    expect(xml).toContain('<g:availability>out_of_stock</g:availability>')
  })

  it('includes each variant as a separate <item> for variant products', async () => {
    queryManyMock.mockResolvedValue([variantProduct])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    const itemCount = (xml.match(/<item>/g) || []).length
    expect(itemCount).toBe(2)
    expect(xml).toContain('<g:id>SCS-M6-10</g:id>')
    expect(xml).toContain('<g:id>SCS-M8-20</g:id>')
  })

  it('sets out_of_stock for the out-of-stock variant', async () => {
    queryManyMock.mockResolvedValue([variantProduct])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    expect(xml).toContain('<g:availability>in_stock</g:availability>')
    expect(xml).toContain('<g:availability>out_of_stock</g:availability>')
  })

  it('includes item_group_id for variant products', async () => {
    queryManyMock.mockResolvedValue([variantProduct])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    expect(xml).toContain('<g:item_group_id>SCS</g:item_group_id>')
  })

  it('returns 401 when FEED_SECRET is set and no token provided', async () => {
    process.env.FEED_SECRET = 'secret-key-123'

    const res = await GET(makeReq() as any)
    expect(res.status).toBe(401)
  })

  it('returns 200 when FEED_SECRET is set and correct token provided', async () => {
    process.env.FEED_SECRET = 'secret-key-123'
    queryManyMock.mockResolvedValue([simpleProduct])

    const res = await GET(makeReq('secret-key-123') as any)
    expect(res.status).toBe(200)
  })

  it('returns empty <channel> with no <item> entries when db has no products', async () => {
    queryManyMock.mockResolvedValue([])

    const res = await GET(makeReq() as any)
    expect(res.status).toBe(200)

    const xml = await res.text()
    expect(xml).toContain('<channel>')
    expect(xml).toContain('</channel>')
    expect(xml).not.toContain('<item>')
  })

  it('escapes XML special characters in product name', async () => {
    queryManyMock.mockResolvedValue([{ ...simpleProduct, name: 'Bolt & Nut <M8>', sku: 'BN-M8' }])

    const res = await GET(makeReq() as any)
    const xml = await res.text()

    expect(xml).toContain('&amp;')
    expect(xml).toContain('&lt;')
  })

  it('links products on the store catalogue base URL', async () => {
    queryManyMock.mockResolvedValue([simpleProduct, variantProduct])
    const xml = await (await GET(makeReq() as any)).text()

    expect(xml).toContain('<link>https://shop.example.com/products/hex-bolt-m8</link>')
    expect(xml).toContain('<link>https://shop.example.com/products/socket-cap-screw?sku=SCS-M6-10</link>')
  })

  it('sends MRP as price and the selling price as sale price only for a real markdown', async () => {
    queryManyMock.mockResolvedValue([simpleProduct])
    const xml = await (await GET(makeReq() as any)).text()

    expect(xml).toContain('<g:price>60.00 INR</g:price>')
    expect(xml).toContain('<g:sale_price>50.00 INR</g:sale_price>')
  })

  it('uses the selling price when the MRP is below it (no sale price)', async () => {
    queryManyMock.mockResolvedValue([{ ...simpleProduct, base_price: '118.00', mrp: '100.00' }])
    const xml = await (await GET(makeReq() as any)).text()

    expect(xml).toContain('<g:price>118.00 INR</g:price>')
    expect(xml).not.toContain('<g:sale_price>')
  })

  it('applies the markdown rule per variant, falling back to the product MRP', async () => {
    queryManyMock.mockResolvedValue([
      {
        ...variantProduct,
        mrp: '20.00',
        product_variants: [
          { ...variantProduct.product_variants[0], price: '12.00', mrp: '10.00' },
          { ...variantProduct.product_variants[1], price: '18.00', mrp: null },
        ],
      },
    ])
    const xml = await (await GET(makeReq() as any)).text()

    expect(xml).toContain('<g:price>12.00 INR</g:price>')
    expect(xml).toContain('<g:price>20.00 INR</g:price>')
    expect(xml).toContain('<g:sale_price>18.00 INR</g:sale_price>')
    expect((xml.match(/<g:sale_price>/g) || []).length).toBe(1)
  })

  it('identifier_exists is no with only a brand, or an MPN without a brand', async () => {
    queryManyMock.mockResolvedValue([
      { ...simpleProduct, sku: 'A', mpn: null, gtin: null },
      { ...simpleProduct, sku: 'B', mpn: 'MPN-1', gtin: null, brands: { id: null, name: null } },
    ])
    const xml = await (await GET(makeReq() as any)).text()

    expect(xml).not.toContain('<g:identifier_exists>yes</g:identifier_exists>')
    expect((xml.match(/<g:identifier_exists>no<\/g:identifier_exists>/g) || []).length).toBe(2)
  })

  it('identifier_exists is yes with a GTIN, or an MPN plus a brand', async () => {
    queryManyMock.mockResolvedValue([
      { ...simpleProduct, sku: 'A', mpn: null, gtin: '8901234567890', brands: { id: null, name: null } },
      { ...simpleProduct, sku: 'B', mpn: 'MPN-1', gtin: null },
    ])
    const xml = await (await GET(makeReq() as any)).text()

    expect((xml.match(/<g:identifier_exists>yes<\/g:identifier_exists>/g) || []).length).toBe(2)
  })

  it('leaves out what the store does not list, per channel', async () => {
    const off: Record<string, unknown[]> = {
      gmc: [{ product_id: 'prod-1', variant_id: null, sub_variant_id: null, listed: false }],
      meta_ads: [
        { product_id: 'prod-2', variant_id: null, sub_variant_id: null, listed: false },
        { product_id: 'prod-2', variant_id: 'var-2', sub_variant_id: null, listed: true },
      ],
    }
    queryManyMock.mockImplementation(async (sql: string, params: string[]) =>
      sql.includes('FROM channel_products') ? off[params[0]] : sql.includes('FROM products p') ? [simpleProduct, variantProduct] : []
    )
    const ids = async (url: string) => [...(await (await GET(new Request(url) as any)).text()).matchAll(/<g:id>(.*?)<\/g:id>/g)].map(m => m[1])

    expect(await ids('http://localhost/api/feed/google')).toEqual(['SCS-M6-10', 'SCS-M8-20'])
    expect(await ids('http://localhost/api/feed/google?channel=meta_ads')).toEqual(['HB-M8', 'SCS-M8-20'])
  })

  it('adds no delivery line for an Indian store', async () => {
    queryManyMock.mockResolvedValue([simpleProduct, variantProduct])
    const xml = await (await GET(makeReq() as any)).text()

    expect(xml).not.toContain('<g:shipping>')
  })

  it("prices a store abroad's items in its currency, with one unit's delivery to its country", async () => {
    feed.plan = {
      target: { country: 'DE', currency: 'EUR', feedLabel: 'DE' },
      abroad: {
        zone: { id: 'de', name: 'Germany', countries: ['DE'], postcodes: [], sortOrder: 0, baseRate: 4.9, weightBands: [], freeThreshold: 40, transitDaysMin: null, transitDaysMax: null, isActive: true },
        defaultGrams: 500,
      },
    }
    process.env.FEED_SECRET = 'secret-key-123'
    queryManyMock.mockResolvedValue([{ ...simpleProduct, cost_price: '30.00' }, variantProduct])
    const xml = await (await GET(makeReq('secret-key-123') as any)).text()

    expect(xml).toContain('<g:price>60.00 EUR</g:price>')
    expect(xml).toContain('<g:sale_price>50.00 EUR</g:sale_price>')
    expect(xml).toContain('<g:cost_of_goods_sold>30.00 EUR</g:cost_of_goods_sold>')
    expect(xml).toContain('<g:price>15.00 EUR</g:price>')
    expect(xml).not.toContain('INR')
    const line = (price: string) =>
      `<g:shipping>\n        <g:country>DE</g:country>\n        <g:service>Standard</g:service>\n        <g:price>${price}</g:price>\n      </g:shipping>`
    // Over the free delivery threshold the bolt ships free; each screw pays the zone's rate.
    expect(xml).toContain(line('0.00 EUR'))
    expect((xml.match(new RegExp(line('4.90 EUR'), 'g')) || []).length).toBe(2)
    expect((xml.match(/<g:shipping>/g) || []).length).toBe(3)
  })

  it('cuts titles to 150 characters and never sends a tax category', async () => {
    queryManyMock.mockResolvedValue([{ ...simpleProduct, name: 'X'.repeat(200), hsn_code: '7318' }])
    const xml = await (await GET(makeReq() as any)).text()

    const title = xml.match(/<title>(X+…)<\/title>/)?.[1] || ''
    expect(title.length).toBe(150)
    expect(xml).not.toContain('tax_category')
    expect(xml).not.toContain('7318')
  })
})
