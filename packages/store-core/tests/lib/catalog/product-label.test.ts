import { describe, it, expect } from 'vitest'
import { productLabel, variantLabel, hasVariantGrain, grainsOnce, lineSku } from '@/lib/catalog/product-label'

describe('lineSku', () => {
  it("is the size's, the option's, the one saved with the line, then the product's", () => {
    const line = { sub_variant: { sku: 'KB-250-G' }, variant: { sku: 'KB-250' }, product_sku: 'SAVED', products: { sku: 'KB' } }
    expect(lineSku(line)).toBe('KB-250-G')
    expect(lineSku({ ...line, sub_variant: { sku: null } })).toBe('KB-250')
    expect(lineSku({ ...line, sub_variant: null, variant: null })).toBe('SAVED')
    // Lines made from quotations were saved without one.
    expect(lineSku({ product_sku: '', products: { sku: 'KB' } })).toBe('KB')
    expect(lineSku({ product_sku: '' })).toBeNull()
  })
})

describe('productLabel', () => {
  it('joins all three grains with the default separator', () => {
    expect(productLabel({ product_name: 'Wire', variant_name: 'Red', sub_variant_name: '10mm' })).toBe('Wire / Red / 10mm')
  })

  it('omits absent grains, no dangling separator', () => {
    expect(productLabel({ product_name: 'Wire', variant_name: null, sub_variant_name: '10mm' })).toBe('Wire / 10mm')
    expect(productLabel({ product_name: 'Wire' })).toBe('Wire')
  })

  it('trims whitespace and drops blank parts', () => {
    expect(productLabel({ product_name: '  Wire ', variant_name: '   ', sub_variant_name: 'X' })).toBe('Wire / X')
  })

  it('honours a custom separator', () => {
    expect(productLabel({ product_name: 'A', variant_name: 'B' }, ' - ')).toBe('A - B')
  })

  it('is empty when nothing is set', () => {
    expect(productLabel({})).toBe('')
  })

  it('names an option once when the saved name ends with it', () => {
    expect(productLabel({ product_name: 'Coffee — 250 g', variant_name: '250 g' }, ' — ')).toBe('Coffee — 250 g')
    expect(productLabel({ product_name: 'Wire - Red', variant_name: 'Red', sub_variant_name: '10mm' })).toBe('Wire - Red / 10mm')
  })
})

describe('variantLabel', () => {
  it('joins only variant and sub-variant', () => {
    expect(variantLabel({ product_name: 'Wire', variant_name: 'Red', sub_variant_name: '10mm' })).toBe('Red / 10mm')
  })

  it('is empty when only the product name is present', () => {
    expect(variantLabel({ product_name: 'Wire' })).toBe('')
  })

  it('is empty when the saved name holds the option already', () => {
    expect(variantLabel({ product_name: 'Wire - Red - 10mm', variant_name: 'Red / 10mm' })).toBe('')
  })
})

describe('hasVariantGrain', () => {
  it('is true when a grain below the product exists', () => {
    expect(hasVariantGrain({ product_name: 'Wire', variant_name: 'Red' })).toBe(true)
    expect(hasVariantGrain({ product_name: 'Wire — Red', variant_name: 'Red' })).toBe(true)
  })

  it('is false when only the product name is set', () => {
    expect(hasVariantGrain({ product_name: 'Wire' })).toBe(false)
    expect(hasVariantGrain({})).toBe(false)
  })
})

describe('grainsOnce', () => {
  it('leaves out an option the saved name holds already, so the label names it once', () => {
    const line = { product_name: 'Kaffeebohnen Hausmischung — 250 g', variant_name: '250 g', sub_variant_name: null }
    expect(productLabel(grainsOnce(line))).toBe('Kaffeebohnen Hausmischung — 250 g')
    expect(productLabel(grainsOnce({ product_name: 'Mug / Blue (Large)', variant_name: 'Blue', sub_variant_name: 'Large' }))).toBe('Mug / Blue (Large)')
    expect(productLabel(grainsOnce({ product_name: 'Mug — Blue', variant_name: 'Blue', sub_variant_name: 'Large' }))).toBe('Mug — Blue / Large')
  })

  it('keeps options the name does not hold, and the line itself when nothing changes', () => {
    const line = { product_name: 'Bluebird Mug', variant_name: 'Blue', sub_variant_name: null }
    expect(grainsOnce(line)).toBe(line)
    expect(productLabel(grainsOnce({ product_name: 'Wire', variant_name: 'Red', sub_variant_name: '10mm' }))).toBe('Wire / Red / 10mm')
  })
})
