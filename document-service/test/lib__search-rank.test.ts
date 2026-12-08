import { describe, it, expect, vi } from 'vitest'

// tsQuery is prefixTsQuery from @jeffi/list-filters; the rest are re-exported untouched.
vi.mock('@jeffi/list-filters', () => ({
  prefixTsQuery: vi.fn((q: string) => (q.trim() ? `${q.trim().replace(/\s+/g, ':* & ')}:*` : '')),
  buildSearchClause: vi.fn(),
  buildVectorSearchClause: vi.fn(),
}))

import { buildProductSearchRank, buildSearchRank } from '../src/lib/search.js'

describe('buildProductSearchRank', () => {
  it('returns a zero rank with no params for an empty query', () => {
    const r = buildProductSearchRank('   ', 'name', 'search_vector', 5)
    expect(r).toEqual({ rank: '0', params: [], nextIdx: 5 })
  })

  it('builds the tiered rank and ordered params for a single word', () => {
    const r = buildProductSearchRank('lightning', 'p.name', 'p.sv', 1)
    // name exact, name prefix, stem, per-word \m boundary, substring, tsq, sim
    expect(r.params).toEqual(['lightning', 'lightning%', 'lightning', '\\mlightning', '%lightning%', 'lightning:*', 'lightning'])
    expect(r.nextIdx).toBe(8)
    expect(r.rank).toContain('lower(p.name) = $1')
    expect(r.rank).toContain('p.name ILIKE $2')
    expect(r.rank).toContain("plainto_tsquery('english', $3)")
    expect(r.rank).toContain('p.name ~* $4')
    expect(r.rank).toContain('p.name ILIKE $5')
    expect(r.rank).toContain('ts_rank_cd(p.sv, to_tsquery')
    expect(r.rank).toContain('word_similarity($7::text, p.name)')
  })

  it('emits one word-boundary param per query word and advances nextIdx', () => {
    const r = buildProductSearchRank('red wire', 'name', 'sv', 10)
    expect(r.params).toEqual(['red wire', 'red wire%', 'red wire', '\\mred', '\\mwire', '%red wire%', 'red:* & wire:*', 'red wire'])
    expect(r.nextIdx).toBe(18)
    expect(r.rank).toContain('* 2 / 2')
  })

  it('puts an exact SKU, then a SKU prefix, then a SKU substring ahead of name matches', () => {
    const r = buildProductSearchRank('M16', 'name', 'sv', 1, 'sku')
    expect(r.params.slice(0, 3)).toEqual(['m16', 'M16%', '%M16%'])
    expect(r.rank).toContain('lower(sku) = $1 THEN -40')
    expect(r.rank).toContain('sku ILIKE $2 THEN -30')
  })

  it("passes a safe tsq fallback when prefixTsQuery yields nothing", async () => {
    const lf = await import('@jeffi/list-filters')
    vi.mocked(lf.prefixTsQuery).mockReturnValueOnce('' as any)
    const r = buildProductSearchRank('stopword', 'name', 'sv', 1)
    // tsq empty → "''" fallback param supplied to to_tsquery
    expect(r.params).toContain("''")
  })
})

describe('buildSearchRank', () => {
  it('escapes single quotes and orders prefix over substring over miss', () => {
    const rank = buildSearchRank("o'brien", 'col')
    expect(rank).toContain("col ILIKE 'o''brien%'") // doubled quote
    expect(rank).toContain("col ILIKE '%o''brien%'")
    expect(rank).toContain("word_similarity('o''brien', COALESCE(col,'')))")
    expect(rank).toContain('THEN 0')
    expect(rank).toContain('ELSE 2')
  })

  it('trims the raw input', () => {
    const rank = buildSearchRank('  hi  ', 'c')
    expect(rank).toContain("c ILIKE 'hi%'")
  })
})
