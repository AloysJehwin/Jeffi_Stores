import { describe, it, expect } from 'vitest'
import { CONTENT_ENTITY_NAMES, contentEntity, fieldOf, idColumnOf, isContentEntity, queuedFields } from '@/lib/i18n/content/registry'

describe('content registry', () => {
  it('registers products and categories', () => {
    expect(CONTENT_ENTITY_NAMES).toEqual(expect.arrayContaining(['product', 'category']))
    expect(isContentEntity('product')).toBe(true)
    expect(isContentEntity('brand')).toBe(false)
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

  it('describes a field or returns null', () => {
    expect(fieldOf('product', 'description')).toEqual({ policy: 'translate', kind: 'html' })
    expect(fieldOf('product', 'sku')).toBeNull()
    expect(fieldOf('product', 'constructor')).toBeNull()
  })
})
