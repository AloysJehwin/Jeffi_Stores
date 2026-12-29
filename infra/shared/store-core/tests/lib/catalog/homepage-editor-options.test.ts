import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStorefrontContent: vi.fn(), getStoreIdentity: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(), FLAGSHIP_TENANT_ID: 'flagship-id' }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { loadHeroData, loadSectionOptions } from '@/lib/catalog/homepage-editor-options'
import { queryMany as _queryMany, queryOne as _queryOne } from '@/lib/shared/db'
import { getStorefrontContent as _gsc, getStoreIdentity as _gsi } from '@/lib/catalog/site-controls'
import { resolveTenantId as _resolveTenantId } from '@/lib/tenancy/tenant-context'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const queryMany = vi.mocked(_queryMany)
const queryOne = vi.mocked(_queryOne)
const getStorefrontContent = vi.mocked(_gsc)
const getStoreIdentity = vi.mocked(_gsi)
const resolveTenantId = vi.mocked(_resolveTenantId)

beforeEach(() => {
  queryMany.mockReset()
  queryOne.mockReset()
  getStorefrontContent.mockReset()
  getStoreIdentity.mockReset()
  resolveTenantId.mockReset()
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
})

describe('loadHeroData', () => {
  it('maps categories, brands, grades and materials into {value,label} options', async () => {
    queryMany
      .mockResolvedValueOnce([{ slug: 'tools', name: 'Tools' }])
      .mockResolvedValueOnce([{ id: 'b1', name: 'Bosch' }])
      .mockResolvedValueOnce([{ grade: 'A' }])
      .mockResolvedValueOnce([{ material: 'Steel' }])
    const data = await loadHeroData()
    expect(data.categoryOptions).toEqual([{ value: 'tools', label: 'Tools' }])
    expect(data.brandOptions).toEqual([{ value: 'b1', label: 'Bosch' }])
    expect(data.gradeOptions).toEqual([{ value: 'A', label: 'A' }])
    expect(data.materialOptions).toEqual([{ value: 'Steel', label: 'Steel' }])
    // Four parallel queries issued.
    expect(queryMany).toHaveBeenCalledTimes(4)
    expect(String(queryMany.mock.calls[0][0])).toContain('FROM categories')
    expect(String(queryMany.mock.calls[1][0])).toContain('FROM brands')
  })
})

describe('loadSectionOptions', () => {
  const cats = [{ value: 'c1', label: 'C1' }]
  const brands = [{ value: 'b1', label: 'B1' }]

  const setup = (flagship: boolean) => {
    getStorefrontContent.mockResolvedValue({ aboutCopy: '', statsJson: '' } as any)
    getStoreIdentity.mockResolvedValue({ name: 'My Store' } as any)
    resolveTenantId.mockResolvedValue(flagship ? 'flagship-id' : 't1')
    queryOne.mockResolvedValue({
      featured: '3',
      new_arrivals: '10',
      best_sellers: '5',
      on_sale: '2',
      bundles: '1',
      approved_reviews: '7',
    })
    // topCategories queryMany
    queryMany.mockResolvedValue([{ id: 'tc1', name: 'Top Cat' }])
  }

  it('returns counts, top categories and tenant copy/tile defaults for a non-flagship', async () => {
    setup(false)
    const opts = await loadSectionOptions(cats, brands)
    expect(opts.categories).toBe(cats)
    expect(opts.brands).toBe(brands)
    expect(opts.topCategories).toEqual([{ value: 'tc1', label: 'Top Cat' }])
    expect(opts.counts).toEqual({
      featured: 3,
      newArrivals: 10,
      bestSellers: 5,
      onSale: 2,
      bundles: 1,
      approvedReviews: 7,
    })
    // Non-flagship gets neutral copy defaults for why_us, business_cta and about subtitle.
    expect(opts.copyDefaults?.why_us).toBeDefined()
    expect(opts.copyDefaults?.business_cta).toBeDefined()
    expect(opts.copyDefaults?.about?.subtitle).toContain('My Store')
    // Non-flagship tile defaults populated for trust_strip/why_us/benefits.
    expect(opts.tileDefaults?.trust_strip?.length).toBeGreaterThan(0)
    expect(opts.tileDefaults?.why_us?.length).toBeGreaterThan(0)
    expect(opts.tileDefaults?.benefits?.length).toBeGreaterThan(0)
    // Non-flagship about has no built-in figures.
    expect(opts.tileDefaults?.about).toEqual([])
  })

  it('names India in the About default of an Indian store only', async () => {
    setup(false)
    expect((await loadSectionOptions(cats, brands)).copyDefaults?.about?.subtitle).toContain('delivered across India')
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    expect((await loadSectionOptions(cats, brands)).copyDefaults?.about?.subtitle).toContain('delivered to your door')
  })

  it('gives a store abroad default tiles without GST, COD or UPI claims', async () => {
    setup(false)
    const india = await loadSectionOptions(cats, brands)
    expect(JSON.stringify(india.tileDefaults?.trust_strip)).toContain('GST invoice on every order')
    expect(india.copyDefaults?.business_cta?.subtitle).toContain('GST invoices')
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    const abroad = await loadSectionOptions(cats, brands)
    expect(JSON.stringify([abroad.tileDefaults?.trust_strip, abroad.tileDefaults?.benefits, abroad.tileDefaults?.why_us])).not.toMatch(/GST|UPI|Cash on delivery|India/)
    expect(abroad.copyDefaults?.business_cta?.subtitle).toBe('Business prices, tax invoices and quotes for bulk orders.')
  })

  it('omits tenant copy/tile defaults for the flagship', async () => {
    setup(true)
    const opts = await loadSectionOptions(cats, brands)
    // Flagship: why_us/business_cta copy defaults are not added (only about subtitle).
    expect(opts.copyDefaults?.why_us).toBeUndefined()
    expect(opts.copyDefaults?.business_cta).toBeUndefined()
    expect(opts.copyDefaults?.about?.subtitle).toBeDefined()
    // Flagship about stats use the built-in figures.
    expect(opts.tileDefaults?.about?.length).toBeGreaterThan(0)
    // Flagship does not add the neutral trust_strip/why_us/benefits tiles.
    expect(opts.tileDefaults?.trust_strip).toBeUndefined()
  })

  it('falls back to zero counts and empty top categories when those queries fail', async () => {
    getStorefrontContent.mockResolvedValue({ aboutCopy: 'We sell things.', statsJson: '' } as any)
    getStoreIdentity.mockResolvedValue({ name: 'S' } as any)
    resolveTenantId.mockResolvedValue('t1')
    queryOne.mockRejectedValue(new Error('db down'))
    queryMany.mockRejectedValue(new Error('db down'))
    const opts = await loadSectionOptions(cats, brands)
    expect(opts.counts).toEqual({
      featured: 0,
      newArrivals: 0,
      bestSellers: 0,
      onSale: 0,
      bundles: 0,
      approvedReviews: 0,
    })
    expect(opts.topCategories).toEqual([])
    // about subtitle uses the store's own about copy.
    expect(opts.copyDefaults?.about?.subtitle).toBe('We sell things.')
  })

  it('tolerates resolveTenantId rejecting (no tenant context reads as the flagship)', async () => {
    getStorefrontContent.mockResolvedValue({ aboutCopy: '', statsJson: '' } as any)
    getStoreIdentity.mockResolvedValue({ name: 'S' } as any)
    resolveTenantId.mockRejectedValue(new Error('no ctx'))
    queryOne.mockResolvedValue(null)
    queryMany.mockResolvedValue([])
    const opts = await loadSectionOptions(cats, brands)
    // counts default to 0 when queryOne returns null.
    expect(opts.counts.featured).toBe(0)
  })
})
