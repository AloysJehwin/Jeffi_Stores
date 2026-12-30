import { describe, it, expect, afterEach, vi } from 'vitest'
import { ebayClient, EbayError } from '@/lib/marketplace/ebay/client'
import { parseAspects, suggestCategories } from '@/lib/marketplace/ebay/catalog'
import { siteById } from '@/lib/marketplace/ebay/config'
import { checkListing, ebaySkuFor, publishListing, resolveAspects, type EbayProductInput, type EbaySiteSetup, type SkuRow } from '@/lib/marketplace/ebay/listing'
import { fakeEbay } from './fake-ebay'

afterEach(() => vi.unstubAllGlobals())

const client = () => ebayClient({ env: 'production', getToken: async () => 'tok', paceKey: 's', perSecond: 0, retryDelays: [] })

// get_item_aspects_for_category, documented form, cut down.
const aspects = parseAspects({
  aspects: [
    { localizedAspectName: 'Brand', aspectConstraint: { aspectRequired: true, aspectMode: 'FREE_TEXT', itemToAspectCardinality: 'SINGLE' } },
    { localizedAspectName: 'Size', aspectConstraint: { aspectRequired: true, aspectMode: 'SELECTION_ONLY', aspectEnabledForVariations: true }, aspectValues: [{ localizedValue: 'M' }, { localizedValue: 'L' }] },
    { localizedAspectName: 'Color', aspectConstraint: { aspectRequired: true, aspectMode: 'FREE_TEXT', aspectEnabledForVariations: true } },
    { localizedAspectName: 'Material', aspectConstraint: { aspectRequired: true, aspectMode: 'FREE_TEXT' } },
    { localizedAspectName: 'Sleeve Length', aspectConstraint: { aspectRequired: false, aspectMode: 'SELECTION_ONLY' }, aspectValues: [{ localizedValue: 'Long Sleeve' }, { localizedValue: 'Short Sleeve' }] },
  ],
})

const shirt = (currency: string, price: number): EbayProductInput => ({
  productId: '1001',
  title: 'Cotton shirt',
  description: '<p>Soft cotton shirt.</p>',
  brand: 'Example',
  imageUrls: ['https://cdn.example.com/shirt.jpg', 'http://old.example.com/x.jpg'],
  details: { fabric: 'Cotton', sleeve: 'Long Sleeve' },
  originCountry: 'India',
  hsCode: '620520',
  options: [
    { ourSku: 'SHIRT-BLUE-L', aspects: { Color: 'Blue', Size: 'L' }, quantity: 12, price: { value: price, currency }, imageUrls: ['https://cdn.example.com/blue.jpg'] },
    { ourSku: 'SHIRT-BLUE-M', aspects: { Color: 'Blue', Size: 'M' }, quantity: 3, price: { value: price, currency } },
  ],
})

const setup = (site: string, over: Partial<EbaySiteSetup> = {}): EbaySiteSetup => ({
  site: siteById(site)!,
  categoryId: '57991',
  condition: 'NEW',
  policies: { payment: `pay-${site}`, return: `ret-${site}`, fulfillment: `ful-${site}` },
  locationKey: 'main',
  aspects,
  fieldMap: { Material: 'fabric', 'Sleeve Length': 'sleeve' },
  regulatory: site === 'EBAY_DE' ? { manufacturer: { companyName: 'Example Pvt Ltd', addressLine1: '1 Road', city: 'Chennai', country: 'IN' } } : null,
  ...over,
})

function inventoryFake() {
  const fake = fakeEbay()
  let offer = 0
  fake
    .on('POST', '/sell/inventory/v1/bulk_create_or_replace_inventory_item', c => ({ responses: c.body.requests.map((r: any) => ({ statusCode: 200, sku: r.sku, locale: r.locale })) }))
    .on('POST', '/sell/inventory/v1/bulk_create_offer', c => ({
      responses: c.body.requests.map((r: any) => ({ statusCode: 200, sku: r.sku, marketplaceId: r.marketplaceId, format: 'FIXED_PRICE', offerId: `OF${++offer}` })),
    }))
    .on('PUT', /\/sell\/inventory\/v1\/inventory_item_group\//, () => ({ status: 204, body: null }))
    .on('PUT', /\/sell\/inventory\/v1\/offer\/OF\d+$/, () => ({ status: 204, body: null }))
    .on('POST', '/sell/inventory/v1/offer/publish_by_inventory_item_group', c => ({ listingId: c.body.marketplaceId === 'EBAY_US' ? '110000000001' : '220000000001', warnings: [] }))
  return fake
}

describe('eBay SKUs', () => {
  it('letters and digits only, up to 50, one per site, unique', () => {
    expect(ebaySkuFor('SHIRT-BLUE-L', 'EBAY_US')).toBe('SHIRTBLUELUS')
    expect(ebaySkuFor('SHIRT-BLUE-L', 'EBAY_DE')).toBe('SHIRTBLUELDE')
    const long = ebaySkuFor('X'.repeat(70), 'EBAY_GB')
    expect(long).toMatch(/^[A-Za-z0-9]{1,50}$/)
    expect(long.endsWith('GB')).toBe(true)
    const taken = new Set<string>()
    const a = ebaySkuFor('A-1', 'EBAY_US', taken)
    const b = ebaySkuFor('A1', 'EBAY_US', taken)
    expect(a).not.toBe(b)
    expect(ebaySkuFor('---', 'EBAY_US')).toMatch(/^P[0-9A-F]{8}US$/)
  })
})

describe('eBay listing', () => {
  it('takes required details from the product first, then from staff, and names what is missing', () => {
    const r = resolveAspects(shirt('USD', 24.9), setup('EBAY_US'))
    expect(r.aspects).toMatchObject({ Brand: ['Example'], Material: ['Cotton'], 'Sleeve Length': ['Long Sleeve'], 'Country/Region of Manufacture': ['India'], 'Harmonized System Code': ['620520'] })
    expect(r.missing).toEqual([])
    const bare = resolveAspects({ ...shirt('USD', 24.9), brand: null, details: {} }, setup('EBAY_US', { answers: { Brand: ['Example'] } }))
    expect(bare.missing).toEqual(['Material'])
  })

  it('says before sending what eBay cannot take', () => {
    const noPic = checkListing({ ...shirt('USD', 24.9), imageUrls: ['http://x/y.jpg'], options: shirt('USD', 24.9).options.map(o => ({ ...o, imageUrls: [] })) }, setup('EBAY_US'))
    expect(noPic.blocking).toContain('eBay needs at least one picture at an https address. Add a picture to the product.')
    const many = { ...shirt('USD', 24.9), options: Array.from({ length: 251 }, (_, i) => ({ ourSku: `S${i}`, aspects: { Size: `X${i}` }, quantity: 1, price: { value: 1, currency: 'USD' } })) }
    expect(checkListing(many, setup('EBAY_US')).blocking.join(' ')).toMatch(/at most 250 options/)
    const wrong = checkListing({ ...shirt('USD', 24.9), details: { fabric: 'Cotton', sleeve: 'Elbow' } }, setup('EBAY_US'))
    expect(wrong.blocking).toContain('Sleeve Length: eBay takes only its own values here (for example Long Sleeve, Short Sleeve), not "Elbow".')
    const de = checkListing(shirt('EUR', 22.95), setup('EBAY_DE', { regulatory: null }))
    expect(de.blocking.join(' ')).toMatch(/manufacturer and a responsible person/)
    expect(checkListing(shirt('USD', 24.9), setup('EBAY_DE')).blocking.join(' ')).toMatch(/priced in USD; eBay Germany sells in EUR/)
    const ok = checkListing(shirt('USD', 24.9), setup('EBAY_US'))
    expect(ok.blocking).toEqual([])
    expect(ok.notes).toContain('Pictures that are not at https addresses are left out.')
  })

  it('lists a product with options on two sites, each with its own SKUs and offers', async () => {
    const fake = inventoryFake()
    const known: SkuRow[] = []
    const us = await publishListing(client(), shirt('USD', 24.9), setup('EBAY_US'), known)
    known.push(...us.rows)
    const de = await publishListing(client(), shirt('EUR', 22.95), setup('EBAY_DE'), known)
    expect(us.listingId).toBe('110000000001')
    expect(de.listingId).toBe('220000000001')
    expect(us.rows).toEqual([
      { ourSku: 'SHIRT-BLUE-L', site: 'EBAY_US', ebaySku: 'SHIRTBLUELUS', offerId: 'OF1' },
      { ourSku: 'SHIRT-BLUE-M', site: 'EBAY_US', ebaySku: 'SHIRTBLUEMUS', offerId: 'OF2' },
    ])
    expect(de.rows.map(r => r.ebaySku)).toEqual(['SHIRTBLUELDE', 'SHIRTBLUEMDE'])

    const items = fake.callsTo('POST', '/sell/inventory/v1/bulk_create_or_replace_inventory_item')
    expect(items[1].headers['content-language']).toBe('de-DE')
    const first = items[0].body.requests[0]
    expect(first).toMatchObject({ sku: 'SHIRTBLUELUS', condition: 'NEW', availability: { shipToLocationAvailability: { quantity: 12 } } })
    expect(first.product.aspects).toMatchObject({ Color: ['Blue'], Size: ['L'], Material: ['Cotton'] })
    expect(first.product.imageUrls).toEqual(['https://cdn.example.com/blue.jpg'])
    expect(items[0].body.requests[1].product.imageUrls).toEqual(['https://cdn.example.com/shirt.jpg'])

    const offers = fake.callsTo('POST', '/sell/inventory/v1/bulk_create_offer')
    expect(offers[1].body.requests[0]).toMatchObject({ marketplaceId: 'EBAY_DE', pricingSummary: { price: { value: '22.95', currency: 'EUR' } }, listingPolicies: { paymentPolicyId: 'pay-EBAY_DE' }, regulatory: { manufacturer: { companyName: 'Example Pvt Ltd' } } })

    const group = fake.callsTo('PUT', /inventory_item_group/)[0]
    expect(group.url.pathname).toBe('/sell/inventory/v1/inventory_item_group/G1001US')
    expect(group.body.variesBy).toEqual({ aspectsImageVariesBy: ['Color'], specifications: [{ name: 'Color', values: ['Blue'] }, { name: 'Size', values: ['L', 'M'] }] })
    expect(group.body.aspects.Color).toBeUndefined()

    // Sending again replaces the offers it made, no new ones.
    await publishListing(client(), shirt('USD', 25.9), setup('EBAY_US'), known)
    expect(fake.callsTo('POST', '/sell/inventory/v1/bulk_create_offer')).toHaveLength(2)
    expect(fake.callsTo('PUT', /\/offer\/OF1$/)[0].body.pricingSummary.price.value).toBe('25.90')
  })

  it('turns a refusal into words staff can act on', async () => {
    const fake = inventoryFake()
    fake.on('POST', '/sell/inventory/v1/bulk_create_offer', c => ({
      status: 207,
      body: { responses: c.body.requests.map((r: any) => ({ statusCode: 400, sku: r.sku, errors: [{ errorId: 25026, message: 'Selling limit exceeded' }] })) },
    }))
    const err = await publishListing(client(), shirt('USD', 24.9), setup('EBAY_US')).catch(e => e)
    expect(err).toBeInstanceOf(EbayError)
    expect(err.message).toBe('Your eBay selling limit is reached. Ask eBay for a higher limit or end other listings first.')

    fake.on('POST', '/sell/inventory/v1/offer/publish_by_inventory_item_group', () => ({ status: 400, body: { errors: [{ errorId: 25002, message: 'You can\'t list, as you need to update your GSTIN and IEC on eBay' }] } }))
    fake.on('POST', '/sell/inventory/v1/bulk_create_offer', c => ({ responses: c.body.requests.map((r: any, i: number) => ({ statusCode: 200, sku: r.sku, offerId: `X${i}` })) }))
    await expect(publishListing(client(), shirt('USD', 24.9), setup('EBAY_US'))).rejects.toThrow('eBay blocks listing until your GSTIN and IEC are in your eBay profile. Add them at eBay, then try again.')
  })

  it('keeps a new offer before publishing, takes the one eBay already holds, and makes a gone one anew', async () => {
    const fake = inventoryFake()
    fake.on('POST', '/sell/inventory/v1/offer/publish_by_inventory_item_group', () => ({ status: 400, body: { errors: [{ errorId: 25002, message: 'You can\'t list, as you need to update your GSTIN and IEC on eBay' }] } }))
    const kept: SkuRow[] = []
    await publishListing(client(), shirt('USD', 24.9), setup('EBAY_US'), [], async r => { kept.push({ ...r }) }).catch(() => null)
    expect(kept.map(r => [r.ebaySku, r.offerId])).toEqual([['SHIRTBLUELUS', 'OF1'], ['SHIRTBLUEMUS', 'OF2']])

    // The next try after a lost id: eBay says the offer exists, and it is read by SKU and site.
    fake.on('POST', '/sell/inventory/v1/bulk_create_offer', c => ({ status: 207, body: { responses: c.body.requests.map((r: any) => ({ statusCode: 400, sku: r.sku, errors: [{ errorId: 25002, message: 'Offer entity already exists.' }] })) } }))
    fake.on('GET', '/sell/inventory/v1/offer', c => ({ offers: [{ offerId: `EX-${c.url.searchParams.get('sku')}`, marketplaceId: c.url.searchParams.get('marketplace_id') }] }))
    fake.on('POST', '/sell/inventory/v1/offer/publish_by_inventory_item_group', () => ({ listingId: '110000000009' }))
    const again = await publishListing(client(), shirt('USD', 24.9), setup('EBAY_US'))
    expect(again.rows.map(r => r.offerId)).toEqual(['EX-SHIRTBLUELUS', 'EX-SHIRTBLUEMUS'])

    // An offer gone at eBay (25713) is made anew.
    fake.on('PUT', /\/offer\/GONE$/, () => ({ status: 404, body: { errors: [{ errorId: 25713, message: 'This Offer is not available' }] } }))
    fake.on('POST', '/sell/inventory/v1/bulk_create_offer', c => ({ responses: c.body.requests.map((r: any) => ({ statusCode: 200, sku: r.sku, offerId: 'NEW1' })) }))
    const known: SkuRow[] = [{ ourSku: 'SHIRT-BLUE-L', site: 'EBAY_US', ebaySku: 'SHIRTBLUELUS', offerId: 'GONE' }, { ourSku: 'SHIRT-BLUE-M', site: 'EBAY_US', ebaySku: 'SHIRTBLUEMUS', offerId: 'OF2' }]
    const fresh = await publishListing(client(), shirt('USD', 24.9), setup('EBAY_US'), known)
    expect(fresh.rows.map(r => r.offerId)).toEqual(['NEW1', 'OF2'])
  })

  it('names GSTIN and IEC only for eBay\'s error about them', async () => {
    const { ebaySentence } = await import('@/lib/marketplace/ebay/client')
    expect(ebaySentence({ code: null, message: 'Only one piece per listing is allowed' })).not.toMatch(/GSTIN/)
    expect(ebaySentence({ code: null, message: 'Please update your GSTIN and IEC' })).toMatch(/GSTIN and IEC/)
  })

  it('reads eBay\'s category suggestions for staff to confirm', async () => {
    fakeEbay().on('GET', '/commerce/taxonomy/v1/category_tree/0/get_category_suggestions', () => ({
      categorySuggestions: [
        { category: { categoryId: '57991', categoryName: 'Casual Button-Down Shirts' }, categoryTreeNodeAncestors: [{ categoryName: "Men's Clothing", categoryTreeNodeLevel: 2 }, { categoryName: 'Clothing, Shoes & Accessories', categoryTreeNodeLevel: 1 }] },
      ],
    }))
    expect(await suggestCategories(client(), '0', 'Cotton shirt')).toEqual([{ id: '57991', name: 'Casual Button-Down Shirts', path: ['Clothing, Shoes & Accessories', "Men's Clothing"] }])
  })
})
