import { describe, it, expect } from 'vitest'
import { CONTENT_ENTITY_NAMES, contentEntity, fieldOf, idColumnOf, isContentEntity, queuedFields } from '@/lib/i18n/content/registry'

describe('content registry', () => {
  it('registers products and categories', () => {
    expect(CONTENT_ENTITY_NAMES.slice(0, 2)).toEqual(['product', 'category'])
    expect(isContentEntity('product')).toBe(true)
    expect(isContentEntity('brands')).toBe(false)
    expect(isContentEntity('toString')).toBe(false)
    expect(isContentEntity(null)).toBe(false)
  })

  it('maps each entity to its table, id column and admin scopes', () => {
    expect(contentEntity('product')).toMatchObject({ table: 'products', scopes: { read: 'products:read', write: 'products:write' } })
    expect(contentEntity('category')).toMatchObject({ table: 'categories', scopes: { read: 'categories:read', write: 'categories:write' } })
    expect(idColumnOf('product')).toBe('id')
  })

  it('queues only text fields, never prices, SKUs or codes', () => {
    const product = queuedFields('product')
    expect(product).toContain('name')
    expect(product).toContain('description')
    for (const f of ['sku', 'base_price', 'slug', 'hsn_code', 'stock_quantity']) expect(product).not.toContain(f)
    expect(queuedFields('category')).toContain('seo_content')
  })

  it('registers the catalog entities with their own scopes', () => {
    for (const e of ['brand', 'catalog_term', 'product_faq', 'category_faq', 'product_media', 'review']) expect(isContentEntity(e)).toBe(true)
    expect(contentEntity('brand')).toMatchObject({ table: 'brands', scopes: { read: 'brands:read', write: 'brands:write' } })
    expect(contentEntity('review')).toMatchObject({ table: 'product_reviews', perRowLanguage: true, scopes: { write: 'reviews:write' } })
    expect(fieldOf('brand', 'name')).toEqual({ policy: 'keep', kind: 'short' })
    expect(queuedFields('brand')).not.toContain('name')
    expect(queuedFields('brand')).toContain('tagline')
  })

  it('translates product lists line by line', () => {
    expect(fieldOf('product', 'ai_features')).toEqual({ policy: 'translate', kind: 'lines' })
  })

  it('describes a field or returns null', () => {
    expect(fieldOf('product', 'description')).toEqual({ policy: 'translate', kind: 'html' })
    expect(fieldOf('product', 'sku')).toBeNull()
    expect(fieldOf('product', 'constructor')).toBeNull()
  })
})
