import { describe, it, expect } from 'vitest'
import { SLUG_ENTITIES, termId, termIdSql, termMatchClause } from '@/lib/i18n/content/entities/catalog'

describe('termId', () => {
  it('folds case, underscores and runs of spaces', () => {
    expect(termId('Thread_Size')).toBe('thread size')
    expect(termId('  Stainless   Steel ')).toBe('stainless steel')
  })

  it('has a SQL twin', () => {
    expect(termIdSql('p.color')).toBe(`lower(btrim(regexp_replace(COALESCE(p.color, ''), '[_[:space:]]+', ' ', 'g')))`)
  })
})

describe('termMatchClause', () => {
  it('finds products by a translated attribute for a query in another script', () => {
    const c = termMatchClause('p.id::text', 'स्टील', 3)!
    expect(c.params).toEqual(['स्टील:*'])
    expect(c.nextIdx).toBe(4)
    expect(c.clause).toContain("ct.entity = 'catalog_term'")
    expect(c.clause).toContain("to_tsquery('simple', $3)")
    expect(c.clause).toContain('jsonb_each_text')
  })

  it('leaves Latin and empty queries to the source text', () => {
    expect(termMatchClause('p.id::text', 'steel', 1)).toBeNull()
    expect(termMatchClause('p.id::text', '  ', 1)).toBeNull()
  })
})

describe('SLUG_ENTITIES', () => {
  it('gives products and categories their own slugs; brands keep theirs', () => {
    expect([...SLUG_ENTITIES]).toEqual(['product', 'category'])
  })
})
