import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@jeffi/list-filters', () => ({
  prefixTsQuery: vi.fn(),
  buildSearchClause: vi.fn(),
  buildVectorSearchClause: vi.fn(),
  isCodeLike: (raw: string) => !/\s/.test(raw.trim()) && /\d/.test(raw),
}))

import { buildProductSearchClause } from '../src/lib/search.js'
import { prefixTsQuery } from '@jeffi/list-filters'

describe('buildProductSearchClause', () => {
  beforeEach(() => {
    vi.mocked(prefixTsQuery).mockReset()
  })

  it('returns TRUE for empty/whitespace raw without calling tsQuery', () => {
    const r = buildProductSearchClause('   ', 'name', 'sku', 'vec', 5)
    expect(r).toEqual({ clause: 'TRUE', params: [], nextIdx: 5 })
    expect(prefixTsQuery).not.toHaveBeenCalled()
  })

  it('returns TRUE when tsQuery yields null', () => {
    vi.mocked(prefixTsQuery).mockReturnValue(null as any)
    const r = buildProductSearchClause('!!!', 'name', 'sku', 'vec', 3)
    expect(r).toEqual({ clause: 'TRUE', params: [], nextIdx: 3 })
  })

  it('requires every word in the name or SKU, a stemmed prefix or a close word match', () => {
    vi.mocked(prefixTsQuery).mockReturnValue('widget:*' as any)
    const r = buildProductSearchClause('widget gadget', 'n', 's', 'v', 1)
    expect(r.params).toEqual([
      '%widget gadget%', 'widget:*', '%widget gadget%',
      '%widget%', '%widget%', 'widget:*', 'widget',
      '%gadget%', '%gadget%', 'widget:*', 'gadget',
      'widget gadget',
    ])
    expect(r.nextIdx).toBe(13)
    expect(r.clause).toBe(
      "(s ILIKE $1 OR v @@ to_tsquery('english', $2) OR n ILIKE $3 OR " +
        "((n ILIKE $4 OR s ILIKE $5 OR v @@ to_tsquery('english', $6) OR word_similarity($7::text, n) > 0.5) AND " +
        "(n ILIKE $8 OR s ILIKE $9 OR v @@ to_tsquery('english', $10) OR word_similarity($11::text, n) > 0.5)) OR " +
        "similarity(n, $12::text) > 0.3)"
    )
  })

  it('strips leading/trailing punctuation from search words', () => {
    vi.mocked(prefixTsQuery).mockReturnValue('q:*' as any)
    const r = buildProductSearchClause('(bolt!) #nut', 'n', 's', 'v', 1)
    // short words ("nut") get no stem or fuzzy alternative
    expect(r.params.slice(3, 9)).toEqual(['%bolt%', '%bolt%', 'q:*', 'bolt', '%nut%', '%nut%'])
  })

  it('honors a non-1 startIdx', () => {
    vi.mocked(prefixTsQuery).mockReturnValue('q:*' as any)
    const r = buildProductSearchClause('bolt', 'n', 's', 'v', 10)
    expect(r.params).toEqual(['%bolt%', 'q:*', '%bolt%', '%bolt%', '%bolt%', 'q:*', 'bolt'])
    expect(r.nextIdx).toBe(17)
    expect(r.clause).toContain('$10')
    expect(r.clause).toContain('$16')
  })

  it('matches a code-like query against SKUs ignoring separators, never fuzzily', () => {
    vi.mocked(prefixTsQuery).mockReturnValue('q:*' as any)
    const r = buildProductSearchClause('TVS-SHCS-12.9', 'n', 's', 'v', 1)
    expect(r.params).toEqual(['%TVS-SHCS-12.9%', '%tvsshcs129%', 'q:*', '%TVS-SHCS-12.9%'])
    expect(r.clause).toContain("regexp_replace(lower(s), '[^a-z0-9]', '', 'g') LIKE $2")
    expect(r.clause).not.toContain('similarity')
  })
})
