import { describe, it, expect } from 'vitest'
import { CONTENT_ENTITY_NAMES, contentEntity, contextFor, fieldOf, hasDynamicFields, idColumnOf, isContentEntity, queuedFields } from '@/lib/i18n/content/registry'
import { countryLocale } from '@/lib/ai/prompt-locale'

describe('content registry', () => {
  it('registers products, categories and site content', () => {
    expect(CONTENT_ENTITY_NAMES.slice(0, 2)).toEqual(['product', 'category'])
    expect(CONTENT_ENTITY_NAMES).toEqual(expect.arrayContaining(['product', 'category', 'site_page', 'homepage_section', 'hero_slide', 'store_text', 'store_policy', 'coupon', 'offer', 'payment_offer', 'campaign', 'broadcast']))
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

  it("names the store's country to the AI abroad, and keeps India's lines as written", () => {
    for (const name of CONTENT_ENTITY_NAMES) {
      expect(contextFor(name, countryLocale('IN')), name).toBe(contentEntity(name).context)
      expect(contextFor(name, countryLocale('DE')), name).toContain('an online store in Germany')
      expect(contextFor(name, countryLocale('DE')), name).not.toMatch(/India|GST/)
    }
    expect(contextFor('store_policy', countryLocale('IN'))).toContain('address, GSTIN, emails')
    expect(contextFor('store_policy', countryLocale('DE'))).toContain('address, tax ID, emails')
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

  it('guards site content with the settings scopes', () => {
    for (const name of ['site_page', 'homepage_section', 'hero_slide', 'store_text', 'store_policy'] as const) {
      expect(contentEntity(name).scopes).toEqual({ read: 'settings:read', write: 'settings:write' })
    }
    expect(idColumnOf('store_text')).toBe('key')
    expect(idColumnOf('store_policy')).toBe('key')
  })

  it('resolves the path keys of site content', () => {
    expect(hasDynamicFields('site_page')).toBe(true)
    expect(hasDynamicFields('hero_slide')).toBe(false)
    expect(fieldOf('site_page', 'b.hero1.title')).toEqual({ policy: 'translate', kind: 'long' })
    expect(fieldOf('site_page', 'b.code1~r.0')).toEqual({ policy: 'translate', kind: 'html' })
    expect(fieldOf('site_page', '#~r0123456789abcdef01234567')).toEqual({ policy: 'translate', kind: 'html' })
    expect(fieldOf('site_page', '#0123456789abcdef01234567')).toEqual({ policy: 'translate', kind: 'long' })
    expect(fieldOf('site_page', 'seo.title')).toBeNull()
    expect(fieldOf('site_page', 'b.x y')).toBeNull()
    expect(fieldOf('site_page', `b.${'x'.repeat(60)}`)).toBeNull()
    expect(fieldOf('homepage_section', 'title')).toEqual({ policy: 'translate', kind: 'short' })
    expect(fieldOf('homepage_section', 'config.tabs.0.label')).toEqual({ policy: 'translate', kind: 'long' })
    expect(fieldOf('homepage_section', 'display_order')).toBeNull()
    expect(fieldOf('store_text', 'stats.2.label')).toEqual({ policy: 'translate', kind: 'long' })
    expect(fieldOf('store_text', 'stats.2.value')).toBeNull()
    expect(fieldOf('store_policy', 's.3.body.1')).toEqual({ policy: 'translate', kind: 'long' })
    expect(fieldOf('store_policy', 'last_updated')).toBeNull()
  })

  it('lists the fixed records of site content through their source', () => {
    expect(typeof contentEntity('store_text').source?.all).toBe('function')
    expect(typeof contentEntity('store_policy').source?.all).toBe('function')
    expect(contentEntity('site_page').source?.all).toBeUndefined()
    expect(queuedFields('hero_slide')).toEqual(['title', 'subtitle', 'badge_text', 'cta_label'])
  })
})
