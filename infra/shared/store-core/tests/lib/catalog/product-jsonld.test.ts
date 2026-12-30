import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/format', () => ({
  humanizeLabel: (s: string) => s.toUpperCase(),
}))
vi.mock('@/lib/catalog/product-specs', () => ({
  specValues: (v: unknown) => (Array.isArray(v) ? v.map(String) : [String(v)]),
}))

import { itemConditionLd, offersLd, productExtrasLd, returnPolicyLd } from '@/lib/catalog/product-jsonld'

describe('itemConditionLd', () => {
  it('maps each known condition, open_box → used', () => {
    expect(itemConditionLd({ condition: 'new' })).toBe('https://schema.org/NewCondition')
    expect(itemConditionLd({ condition: 'refurbished' })).toBe('https://schema.org/RefurbishedCondition')
    expect(itemConditionLd({ condition: 'used' })).toBe('https://schema.org/UsedCondition')
    expect(itemConditionLd({ condition: 'open_box' })).toBe('https://schema.org/UsedCondition')
  })

  it('defaults to NewCondition for unknown / missing', () => {
    expect(itemConditionLd({ condition: 'mystery' })).toBe('https://schema.org/NewCondition')
    expect(itemConditionLd(null)).toBe('https://schema.org/NewCondition')
  })
})

describe('offersLd', () => {
  const at = { url: 'https://shop.test/products/nail', currency: 'INR' }
  const box = { unit: 'box', factor: 10, is_base: true, dimension: 'count', min_qty: 1, qty_step: 1 }
  const nail = { sku: 'NAIL', base_price: '23.60', stock_status: 'In Stock' }

  it('offers a piece at its price, and what is sold only by the box at the price of a box', () => {
    const piece = { '@type': 'Offer', sku: 'NAIL', price: 23.6, priceCurrency: 'INR', availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition', url: at.url }
    expect(offersLd(nail, at)).toEqual(piece)
    expect(offersLd({ ...nail, product_units: [box] }, at)).toEqual({ ...piece, price: 236 })
  })

  it('offers each option at its own amount, and says from and up to what', () => {
    const returns = { '@type': 'MerchantReturnPolicy' }
    const product = {
      ...nail, has_variants: true, product_units: [{ ...box, variant_id: 'v1' }],
      product_variants: [
        { id: 'v1', variant_name: 'M6', sku: 'N 6', price: '2.00', mpn: 'M', gtin: 'G', stock_status: 'Out of Stock' },
        { id: 'v2', variant_name: 'M8', sku: 'N-8', price: '50.00', sub_variants: [{ id: 's1', price: 7 }] },
        { id: 'v3', variant_name: 'M9', sku: 'N-9', price: null },
      ],
    }
    const ld: any = offersLd(product, { ...at, returns })
    expect(ld).toMatchObject({ '@type': 'AggregateOffer', offerCount: 3, lowPrice: 7, highPrice: 20, priceCurrency: 'INR' })
    expect(ld.offers[0]).toEqual({
      '@type': 'Offer', name: 'M6', sku: 'N 6', mpn: 'M', gtin: 'G', price: 20, priceCurrency: 'INR', availability: 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition', hasMerchantReturnPolicy: returns, url: `${at.url}?sku=N%206`,
    })
    expect(ld.offers.map((o: any) => o.price)).toEqual([20, 7, undefined])
  })

  it('offers of an option with sub-options the cheapest in stock, and its link opens that one', () => {
    const size = (sku: string, price: number | null, stock_status = 'In Stock') => ({ id: sku, sku, price, stock_status })
    const option = (sku: string, ...sub_variants: unknown[]) => ({ id: sku, variant_name: sku, sku, price: '75.00', stock_status: 'Out of Stock', sub_variants })
    const product = {
      ...nail, has_variants: true, product_units: [{ ...box, variant_id: 'BLUE', sub_variant_id: 'B-M' }],
      product_variants: [
        // S at 40 is sold out; M is sold by the ten, 70; L costs 65.
        option('BLUE', size('B-S', 40, 'Out of Stock'), size('B-M', 7), size('B-L', 65)),
        option('RED', size('R-1', 55, 'Out of Stock'), size('R-2', 45, 'Out of Stock')),
        // The second has the option's price.
        option('GREEN', size('G-1', 90), size('G-2', null), { ...size('G-3', 5), is_active: false }),
      ],
    }
    const ld: any = offersLd(product, at)
    expect(ld.offers.map((o: any) => [o.sku, o.price, o.availability.split('/').pop(), o.url.split('=')[1]])).toEqual([
      ['BLUE', 65, 'InStock', 'B-L'],
      ['RED', 45, 'OutOfStock', 'R-2'],
      ['GREEN', 75, 'InStock', 'G-2'],
    ])
  })
})

describe('productExtrasLd', () => {
  it('builds property values, skipping blanks and non-positive numbers', () => {
    const out = productExtrasLd({
      series: 'S1',
      pack_size: '  ',
      net_quantity: 0,
      warranty_months: 12,
      warranty_type: 'onsite',
      in_the_box: 'Cable\n\nManual\n ',
    })
    const props = out.additionalProperty as any[]
    const byName = Object.fromEntries(props.map(p => [p.name, p.value]))
    expect(byName.Series).toBe('S1')
    expect(byName).not.toHaveProperty('Pack size')
    expect(byName).not.toHaveProperty('Net quantity')
    expect(byName.Warranty).toBe('12 months (onsite)')
    expect(byName["What's in the box"]).toBe('Cable, Manual')
  })

  it('includes net quantity when positive and warranty without a type', () => {
    const out = productExtrasLd({ net_quantity: 5, net_quantity_unit: 'kg', warranty_months: 6 })
    const byName = Object.fromEntries((out.additionalProperty as any[]).map(p => [p.name, p.value]))
    expect(byName['Net quantity']).toBe('5 kg')
    expect(byName.Warranty).toBe('6 months')
  })

  it('adds humanized specs (object only), capped at 30, and truncates values to 500', () => {
    const specifications: Record<string, unknown> = {}
    for (let i = 0; i < 35; i++) specifications[`k${i}`] = `v${i}`
    const out = productExtrasLd({ specifications })
    const specProps = (out.additionalProperty as any[]).filter(p => /^K\d+$/.test(p.name))
    expect(specProps).toHaveLength(30)
    expect(specProps[0].name).toBe('K0')

    const long = productExtrasLd({ specifications: { k: 'x'.repeat(600) } })
    expect((long.additionalProperty as any[]).find(p => p.name === 'K').value.length).toBe(500)
  })

  it('ignores array specifications', () => {
    const out = productExtrasLd({ specifications: ['a', 'b'] })
    expect(out.additionalProperty).toBeUndefined()
  })

  it('emits model, manufacturer, colour, material, origin when present', () => {
    const out = productExtrasLd({
      model_number: 'M1',
      manufacturer_name: 'Acme',
      color: 'Red',
      material: 'Steel',
      country_of_origin: 'IN',
    })
    expect(out.model).toBe('M1')
    expect(out.manufacturer).toEqual({ '@type': 'Organization', name: 'Acme' })
    expect(out.color).toBe('Red')
    expect(out.material).toBe('Steel')
    expect(out.countryOfOrigin).toEqual({ '@type': 'Country', name: 'IN' })
  })

  it('omits additionalProperty when there is nothing', () => {
    expect(productExtrasLd({}).additionalProperty).toBeUndefined()
  })
})

describe('returnPolicyLd', () => {
  it('returns NotPermitted when category or brand forbids returns', () => {
    const out = returnPolicyLd({ categories: { return_allowed: false } })
    expect(out).toEqual({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'IN',
      returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
    })
    expect(returnPolicyLd({ brands: { return_allowed: false } })?.returnPolicyCategory).toMatch(/NotPermitted/)
  })

  it('uses the first positive window across product, brand, category', () => {
    const out = returnPolicyLd({ return_window_days: 0, brands: { return_window_days: 7 }, categories: { return_window_days: 14 } })
    expect(out?.returnPolicyCategory).toBe('https://schema.org/MerchantReturnFiniteReturnWindow')
    expect(out?.merchantReturnDays).toBe(7)
  })

  it('returns undefined when returns allowed but no window set', () => {
    expect(returnPolicyLd({})).toBeUndefined()
    expect(returnPolicyLd(null)).toBeUndefined()
  })
})
