import { describe, it, expect } from 'vitest'
import {
  buildProductSearchClause,
  buildProductSearchRank,
  buildSearchRank,
} from '@/lib/catalog/search'

describe('buildProductSearchClause', () => {
  it('returns a TRUE no-op for blank input', () => {
    expect(buildProductSearchClause('   ', 'name', 'sku', 'vec', 3)).toEqual({
      clause: 'TRUE',
      params: [],
      nextIdx: 3,
    })
  })

  it('returns TRUE when nothing word-like survives tokenisation', () => {
    const r = buildProductSearchClause('!!! @@@', 'name', 'sku', 'vec', 1)
    expect(r.clause).toBe('TRUE')
    expect(r.params).toEqual([])
    expect(r.nextIdx).toBe(1)
  })

  it('builds sku + fts + name + per-word + phrase clauses with sequential placeholders', () => {
    const r = buildProductSearchClause('bolt m8', 'name', 'sku', 'vec', 1)
    expect(r.clause).toContain('sku ILIKE $1')
    expect(r.clause).toContain("regexp_replace(lower(sku), '[^a-z0-9]', '', 'g') LIKE $2")
    expect(r.clause).toContain("vec @@ to_tsquery('english', $3)")
    expect(r.clause).toContain('name ILIKE $4')
    expect(r.clause).toContain("(name ILIKE $5 OR vec @@ to_tsquery('english', $6) OR sku ILIKE $7 OR word_similarity($8::text, name) > 0.5)")
    expect(r.clause).toContain('(name ILIKE $9 OR sku ILIKE $10)')
    expect(r.clause).toContain('similarity(name, $11::text) > 0.3')
    expect(r.clause.startsWith('(')).toBe(true)
    expect(r.params).toEqual([
      '%bolt m8%', '%boltm8%', 'bolt:* & m8:*', '%bolt m8%',
      '%bolt%', 'bolt:*', '%bolt%', 'bolt', '%m8%', '%m8%', 'bolt m8',
    ])
    expect(r.nextIdx).toBe(12)
  })

  it('honours a non-1 startIdx', () => {
    const r = buildProductSearchClause('bolt', 'n', 's', 'v', 5)
    expect(r.clause).toContain("v @@ to_tsquery('english', $6)")
    expect(r.nextIdx).toBe(12)
  })
})

describe('buildProductSearchRank', () => {
  it('returns a zero rank for blank input', () => {
    expect(buildProductSearchRank('  ', 'name', 'vec', 1)).toEqual({ rank: '0', params: [], nextIdx: 1 })
  })

  it('assembles tiered rank with name/stem/word/substring/fts/sim params', () => {
    const r = buildProductSearchRank('bolt m8', 'name', 'vec', 1)
    expect(r.params).toEqual(['bolt m8', 'bolt m8%', 'bolt m8', '\\mbolt', '\\mm8', '%bolt m8%', 'bolt:* & m8:*', 'bolt m8'])
    expect(r.rank).toContain('lower(name) = $1')
    expect(r.rank).toContain('name ILIKE $2')
    expect(r.rank).toContain("plainto_tsquery('english', $3)")
    expect(r.rank).toContain('name ~* $4')
    expect(r.rank).toContain('name ~* $5')
    expect(r.rank).toContain('name ILIKE $6')
    expect(r.rank).toContain("to_tsquery('english', $7)")
    expect(r.rank).toContain('word_similarity($8::text, name)')
    expect(r.nextIdx).toBe(9)
  })

  it('uses the full word-miss tier and empty tsq fallback when there are no words', () => {
    // punctuation-only: searchWords() -> [], prefixTsQuery -> '' => "''"
    const r = buildProductSearchRank('!!!', 'name', 'vec', 1)
    expect(r.rank).toContain('+ 2')
    expect(r.params).toContain("''")
  })
})

describe('buildSearchRank', () => {
  it('escapes single quotes and builds the prefix/substring/fuzzy rank', () => {
    const rank = buildSearchRank("O'Brien", 'col')
    expect(rank).toContain("col ILIKE 'O''Brien%'")
    expect(rank).toContain("col ILIKE '%O''Brien%'")
    expect(rank).toContain("word_similarity('O''Brien', COALESCE(col,''))")
  })
})
