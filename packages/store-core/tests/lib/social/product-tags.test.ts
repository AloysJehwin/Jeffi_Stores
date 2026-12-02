import { describe, it, expect, vi, beforeEach } from 'vitest'

const accounts = { authFor: vi.fn() }
vi.mock('@/lib/social/accounts', () => accounts)
const reg = { getTenantSocialAccounts: vi.fn() }
vi.mock('@/lib/tenant-registry', () => reg)
vi.mock('@/lib/import/jobs', () => ({ PLATFORM_TENANT_ID: 'platform' }))
vi.mock('@/lib/channels/ratelimit', () => ({ fetchWithRetry: (url: string, init?: RequestInit) => fetch(url, init) }))

const { toIgTags, tagStatus, searchCatalogProducts, setMediaTags, deleteMediaTags, getMediaTags } = await import('@/lib/social/product-tags')
const { publishInstagramImage, publishInstagramCarousel, publishInstagramReel } = await import('@/lib/catalog/meta')

const auth = { accessToken: 'tok', targetId: 'ig1' }
const calls: { url: string; init: RequestInit }[] = []
let reply: (url: string, init: RequestInit) => unknown

beforeEach(() => {
  calls.length = 0
  accounts.authFor.mockReset().mockResolvedValue(auth)
  reg.getTenantSocialAccounts.mockReset().mockResolvedValue([{ provider: 'instagram', granted_scopes: ['instagram_shopping_tag_products'] }])
  reply = () => ({})
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(reply(url, init)), { status: 200 })
  }))
})

describe('toIgTags', () => {
  it('dedupes, clamps x/y and caps per slide', () => {
    const tags = Array.from({ length: 7 }, (_, i) => ({ productId: `p${i}`, x: 2, y: -1 }))
    const out = toIgTags([...tags, { productId: 'p0' }], 'ig')!
    expect(out).toHaveLength(5)
    expect(out[0]).toEqual({ product_id: 'p0', x: 1, y: 0, slide: 0 })
  })
  it('sends the product only for reels', () => {
    expect(toIgTags([{ productId: 'p1', x: 0.2, y: 0.3 }], 'ig_reel')).toEqual([{ product_id: 'p1' }])
  })
  it('is undefined with no tags', () => expect(toIgTags(null, 'ig')).toBeUndefined())
})

describe('tagStatus', () => {
  it('asks to connect when Instagram is not connected', async () => {
    accounts.authFor.mockResolvedValue(null)
    expect((await tagStatus('t1')).reason).toMatch(/Connect Instagram/)
  })
  it('explains a missing permission without calling Meta', async () => {
    reg.getTenantSocialAccounts.mockResolvedValue([{ provider: 'instagram', granted_scopes: ['instagram_basic'] }])
    const s = await tagStatus('t1')
    expect(s.eligible).toBe(false)
    expect(s.reason).toMatch(/instagram_shopping_tag_products/)
    expect(calls).toHaveLength(0)
  })
  it('explains an ineligible account', async () => {
    reply = () => ({ shopping_product_tag_eligibility: false })
    expect((await tagStatus('t1')).reason).toMatch(/approved Instagram Shop/)
  })
  it('lists catalogs for an eligible account', async () => {
    reply = url => (url.includes('available_catalogs') ? { data: [{ catalog_id: 9, catalog_name: 'Main', shop_name: 'Shop', product_count: 4 }] } : { shopping_product_tag_eligibility: true })
    const s = await tagStatus('t1')
    expect(s).toMatchObject({ eligible: true, reason: null, catalogs: [{ id: '9', name: 'Main', shopName: 'Shop', productCount: 4 }] })
    expect(calls[0].url).toContain('/ig1?')
    expect(calls[1].url).toContain('/ig1/available_catalogs')
  })
  it('reports a Graph error as the reason', async () => {
    reply = () => ({ error: { message: 'bad token' } })
    expect((await tagStatus('t1')).reason).toMatch(/bad token/)
  })
})

describe('catalog search and media tags', () => {
  it('searches the catalog by name or SKU', async () => {
    reply = () => ({ data: [{ product_id: 5, product_name: 'Drill', image_url: 'u', retailer_id: 'SKU1', review_status: 'approved' }] })
    const r = await searchCatalogProducts(auth, 'c1', 'dri')
    expect(calls[0].url).toContain('/ig1/catalog_product_search?')
    expect(calls[0].url).toContain('catalog_id=c1')
    expect(calls[0].url).toContain('q=dri')
    expect(r.products[0]).toMatchObject({ productId: '5', name: 'Drill', retailerId: 'SKU1' })
  })
  it('reads, updates and deletes tags on published media', async () => {
    reply = () => ({ data: [{ product_id: 5, name: 'Drill', x: 0.1, y: 0.2 }], success: true })
    expect((await getMediaTags(auth, 'm1'))[0]).toMatchObject({ productId: '5', x: 0.1 })
    expect(await setMediaTags(auth, 'm1', [{ productId: '5', x: 0.4, y: 0.6 }])).toBe(true)
    expect(calls[1].init.method).toBe('POST')
    expect(new URLSearchParams(String(calls[1].init.body)).get('updated_tags')).toBe(JSON.stringify([{ product_id: '5', x: 0.4, y: 0.6 }]))
    expect(await deleteMediaTags(auth, 'm1', ['5'])).toBe(true)
    expect(calls[2].init.method).toBe('DELETE')
    expect(calls[2].url).toContain('/m1/product_tags')
  })
})

describe('publishing with tags', () => {
  const bodyOf = (i: number) => new URLSearchParams(String(calls[i].init.body))
  beforeEach(() => {
    reply = (url, init) => (String(init.body).includes('creation_id') ? { id: 'media1' } : { id: 'c1', status_code: 'FINISHED' })
  })
  it('puts product_tags on an image container', async () => {
    await publishInstagramImage({ igUserId: 'ig1', imageUrl: 'i', caption: 'c', accessToken: 't', productTags: [{ product_id: 'p1', x: 0.3, y: 0.4 }] })
    expect(JSON.parse(bodyOf(0).get('product_tags')!)).toEqual([{ product_id: 'p1', x: 0.3, y: 0.4 }])
  })
  it('omits product_tags when there are none', async () => {
    await publishInstagramImage({ igUserId: 'ig1', imageUrl: 'i', caption: 'c', accessToken: 't' })
    expect(bodyOf(0).has('product_tags')).toBe(false)
  })
  it('tags carousel children by slide', async () => {
    await publishInstagramCarousel({ igUserId: 'ig1', imageUrls: ['a', 'b'], caption: 'c', accessToken: 't', productTags: [{ product_id: 'p1', slide: 1 }] })
    expect(bodyOf(0).has('product_tags')).toBe(false)
    expect(JSON.parse(bodyOf(1).get('product_tags')!)).toEqual([{ product_id: 'p1', x: 0.5, y: 0.5 }])
  })
  it('tags a reel by product only', async () => {
    await publishInstagramReel({ igUserId: 'ig1', videoUrl: 'v', caption: 'c', accessToken: 't', productTags: [{ product_id: 'p1', x: 0.1 }] })
    expect(JSON.parse(bodyOf(0).get('product_tags')!)).toEqual([{ product_id: 'p1' }])
  })
})
