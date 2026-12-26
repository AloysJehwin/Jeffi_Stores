import { describe, it, expect, beforeEach, vi } from 'vitest'

const { lockClient } = vi.hoisted(() => ({
  lockClient: { query: vi.fn(), release: vi.fn() },
}))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  getClient: vi.fn(async () => lockClient),
}))
vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail: vi.fn().mockResolvedValue({ messageId: 'test' }),
    })),
  },
}))
vi.mock('@/lib/merchant/product-fetch', () => {
  const fetchAllActiveProducts = vi.fn()
  return { fetchAllActiveProducts, fetchProductsForPush: vi.fn(() => fetchAllActiveProducts()), fetchProduct: vi.fn(), fetchProductsByIds: vi.fn() }
})
vi.mock('@/lib/channels/brand-approvals', () => ({ loadBrandGate: vi.fn() }))
vi.mock('@/lib/amazon/product-types', () => ({ requirementsAdvisor: () => async () => undefined, variationThemes: vi.fn() }))
vi.mock('@/lib/amazon/client', () => ({
  putListingsItem: vi.fn(),
  patchListingsItem: vi.fn(),
  validateListingsItem: vi.fn(),
  deleteListingsItem: vi.fn(),
  matchAsin: vi.fn(),
  getListingsRestrictions: vi.fn(),
  AMAZON_PUSH_DISABLED: false,
  getSellerId: vi.fn().mockResolvedValue('SELLER-123'),
  getMarketplaceId: vi.fn().mockResolvedValue('A21TJRUUN4KGV'),
  amazonConfigured: vi.fn().mockResolvedValue(true),
}))

import {
  syncAllProductsToAmazon,
  syncProductToAmazon,
  deleteProductFromAmazon,
  validateProductForAmazon,
  dryRunAmazonSync,
  getLastAmazonSyncStatus,
  sendAmazonSyncFailureEmail,
  isAmazonSyncRunning,
  AmazonSyncInProgressError,
} from '@/lib/amazon/sync'
import * as db from '@/lib/shared/db'
import * as fetchMod from '@/lib/merchant/product-fetch'
import * as brands from '@/lib/channels/brand-approvals'
import * as productTypes from '@/lib/amazon/product-types'
import * as client from '@/lib/amazon/client'

const mockQuery = vi.mocked(db.query)
const mockQueryOne = vi.mocked(db.queryOne)
const mockFetchAll = vi.mocked(fetchMod.fetchAllActiveProducts)
const mockFetchProduct = vi.mocked(fetchMod.fetchProduct)
const mockThemes = vi.mocked(productTypes.variationThemes)
const mockPut = vi.mocked(client.putListingsItem)
const mockPatch = vi.mocked(client.patchListingsItem)
const mockValidate = vi.mocked(client.validateListingsItem)
const mockDelete = vi.mocked(client.deleteListingsItem)
const mockMatchAsin = vi.mocked(client.matchAsin)
const mockGetSellerId = vi.mocked(client.getSellerId)
const mockGetMarketplaceId = vi.mocked(client.getMarketplaceId)
const mockAmazonConfigured = vi.mocked(client.amazonConfigured)

// A product with everything Amazon needs, so the channel standard holds nothing back.
const BRAND = {
  name: 'Acme',
  manufacturer_name: 'Acme Tools',
  manufacturer_address: '1 Main Road, Pune',
  packer_name: 'Acme Tools',
  packer_address: '1 Main Road, Pune',
  country_of_origin: 'IN',
}
function product(over: any = {}): any {
  return {
    id: 'p1',
    sku: 'SKU-1',
    name: 'Widget Spanner',
    slug: 'widget-spanner',
    brand_id: 'b1',
    brands: BRAND,
    category_id: 'c2',
    categories: { chain: [{ id: 'c2', name: 'Spanners' }, { id: 'c1', name: 'Hand Tools' }] },
    description: 'A sturdy spanner.',
    hsn_code: '82041120',
    gst_percentage: 18,
    country_of_origin: 'IN',
    base_price: 100,
    mrp: 120,
    gtin: '8901234567890',
    weight_grams: 250,
    length_cm: 20,
    breadth_cm: 5,
    height_cm: 2,
    material: 'Steel',
    in_the_box: '1 spanner',
    net_quantity: 1,
    net_quantity_unit: 'piece',
    media_images: [{ url: 'https://cdn.test/1.jpg', width: 1200, height: 1200 }],
    has_variants: false,
    product_variants: [],
    ...over,
  }
}
const variant = (over: any = {}) => ({
  id: 'v1',
  sku: 'V1',
  variant_type: 'Size',
  variant_name: '10 mm',
  price: 10,
  mrp: 12,
  gtin: '8901234567807',
  weight_grams: 250,
  length_cm: 20,
  breadth_cm: 5,
  height_cm: 2,
  ...over,
})
const putSkus = () => mockPut.mock.calls.map(c => c[0])

describe('amazon/sync', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockGetSellerId.mockResolvedValue('SELLER-123')
    mockGetMarketplaceId.mockResolvedValue('A21TJRUUN4KGV')
    mockAmazonConfigured.mockResolvedValue(true)
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 } as any)
    mockQueryOne.mockResolvedValue(null as any)
    vi.mocked(db.queryMany).mockResolvedValue([])
    vi.mocked(brands.loadBrandGate).mockResolvedValue({ allows: () => true })
    mockThemes.mockResolvedValue(null)
    lockClient.query.mockResolvedValue({ rows: [{ acquired: true }] })
    vi.mocked(db.getClient).mockImplementation(async () => lockClient as any)
    mockFetchAll.mockResolvedValue([] as any)
    mockMatchAsin.mockResolvedValue(null)
    mockPut.mockResolvedValue({} as any)
    vi.mocked(client.getListingsRestrictions).mockResolvedValue({ restrictions: [] })
  })

  describe('syncAllProductsToAmazon', () => {
    it('throws AmazonSyncInProgressError when the lock is held, without running or unlocking', async () => {
      lockClient.query.mockResolvedValueOnce({ rows: [{ acquired: false }] })
      await expect(syncAllProductsToAmazon()).rejects.toBeInstanceOf(AmazonSyncInProgressError)
      expect(mockFetchAll).not.toHaveBeenCalled()
      expect(lockClient.query).toHaveBeenCalledTimes(1)
      expect(lockClient.release).toHaveBeenCalledWith(undefined)
    })

    it('takes and releases the lock on the same dedicated connection', async () => {
      await syncAllProductsToAmazon()
      expect(lockClient.query.mock.calls[0][0]).toMatch(/pg_try_advisory_lock/)
      expect(lockClient.query.mock.calls[1][0]).toMatch(/pg_advisory_unlock/)
      expect(lockClient.release).toHaveBeenCalledWith(undefined)
    })

    it('destroys the connection when the unlock fails', async () => {
      lockClient.query.mockResolvedValueOnce({ rows: [{ acquired: true }] }).mockRejectedValueOnce(new Error('gone'))
      await syncAllProductsToAmazon()
      expect(lockClient.release).toHaveBeenCalledWith(true)
    })

    it('records SP-API failures by reason, without the SKU-bearing path', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockPut.mockRejectedValueOnce(
        new Error(
          'Amazon PUT /listings/2021-08-01/items/SELLER/SKU-1 failed (400): {"errors":[{"code":"InvalidInput","message":"Brand not approved"}]}'
        )
      )
      const result = await syncAllProductsToAmazon()
      expect(result.errors).toEqual([
        { sku: 'SKU-1', error: 'Amazon rejected the request (400): InvalidInput: Brand not approved' },
      ])
    })

    it('creates a complete product from the standard, with nothing invented', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
      expect(result.errors).toHaveLength(0)
      expect(result.heldBack).toHaveLength(0)
      const [sku, listing] = mockPut.mock.calls[0] as [string, any]
      expect(sku).toBe('SKU-1')
      expect(listing.requirements).toBe('LISTING')
      expect(listing.attributes.brand[0].value).toBe('Acme')
      expect(listing.attributes.country_of_origin[0].value).toBe('IN')
      expect(listing.attributes.externally_assigned_product_identifier[0]).toMatchObject({ type: 'ean', value: '8901234567890' })
      expect(listing.attributes.supplier_declared_has_product_identifier_exemption).toBeUndefined()
    })

    it('holds back a product missing what Amazon needs, naming it, and sends nothing', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ hsn_code: null })])

      const result = await syncAllProductsToAmazon()
      expect(mockPut).not.toHaveBeenCalled()
      expect(result.synced).toBe(0)
      expect(result.errors).toHaveLength(0)
      expect(result.heldBack).toEqual([{ sku: 'SKU-1', error: expect.stringMatching(/HSN/) }])
    })

    it('handles a resolve error per product then records it', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ sku: 'BAD-SKU' })])
      mockThemes.mockRejectedValueOnce(new Error('mapping failed'))

      const result = await syncAllProductsToAmazon()
      expect(result.errors.some(e => e.sku === 'BAD-SKU' && /mapping failed/.test(e.error))).toBe(true)
    })

    it('records a put error into errors[]', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockPut.mockRejectedValueOnce(new Error('put boom'))

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(0)
      expect(result.errors.some(e => e.error === 'put boom')).toBe(true)
    })

    it('offer-only path: variant with trusted gtin asin, patches offer + persists asin on the variant', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ has_variants: true, product_variants: [variant({ asin: 'B00ASIN', asin_match: 'gtin' })] })])
      mockQuery.mockImplementation(async (sql: string) => (String(sql).includes('UPDATE product_sub_variants') ? ({ rowCount: 0 } as any) : ({ rows: [], rowCount: 1 } as any)))

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
      expect(mockMatchAsin).not.toHaveBeenCalled()
      expect(mockPatch).toHaveBeenCalled()
      expect((mockPut.mock.calls[0][1] as any).requirements).toBe('LISTING_OFFER_ONLY')
      expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE product_variants'), ['B00ASIN', 'V1'])
    })

    it('persists a listed ASIN on a sub-variant first', async () => {
      const sub = { id: 's1', sku: 'S1', sub_variant_name: 'Red', price: 10, mrp: 12, asin: 'B00SUB', asin_match: 'listed' }
      mockFetchAll.mockResolvedValueOnce([product({ has_variants: true, product_variants: [variant({ sub_variant_type: 'Colour', sub_variants: [sub] })] })])

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
      expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE product_sub_variants'), ['B00SUB', 'S1'])
      expect(mockQuery).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE product_variants'), expect.anything())
    })

    it('persistListedAsin falls back to products when no variant matched', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ asin: 'B00LISTED', asin_match: 'listed' })])
      mockQuery.mockImplementation(async (sql: string) =>
        /UPDATE product_(sub_)?variants/.test(String(sql)) ? ({ rowCount: 0 } as any) : ({ rows: [], rowCount: 1 } as any)
      )

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
      expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE products'), ['B00LISTED', 'SKU-1'])
    })

    it('a variant with no price is neither offered nor created, and is named', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ base_price: null, has_variants: true, product_variants: [variant({ price: null })] })])

      const result = await syncAllProductsToAmazon()
      expect(mockMatchAsin).not.toHaveBeenCalled()
      expect(mockPut).not.toHaveBeenCalled()
      expect(result.heldBack?.map(h => h.sku)).toEqual(['V1'])
    })

    it('variant matches asin via catalog search (safeMatchAsin returns match)', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ has_variants: true, product_variants: [variant()] })])
      mockMatchAsin.mockResolvedValueOnce({ asin: 'B00FOUND' } as any)

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
      expect(mockMatchAsin).toHaveBeenCalledWith(expect.objectContaining({ gtin: '8901234567807', brand: 'Acme' }))
      expect((mockPut.mock.calls[0][1] as any).attributes.merchant_suggested_asin[0].value).toBe('B00FOUND')
    })

    it('creates a variation family under the product SKU when nothing matches', async () => {
      mockFetchAll.mockResolvedValueOnce([
        product({ has_variants: true, product_variants: [variant(), variant({ id: 'v2', sku: 'V2', variant_name: '12 mm', gtin: '8901234567814' })] }),
      ])

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(3)
      expect(putSkus()).toEqual(expect.arrayContaining(['SKU-1', 'V1', 'V2']))
      const parent = mockPut.mock.calls.find(c => c[0] === 'SKU-1')![1] as any
      expect(parent.attributes.parentage_level[0].value).toBe('parent')
      expect(parent.attributes.variation_theme[0].name).toBe('SIZE_NAME')
    })

    it('safeMatchAsin swallows matchAsin errors -> full create', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockMatchAsin.mockRejectedValueOnce(new Error('rate limit'))

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
    })
  })

  describe('putWithBackoff retry on 429', () => {
    it('retries on 429 with retryAfter header then succeeds', async () => {
      vi.useFakeTimers()
      mockFetchAll.mockResolvedValueOnce([product()])
      const err429: any = new Error('rate limited')
      err429.status = 429
      err429.retryAfter = '0'
      mockPut.mockRejectedValueOnce(err429).mockResolvedValueOnce({} as any)

      const p = syncAllProductsToAmazon()
      await vi.runAllTimersAsync()
      const result = await p
      vi.useRealTimers()
      expect(result.synced).toBe(1)
      expect(mockPut).toHaveBeenCalledTimes(2)
    })

    it('gives up after MAX_RETRIES 429s and records error', async () => {
      vi.useFakeTimers()
      mockFetchAll.mockResolvedValueOnce([product()])
      const err429: any = new Error('always 429')
      err429.status = 429
      mockPut.mockRejectedValue(err429)

      const p = syncAllProductsToAmazon()
      await vi.runAllTimersAsync()
      const result = await p
      vi.useRealTimers()
      expect(result.errors.some(e => e.error === 'always 429')).toBe(true)
    })

    it('non-429 error throws immediately (no retry)', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      const err: any = new Error('500 err')
      err.status = 500
      mockPut.mockRejectedValueOnce(err)

      const result = await syncAllProductsToAmazon()
      expect(result.errors.some(e => e.error === '500 err')).toBe(true)
      expect(mockPut).toHaveBeenCalledTimes(1)
    })

    it('offer patch failure is swallowed', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ asin: 'B0', asin_match: 'gtin' })])
      mockPatch.mockRejectedValueOnce(new Error('patch fail'))

      const result = await syncAllProductsToAmazon()
      expect(result.synced).toBe(1)
    })
  })

  describe('the products the store lists on Amazon', () => {
    const choose = (...rows: [product: string, listed: boolean, option?: string, sub?: string][]) =>
      vi.mocked(db.queryMany).mockImplementation((async (sql: string) =>
        sql.includes('FROM channel_products')
          ? rows.map(([product_id, listed, variant_id = null, sub_variant_id = null]) => ({ product_id, variant_id, sub_variant_id, listed }))
          : []) as any)
    const sizes = product({
      id: 'p2', sku: 'FAM', gtin: '8901234567890', has_variants: true,
      product_variants: [
        variant({ id: 'v1', sku: 'S-10', gtin: null, asin: 'B01', asin_match: 'listed' }),
        variant({ id: 'v2', sku: 'S-12', variant_name: '12 mm', gtin: null, asin: 'B02', asin_match: 'listed' }),
      ],
    })

    it('sends nothing of a product that is off, and holds nothing back in its name', async () => {
      choose(['p1', false])
      mockFetchAll.mockResolvedValueOnce([product({ hsn_code: null }), sizes])
      const result = await syncAllProductsToAmazon()
      expect(putSkus().sort()).toEqual(['S-10', 'S-12'])
      expect(result).toMatchObject({ synced: 2, skipped: 0, heldBack: [] })
    })

    it('sends a chosen option of a product that is off alone', async () => {
      choose(['p2', false], ['p2', true, 'v2'])
      mockFetchAll.mockResolvedValueOnce([sizes])
      expect(await syncAllProductsToAmazon()).toMatchObject({ synced: 1, heldBack: [] })
      expect(putSkus()).toEqual(['S-12'])
    })

    it('goes down to a sub-option', async () => {
      const sub = (id: string, name: string) => ({ id, sku: id.toUpperCase(), sub_variant_name: name, price: 10, mrp: 12, asin: `B0${id}`, asin_match: 'listed' })
      choose(['p1', false], ['p1', true, 'v1', 's2'])
      mockFetchAll.mockResolvedValueOnce([
        product({ has_variants: true, product_variants: [variant({ sub_variant_type: 'Colour', sub_variants: [sub('s1', 'Red'), sub('s2', 'Blue')] })] }),
      ])
      await syncAllProductsToAmazon()
      expect(putSkus()).toEqual(['S2'])
    })

    it('never gives the barcode of the whole product to the one option that is left', async () => {
      choose(['p2', false], ['p2', true, 'v2'])
      mockFetchAll.mockResolvedValueOnce([
        { ...sizes, product_variants: sizes.product_variants.map((v: any) => ({ ...v, asin: null, asin_match: null })) },
      ])
      const result = await syncAllProductsToAmazon()
      expect(mockPut).not.toHaveBeenCalled()
      expect(result.heldBack!.map(h => h.sku)).toEqual(['S-12'])
      expect(result.heldBack![0].error).toMatch(/barcode|GTIN|EAN/i)
    })

    it('saving a product that is off sends nothing', async () => {
      choose(['p1', false])
      mockFetchProduct.mockResolvedValueOnce(product())
      await syncProductToAmazon('p1')
      expect(mockPut).not.toHaveBeenCalled()
    })

    it('a dry run spends its limit on what the store lists', async () => {
      choose(['p1', false])
      mockFetchAll.mockResolvedValueOnce([product(), product({ id: 'p3', sku: 'SKU-3' })])
      mockValidate.mockResolvedValue({ status: 'VALID', issues: [] } as any)
      const rep = await dryRunAmazonSync(1)
      expect(rep.rows.map(r => r.sku)).toEqual(['SKU-3'])
      expect(rep.truncated).toBe(false)
    })

    it('the check of one product says what it lacks, chosen or not', async () => {
      choose(['p1', false])
      mockFetchProduct.mockResolvedValueOnce(product())
      mockValidate.mockResolvedValueOnce({ status: 'VALID', issues: [] } as any)
      expect((await validateProductForAmazon('p1')).some(r => r.sku === 'SKU-1' && r.status === 'VALID')).toBe(true)
    })
  })

  describe('syncProductToAmazon', () => {
    it('returns early when product not found', async () => {
      mockFetchProduct.mockResolvedValueOnce(null as any)
      await syncProductToAmazon('nope')
      expect(mockPut).not.toHaveBeenCalled()
    })

    it('puts each resolved listing', async () => {
      mockFetchProduct.mockResolvedValueOnce(product())
      await syncProductToAmazon('p1')
      expect(mockPut).toHaveBeenCalledWith('SKU-1', expect.any(Object))
    })
  })

  describe('deleteProductFromAmazon', () => {
    it('delegates to deleteListingsItem', async () => {
      await deleteProductFromAmazon('SKU-9')
      expect(mockDelete).toHaveBeenCalledWith('SKU-9')
    })
  })

  describe('validateProductForAmazon', () => {
    const listingRow = (out: any[]) => out.find(r => r.requirements !== 'STANDARD')

    it('returns notfound row when product missing', async () => {
      mockFetchProduct.mockResolvedValueOnce(null as any)
      const out = await validateProductForAmazon('x')
      expect(out[0].sku).toBe('__notfound__')
    })

    it('returns per-sku validation result', async () => {
      mockFetchProduct.mockResolvedValueOnce(product())
      mockValidate.mockResolvedValueOnce({ status: 'VALID', issues: [] } as any)
      const out = await validateProductForAmazon('p1')
      expect(listingRow(out)).toMatchObject({ sku: 'SKU-1', requirements: 'LISTING', status: 'VALID' })
    })

    it('leads with what the standard finds missing', async () => {
      mockFetchProduct.mockResolvedValueOnce(product({ hsn_code: null }))
      const out = await validateProductForAmazon('p1')
      expect(out[0]).toMatchObject({ requirements: 'STANDARD', status: 'INVALID' })
      expect(out[0].issues.some((i: any) => /HSN/.test(i.message))).toBe(true)
      expect(mockValidate).not.toHaveBeenCalled()
    })

    it('captures validate error into row', async () => {
      mockFetchProduct.mockResolvedValueOnce(product())
      mockValidate.mockRejectedValueOnce(new Error('validate boom'))
      const out = await validateProductForAmazon('p1')
      expect(listingRow(out).error).toBe('validate boom')
    })
  })

  describe('dryRunAmazonSync', () => {
    it('reports offer-only postable row', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ asin: 'B0', asin_match: 'gtin' })])
      mockValidate.mockResolvedValueOnce({ status: 'VALID', issues: [] } as any)

      const rep = await dryRunAmazonSync(10)
      expect(rep.scanned).toBe(1)
      expect(rep.offerOnly).toBe(1)
      expect(rep.postable).toBe(1)
      expect(rep.rows[0].strategy).toBe('offer-only')
      expect(rep.rows[0].postable).toBe(true)
    })

    it('reports blocked create row with block reason from issues', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockValidate.mockResolvedValueOnce({ status: 'INVALID', issues: [{ code: 'E1', message: 'bad thing' }] } as any)

      const rep = await dryRunAmazonSync()
      expect(rep.create).toBe(1)
      expect(rep.blocked).toBe(1)
      expect(rep.rows[0].postable).toBe(false)
      expect(rep.rows[0].blockReason).toContain('E1')
    })

    it('block reason defaults to "invalid" when no issues', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockValidate.mockResolvedValueOnce({ status: 'INVALID', issues: [] } as any)

      const rep = await dryRunAmazonSync()
      expect(rep.rows[0].blockReason).toBe('invalid')
    })

    it('validate throwing sets postable null + blockReason from message', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockValidate.mockRejectedValueOnce(new Error('network down'))

      const rep = await dryRunAmazonSync()
      expect(rep.rows[0].postable).toBeNull()
      expect(rep.rows[0].blockReason).toBe('network down')
    })

    it('resolve throwing produces a create/blocked row', async () => {
      mockFetchAll.mockResolvedValueOnce([product()])
      mockThemes.mockRejectedValueOnce(new Error('resolve boom'))

      const rep = await dryRunAmazonSync()
      expect(rep.rows[0].strategy).toBe('create')
      expect(rep.rows[0].blockReason).toBe('resolve boom')
    })

    it('a product the standard holds back is not postable and says why', async () => {
      mockFetchAll.mockResolvedValueOnce([product({ hsn_code: null })])

      const rep = await dryRunAmazonSync()
      expect(mockValidate).not.toHaveBeenCalled()
      expect(rep.rows[0].postable).toBe(false)
      expect(rep.rows[0].blockReason).toMatch(/1 unit held back: .*HSN/)
    })

    it('truncated true when products exceed slice limit', async () => {
      mockFetchAll.mockResolvedValueOnce([product(), product({ id: 'p2', sku: 'SKU-2' })])

      const rep = await dryRunAmazonSync(1)
      expect(rep.truncated).toBe(true)
      expect(rep.scanned).toBe(1)
    })
  })


  describe('getLastAmazonSyncStatus', () => {
    it('returns last log entry', async () => {
      mockQueryOne.mockResolvedValueOnce({ id: 1, status: 'success' })
      const r = await getLastAmazonSyncStatus()
      expect(r).toMatchObject({ status: 'success' })
    })

    it('returns null on db error', async () => {
      mockQueryOne.mockRejectedValueOnce(new Error('db down'))
      const r = await getLastAmazonSyncStatus()
      expect(r).toBeNull()
    })
  })

  describe('isAmazonSyncRunning', () => {
    it('reports the advisory lock from pg_locks', async () => {
      mockQueryOne.mockResolvedValueOnce({ running: true } as any)
      expect(await isAmazonSyncRunning()).toBe(true)
      expect(String(mockQueryOne.mock.calls[0][0])).toMatch(/pg_locks/)
    })

    it('is false when the check fails', async () => {
      mockQueryOne.mockRejectedValueOnce(new Error('db down'))
      expect(await isAmazonSyncRunning()).toBe(false)
    })
  })

  describe('sendAmazonSyncFailureEmail', () => {
    const result: any = {
      synced: 1,
      deleted: 0,
      errors: [{ sku: 'SKU-1', error: 'boom' }],
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    }

    it('sends without throwing', async () => {
      await expect(sendAmazonSyncFailureEmail(result)).resolves.not.toThrow()
    })

    it('truncates when more than 20 errors', async () => {
      const errors = Array.from({ length: 25 }, (_, i) => ({ sku: `S${i}`, error: `e${i}` }))
      await expect(sendAmazonSyncFailureEmail({ ...result, errors })).resolves.not.toThrow()
    })
  })
})
