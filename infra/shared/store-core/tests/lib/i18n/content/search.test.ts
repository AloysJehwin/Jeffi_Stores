import { describe, it, expect } from 'vitest'
import { hasNonAsciiWord, translationMatchClause, unicodePrefixTsQuery, unicodeWords } from '@/lib/i18n/content/search'
import { buildProductSearchClause } from '@/lib/catalog/search'

describe('unicode search helpers', () => {
  it('keeps vowel signs of Indian scripts', () => {
    expect(unicodeWords('पेचकस सेट!')).toEqual(['पेचकस', 'सेट'])
    expect(unicodePrefixTsQuery('पेचकस सेट')).toBe('पेचकस:* & सेट:*')
    expect(unicodePrefixTsQuery('Drill 13mm')).toBe('drill:* & 13mm:*')
    expect(unicodePrefixTsQuery('!!!')).toBe('')
  })

  it('spots words the English path would drop', () => {
    expect(hasNonAsciiWord('पेचकस')).toBe(true)
    expect(hasNonAsciiWord('drill 13mm')).toBe(false)
  })
})

describe('translationMatchClause', () => {
  it('matches ids whose served translations hit the query', () => {
    const c = translationMatchClause('product', ['name'], 'p.id::text', 'पेचकस', 4)!
    expect(c.clause).toContain('p.id::text IN (SELECT ct.entity_id FROM content_translations ct')
    expect(c.clause).toContain("ct.status IN ('ready', 'stale')")
    expect(c.clause).toContain('$4')
    expect(c.clause).toContain('$6')
    expect(c.params).toEqual(['product', ['name'], 'पेचकस:*'])
    expect(c.nextIdx).toBe(7)
  })

  it('is null when there is nothing to match', () => {
    expect(translationMatchClause('product', ['name'], 'p.id::text', '...', 1)).toBeNull()
    expect(translationMatchClause('product', [], 'p.id::text', 'x', 1)).toBeNull()
  })
})

describe('buildProductSearchClause in other languages', () => {
  it('no longer matches everything for a query in an Indian script', () => {
    const sc = buildProductSearchClause('पेचकस', 'p.name', 'p.sku', 'p.search_vector', 1)
    expect(sc.clause).not.toBe('TRUE')
    expect(sc.clause).toContain('p.name ILIKE $2')
    expect(sc.params[1]).toBe('%पेचकस%')
  })

  it('adds the translation match when given the id column', () => {
    const sc = buildProductSearchClause('पेचकस', 'p.name', 'p.sku', 'p.search_vector', 1, { idCol: 'p.id::text' })
    expect(sc.clause).toContain('content_translations')
    expect(sc.params).toContain('पेचकस:*')
    expect(sc.nextIdx).toBe(sc.params.length + 1)
  })

  it('leaves English queries without the id column untranslated', () => {
    const sc = buildProductSearchClause('drill', 'p.name', 'p.sku', 'p.search_vector', 1)
    expect(sc.clause).not.toContain('content_translations')
    expect(sc.clause.startsWith('(p.sku ILIKE $1 OR')).toBe(true)
    expect(buildProductSearchClause('!!!', 'p.name', 'p.sku', 'p.search_vector', 1).clause).toBe('TRUE')
  })
})
