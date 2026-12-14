import { describe, it, expect } from 'vitest'

import { productToAmazonListings, productToAmazonOfferListing, productLink } from '@/lib/amazon/mapper'
import type { ConversionRule } from '@/lib/channel-standard/types'

const MP = 'A21TJRUUN4KGV'

function makeProduct(over: Record<string, any> = {}) {
  return {
    id: 'p1',
    name: 'Ring Spanner',
    sku: 'RS-1',
    slug: 'ring-spanner',
    description: 'A ring spanner.',
    base_price: 100,
    mrp: 120,
    brand_id: 'b1',
    brands: { name: 'Acme' },
    category_id: 'c2',
    categories: { chain: [{ id: 'c2', name: 'Spanners' }, { id: 'c1', name: 'Hand Tools' }] },
    gtin: '8901234567890',
    hsn_code: '8204 1120',
    gst_percentage: 18,
    is_active: true,
    product_variants: [],
    ...over,
  }
}
const variant = (over: Record<string, any> = {}) => ({ id: 'v1', sku: 'V1', variant_type: 'Size', variant_name: '10 mm', price: 50, gtin: '8901234567807', ...over })
const sized = (over: Record<string, any> = {}) =>
  makeProduct({ product_variants: [variant(), variant({ id: 'v2', sku: 'V2', variant_name: '12 mm', price: 60, mrp: 70, gtin: '8901234567814' })], ...over })
const attr = (l: any, key: string) => l.attributes[key]?.[0]
const rule = (over: Partial<ConversionRule>): ConversionRule => ({
  id: 'r1', channel: 'amazon', scope: 'channel', categoryId: null, productId: null, mode: null, channelCategory: null, settings: {}, updatedBy: null, updatedAt: null, ...over,
})

describe('amazon/mapper', () => {
  describe('a product with no variants', () => {
    it('reads the product type from the nearest category with one', () => {
      expect(productToAmazonListings(makeProduct(), MP)[0].productType).toBe('WRENCH')
    })

    it('takes the product type set on the Conversions tab first', () => {
      const [l] = productToAmazonListings(makeProduct(), MP, { rules: [rule({ channelCategory: 'hand_tool_set' })] })
      expect(l.productType).toBe('HAND_TOOL_SET')
    })

    it('sends what the product holds, brand-led title, EAN and HSN', () => {
      const [l] = productToAmazonListings(makeProduct(), MP)
      expect(l).toMatchObject({ sku: 'RS-1', requirements: 'LISTING' })
      expect(attr(l, 'item_name').value).toBe('Acme Ring Spanner')
      expect(attr(l, 'externally_assigned_product_identifier')).toMatchObject({ type: 'ean', value: '8901234567890' })
      expect(attr(l, 'external_product_information')).toMatchObject({ entity: 'HSN', value: '82041120' })
      expect(attr(l, 'purchasable_offer').our_price[0].schedule[0].value_with_tax).toBe(100)
      expect(attr(l, 'purchasable_offer').maximum_retail_price[0].schedule[0].value_with_tax).toBe(120)
      expect(l.attributes.parentage_level).toBeUndefined()
    })

    it('invents nothing: no country, weight, size or address the product lacks', () => {
      const [l] = productToAmazonListings(makeProduct(), MP)
      for (const key of ['country_of_origin', 'item_weight', 'item_length_width', 'rtip_manufacturer_contact_information', 'packer_contact_information']) {
        expect(l.attributes[key]).toBeUndefined()
      }
    })

    it('falls back to the brand profile for maker and origin', () => {
      const [l] = productToAmazonListings(
        makeProduct({ brands: { name: 'Acme', manufacturer_name: 'Acme Tools', manufacturer_address: 'Pune', country_of_origin: 'india' } }),
        MP
      )
      expect(attr(l, 'rtip_manufacturer_contact_information').value).toBe('Acme Tools, Pune')
      expect(attr(l, 'country_of_origin').value).toBe('IN')
    })

    it('leaves out the placeholder 10 cm box but keeps a real one', () => {
      const box = { weight_grams: 500, length_cm: 10, breadth_cm: 10, height_cm: 10 }
      expect(productToAmazonListings(makeProduct(box), MP)[0].attributes.item_length_width).toBeUndefined()
      const [real] = productToAmazonListings(makeProduct({ ...box, length_cm: 20, breadth_cm: 5 }), MP)
      expect(attr(real, 'item_length_width')).toMatchObject({ length: { value: 200 }, width: { value: 50 } })
    })

    it('sends no identifier without a GTIN unless the brand is exempt', () => {
      const [plain] = productToAmazonListings(makeProduct({ gtin: null }), MP)
      expect(plain.attributes.externally_assigned_product_identifier).toBeUndefined()
      expect(plain.attributes.supplier_declared_has_product_identifier_exemption).toBeUndefined()
      const [exempt] = productToAmazonListings(makeProduct({ gtin: null }), MP, { gtinExempt: true })
      expect(attr(exempt, 'supplier_declared_has_product_identifier_exemption').value).toBe(true)
    })

    it('sends quantity 0 out of stock, and nothing for an inactive product', () => {
      const [l] = productToAmazonListings(makeProduct({ stock_status: 'Out of Stock' }), MP)
      expect(attr(l, 'fulfillment_availability').quantity).toBe(0)
      expect(productToAmazonListings(makeProduct({ is_active: false }), MP)).toEqual([])
    })

    it('sends nothing for a digital product or an excluded one', () => {
      expect(productToAmazonListings(makeProduct({ is_digital: true }), MP)).toEqual([])
      expect(productToAmazonListings(makeProduct(), MP, { rules: [rule({ scope: 'product', productId: 'p1', mode: 'exclude' })] })).toEqual([])
    })
  })

  describe('a product with variants', () => {
    it('lists a family: a parent without an offer and a child per variant', () => {
      const listings = productToAmazonListings(sized(), MP)
      expect(listings.map(l => l.sku)).toEqual(['RS-1', 'V1', 'V2'])
      const [parent, v1, v2] = listings
      expect(parent.attributes.purchasable_offer).toBeUndefined()
      expect(attr(parent, 'parentage_level').value).toBe('parent')
      expect(attr(parent, 'variation_theme').name).toBe('SIZE_NAME')
      expect(attr(v1, 'child_parent_sku_relationship')).toMatchObject({ parent_sku: 'RS-1' })
      expect(attr(v1, 'size').value).toBe('10 mm')
      expect(attr(v1, 'item_name').value).toBe('Acme Ring Spanner 10 mm')
      // A child without its own MRP takes the product's; one with its own keeps it.
      expect(attr(v1, 'purchasable_offer').maximum_retail_price[0].schedule[0].value_with_tax).toBe(120)
      expect(attr(v2, 'purchasable_offer').maximum_retail_price[0].schedule[0].value_with_tax).toBe(70)
    })

    it('lists each variant alone when the product type has no theme for its axis', () => {
      const listings = productToAmazonListings(sized(), MP, { themes: ['COLOR_NAME'] })
      expect(listings.map(l => l.sku)).toEqual(['V1', 'V2'])
      expect(listings.every(l => !l.attributes.parentage_level)).toBe(true)
      expect(attr(listings[0], 'size').value).toBe('10 mm')
    })

    it('lists each variant alone when a rule says standalone', () => {
      const listings = productToAmazonListings(sized(), MP, { rules: [rule({ mode: 'standalone' })] })
      expect(listings.map(l => l.sku)).toEqual(['V1', 'V2'])
    })

    it('skips the units it is told to, and sends no parent when none are left', () => {
      expect(productToAmazonListings(sized(), MP, { skip: new Set(['p1:v1:']) }).map(l => l.sku)).toEqual(['RS-1', 'V2'])
      expect(productToAmazonListings(sized(), MP, { skip: new Set(['p1:v1:', 'p1:v2:']) })).toEqual([])
    })

    it('lists sub-variants as children with both axes in the theme', () => {
      const subs = [
        { id: 's1', sku: 'S1', sub_variant_name: 'Red', price: 55, gtin: '8901234567821' },
        { id: 's2', sku: 'S2', sub_variant_name: 'Blue', price: 55, gtin: '8901234567838' },
      ]
      const listings = productToAmazonListings(makeProduct({ product_variants: [variant({ sub_variant_type: 'Colour', sub_variants: subs })] }), MP)
      expect(listings.map(l => l.sku)).toEqual(['RS-1', 'S1', 'S2'])
      expect(attr(listings[0], 'variation_theme').name).toBe('SIZE_NAME/COLOR_NAME')
      expect(attr(listings[1], 'color').value).toBe('Red')
    })
  })

  describe('productToAmazonOfferListing', () => {
    it('offers the product on an existing ASIN', () => {
      const l = productToAmazonOfferListing(makeProduct(), 'B0EXIST', MP)
      expect(l).toMatchObject({ sku: 'RS-1', productType: 'PRODUCT', requirements: 'LISTING_OFFER_ONLY' })
      expect(attr(l, 'merchant_suggested_asin').value).toBe('B0EXIST')
    })

    it('uses the variant sku and price when given one', () => {
      const p = sized()
      const l = productToAmazonOfferListing(p, 'B0V2', MP, p.product_variants[1])
      expect(l.sku).toBe('V2')
      expect(attr(l, 'purchasable_offer').our_price[0].schedule[0].value_with_tax).toBe(60)
    })
  })

  describe('productLink', () => {
    it('links the product, with the SKU when given', () => {
      expect(productLink({ slug: 'ring-spanner' })).toMatch(/\/products\/ring-spanner$/)
      expect(productLink({ slug: 'ring-spanner' }, 'A B')).toMatch(/\/products\/ring-spanner\?sku=A%20B$/)
    })
  })
})
