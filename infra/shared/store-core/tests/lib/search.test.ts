import { describe, it, expect } from 'vitest'
import {
  buildProductSearchClause,
  buildProductSearchRank,
  buildVectorSearchClause,
  buildSearchClause,
  buildSearchRank,
} from '@/lib/catalog/search'

// ---------------------------------------------------------------------------
// buildProductSearchClause
// ---------------------------------------------------------------------------

describe('buildProductSearchClause', () => {
  const NAME = 'p.name'
  const SKU = 'p.sku'
  const VEC = 'p.search_vector'

  it('returns TRUE for empty string', () => {
    const result = buildProductSearchClause('', NAME, SKU, VEC, 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('returns TRUE for whitespace-only string', () => {
    const result = buildProductSearchClause('   ', NAME, SKU, VEC, 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('returns TRUE for special-char-only input (tsQuery strips to empty)', () => {
    // '!!!' → tsQuery strips all non-word chars per word, filters empties → '' (falsy).
    // buildProductSearchClause early-returns TRUE when tsq is empty.
    const result = buildProductSearchClause('!!!', NAME, SKU, VEC, 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('single word: SKU substring, prefix FTS, name substring and a per-word group with typo tolerance', () => {
    const result = buildProductSearchClause('  bolt  ', NAME, SKU, VEC, 1)
    expect(result.params).toEqual(['%bolt%', 'bolt:*', '%bolt%', '%bolt%', 'bolt:*', '%bolt%', 'bolt'])
    expect(result.nextIdx).toBe(8)
    expect(result.clause).toContain(`${SKU} ILIKE $1`)
    expect(result.clause).toContain(`${VEC} @@ to_tsquery('english', $2)`)
    expect(result.clause).toContain(`${NAME} ILIKE $3`)
    expect(result.clause).toContain(
      `(${NAME} ILIKE $4 OR ${VEC} @@ to_tsquery('english', $5) OR ${SKU} ILIKE $6 OR word_similarity($7::text, ${NAME}) > 0.5)`
    )
  })

  it('builds clause at a custom startIdx', () => {
    const result = buildProductSearchClause('bolt', NAME, SKU, VEC, 5)
    expect(result.nextIdx).toBe(12)
    expect(result.clause).toContain(`${SKU} ILIKE $5`)
    expect(result.clause).toContain('word_similarity($11::text')
  })

  it('every word has to match; short words only by substring; a phrase similarity backs up typos', () => {
    const result = buildProductSearchClause('hex bolt', NAME, SKU, VEC, 1)
    expect(result.params[1]).toBe('hex:* & bolt:*')
    expect(result.clause).toContain(`(${NAME} ILIKE $4 OR ${SKU} ILIKE $5) AND (${NAME} ILIKE $6`)
    expect(result.clause).toContain(`similarity(${NAME}, $10::text) > 0.3`)
    expect(result.nextIdx).toBe(11)
  })

  it('a code-like token matches as a code: SKU substring, separators ignored, never fuzzily', () => {
    const result = buildProductSearchClause('TVS-SHCS-12.9', NAME, SKU, VEC, 1)
    expect(result.params).toContain('%TVS-SHCS-12.9%')
    expect(result.params).toContain('%tvsshcs129%')
    expect(result.clause).toContain(`regexp_replace(lower(${SKU}), '[^a-z0-9]', '', 'g') LIKE $2`)
    expect(result.clause).not.toContain('similarity')
    expect(result.clause).not.toContain(' AND ')
  })

  it('field limits the match to names or SKUs; variantSkusOf adds the variant SKUs', () => {
    const bySku = buildProductSearchClause('bolt', NAME, SKU, VEC, 1, { field: 'sku', variantSkusOf: 'p.id' })
    expect(bySku.clause).not.toContain(NAME)
    expect(bySku.clause).toContain('FROM product_variants sv WHERE sv.product_id = p.id')
    const byName = buildProductSearchClause('bolt', NAME, SKU, VEC, 1, { field: 'name' })
    expect(byName.clause).not.toContain(SKU)
  })
})

// ---------------------------------------------------------------------------
// buildProductSearchRank
// ---------------------------------------------------------------------------

describe('buildProductSearchRank', () => {
  const NAME = 'p.name'
  const VEC = 'p.search_vector'

  it('returns zero rank for empty string', () => {
    const result = buildProductSearchRank('', NAME, VEC, 1)
    expect(result).toEqual({ rank: '0', params: [], nextIdx: 1 })
  })

  it('returns zero rank for whitespace-only string', () => {
    const result = buildProductSearchRank('   ', NAME, VEC, 1)
    expect(result).toEqual({ rank: '0', params: [], nextIdx: 1 })
  })

  it('builds rank for single word at startIdx=1', () => {
    const result = buildProductSearchRank('bolt', NAME, VEC, 1)
    expect(result.params).toEqual(['bolt', 'bolt%', 'bolt', '\\mbolt', '%bolt%', 'bolt:*', 'bolt'])
    expect(result.nextIdx).toBe(8)
    expect(result.rank).toContain(`lower(${NAME}) = $1 THEN -10`)
    expect(result.rank).toContain(`${NAME} ILIKE $2 THEN -6`)
    expect(result.rank).toContain(`${VEC} @@ plainto_tsquery('english', $3)`)
    expect(result.rank).toContain(`${NAME} ~* $4`)
    expect(result.rank).toContain(`${NAME} ILIKE $5`)
    expect(result.rank).toContain(`${VEC}, to_tsquery('english', $6)`)
    expect(result.rank).toContain(`word_similarity($7::text, ${NAME})`)
  })

  it('builds rank at a custom startIdx', () => {
    const result = buildProductSearchRank('nut', NAME, VEC, 7)
    expect(result.nextIdx).toBe(14)
    expect(result.rank).toContain('$7')
    expect(result.rank).toContain('$13')
  })

  it('uses empty-tsq fallback for special-char-only input (tsq strips to "")', () => {
    const result = buildProductSearchRank('!!!', NAME, VEC, 1)
    expect(result.params[4]).toBe("''")
    expect(result.rank).toContain('+ 2')
  })

  it('multi-word input: a word-start test per word, as the share of words that miss', () => {
    const result = buildProductSearchRank('hex 12.9', NAME, VEC, 1)
    expect(result.params[3]).toBe('\\mhex')
    expect(result.params[4]).toBe('\\m12\\.9')
    expect(result.params[6]).toBe('hex:* & 129:*')
    expect(result.rank).toContain('* 2 / 2')
    expect(result.nextIdx).toBe(9)
  })

  it('with skuCol, an exact SKU beats a SKU prefix beats a SKU substring', () => {
    const result = buildProductSearchRank('  M16-50 ', NAME, VEC, 1, 'p.sku')
    expect(result.params.slice(0, 3)).toEqual(['m16-50', 'M16-50%', '%M16-50%'])
    expect(result.rank).toContain('lower(p.sku) = $1 THEN -40')
    expect(result.rank).toContain('p.sku ILIKE $2 THEN -30')
    expect(result.rank).toContain('p.sku ILIKE $3 THEN -20')
  })
})

// ---------------------------------------------------------------------------
// buildVectorSearchClause
// ---------------------------------------------------------------------------

describe('buildVectorSearchClause', () => {
  const VEC = 'c.search_vector'

  it('returns TRUE for empty string', () => {
    const result = buildVectorSearchClause('', VEC, ['c.name'], [], 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('returns TRUE for whitespace-only string', () => {
    const result = buildVectorSearchClause('   ', VEC, [], [], 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('builds clause with tsq only (no trgmCols, no exactCols)', () => {
    const result = buildVectorSearchClause('bolt', VEC, [], [], 1)
    expect(result.nextIdx).toBe(2)
    expect(result.params).toEqual(['bolt:*'])
    expect(result.clause).toContain(`${VEC} @@ to_tsquery('simple', $1)`)
  })

  it('uses english ftsConfig when specified', () => {
    const result = buildVectorSearchClause('bolt', VEC, [], [], 1, 'english')
    expect(result.clause).toContain(`to_tsquery('english', $1)`)
  })

  it('builds clause with one trgmCol', () => {
    const result = buildVectorSearchClause('bolt', VEC, ['c.name'], [], 1)
    expect(result.nextIdx).toBe(3)
    expect(result.params).toEqual(['bolt:*', 'bolt'])
    expect(result.clause).toContain(`similarity(c.name, $2::text) > 0.3`)
  })

  it('builds clause with multiple trgmCols', () => {
    const result = buildVectorSearchClause('hex', VEC, ['c.name', 'c.slug'], [], 1)
    expect(result.nextIdx).toBe(4)
    expect(result.params).toEqual(['hex:*', 'hex', 'hex'])
    expect(result.clause).toContain('similarity(c.name, $2::text) > 0.3')
    expect(result.clause).toContain('similarity(c.slug, $3::text) > 0.3')
  })

  it('builds clause with one exactCol', () => {
    const result = buildVectorSearchClause('bolt', VEC, [], ['c.code'], 1)
    expect(result.nextIdx).toBe(3)
    expect(result.params).toEqual(['bolt:*', '%bolt%'])
    expect(result.clause).toContain(`c.code ILIKE $2`)
  })

  it('builds clause with multiple exactCols', () => {
    const result = buildVectorSearchClause('hex', VEC, [], ['c.code', 'c.barcode'], 1)
    expect(result.nextIdx).toBe(4)
    expect(result.params).toEqual(['hex:*', '%hex%', '%hex%'])
    expect(result.clause).toContain('c.code ILIKE $2')
    expect(result.clause).toContain('c.barcode ILIKE $3')
  })

  it('builds clause combining trgmCols and exactCols', () => {
    const result = buildVectorSearchClause('nut', VEC, ['c.name'], ['c.code'], 1)
    expect(result.nextIdx).toBe(4)
    expect(result.params).toEqual(['nut:*', 'nut', '%nut%'])
    expect(result.clause).toContain(`${VEC} @@ to_tsquery('simple', $1)`)
    expect(result.clause).toContain('similarity(c.name, $2::text) > 0.3')
    expect(result.clause).toContain('c.code ILIKE $3')
  })

  it('respects custom startIdx', () => {
    const result = buildVectorSearchClause('bolt', VEC, ['c.name'], [], 5)
    expect(result.nextIdx).toBe(7)
    expect(result.clause).toContain('$5')
    expect(result.clause).toContain('$6')
  })

  it('builds vector clause for special-char-only input (tsq strips to empty, skipped)', () => {
    // '!!!' → tsq = '' (falsy), so the vector part is NOT added; no other cols → TRUE
    const result = buildVectorSearchClause('!!!', VEC, [], [], 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('builds all parts for special-char-only input with trgm/exact cols', () => {
    const result = buildVectorSearchClause('!!!', VEC, ['c.name'], ['c.code'], 1)
    // tsq='' (skipped), trgm param='!!!', exact param='%!!!%'
    expect(result.params).toEqual(['!!!', '%!!!%'])
    expect(result.nextIdx).toBe(3)
    expect(result.clause).not.toContain('to_tsquery')
    expect(result.clause).toContain('similarity(c.name, $1::text) > 0.3')
    expect(result.clause).toContain('c.code ILIKE $2')
  })
})

// ---------------------------------------------------------------------------
// buildSearchClause
// ---------------------------------------------------------------------------

describe('buildSearchClause', () => {
  it('returns TRUE for empty string', () => {
    const result = buildSearchClause('', ['p.name'])
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('returns TRUE for whitespace-only string', () => {
    const result = buildSearchClause('   ', ['p.name'])
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('with no columns only the word params are bound', () => {
    const result = buildSearchClause('bolt', [])
    expect(result.params).toEqual(['%bolt%', 'bolt'])
    expect(result.nextIdx).toBe(3)
  })

  it('builds clause for single word, single column at default startIdx', () => {
    const result = buildSearchClause('bolt', ['p.name'])
    expect(result.nextIdx).toBe(3)
    // params: ['%bolt%', 'bolt'] — one ILIKE param + one per-word trgm param
    expect(result.params).toEqual(['%bolt%', 'bolt'])
    expect(result.clause).toContain('p.name ILIKE $1')
    expect(result.clause).toContain("word_similarity($2::text, COALESCE(p.name,'')) > 0.5")
  })

  it('builds clause for single word, multiple columns', () => {
    const result = buildSearchClause('bolt', ['p.name', 'p.sku'])
    expect(result.nextIdx).toBe(3)
    expect(result.params).toEqual(['%bolt%', 'bolt'])
    expect(result.clause).toContain('p.name ILIKE $1')
    expect(result.clause).toContain('p.sku ILIKE $1')
    expect(result.clause).toContain("word_similarity($2::text, COALESCE(p.name,'')) > 0.5")
    expect(result.clause).toContain("word_similarity($2::text, COALESCE(p.sku,'')) > 0.5")
  })

  it('builds clause for multi-word input (every word has to match; short words skip the fuzzy match)', () => {
    const result = buildSearchClause('hex bolt', ['p.name'])
    expect(result.nextIdx).toBe(4)
    expect(result.params).toEqual(['%hex%', '%bolt%', 'bolt'])
    expect(result.clause).toBe("((p.name ILIKE $1) AND (p.name ILIKE $2 OR word_similarity($3::text, COALESCE(p.name,'')) > 0.5))")
  })

  it('respects custom startIdx', () => {
    const result = buildSearchClause('bolt', ['p.name'], 5)
    expect(result.nextIdx).toBe(7)
    expect(result.clause).toContain('$5')
    expect(result.clause).toContain('$6')
  })

  it('multi-word, multi-column: each word may match a different column', () => {
    const result = buildSearchClause('hex bolt', ['p.name', 'p.sku'])
    expect(result.params).toEqual(['%hex%', '%bolt%', 'bolt'])
    expect(result.clause).toContain('(p.name ILIKE $1 OR p.sku ILIKE $1) AND (p.name ILIKE $2 OR p.sku ILIKE $2 OR')
    expect(result.nextIdx).toBe(4)
  })

  it('trgm params share the same index across all columns', () => {
    const result = buildSearchClause('bolt', ['p.name', 'p.sku', 'p.barcode'])
    expect(result.params).toEqual(['%bolt%', 'bolt'])
    expect(result.clause).toContain("word_similarity($2::text, COALESCE(p.name,'')) > 0.5")
    expect(result.clause).toContain("word_similarity($2::text, COALESCE(p.sku,'')) > 0.5")
    expect(result.clause).toContain("word_similarity($2::text, COALESCE(p.barcode,'')) > 0.5")
  })
})

// ---------------------------------------------------------------------------
// buildSearchRank
// ---------------------------------------------------------------------------

describe('buildSearchRank', () => {
  it('returns a CASE expression string', () => {
    const result = buildSearchRank('bolt', 'p.name')
    expect(result).toContain('CASE')
    expect(result).toContain('THEN 0')
    expect(result).toContain('THEN 1')
    expect(result).toContain('ELSE 2')
    expect(result).toContain('END')
  })

  it('embeds starts-with match at rank 0', () => {
    const result = buildSearchRank('bolt', 'p.name')
    expect(result).toContain(`p.name ILIKE 'bolt%'`)
  })

  it('embeds contains match at rank 1', () => {
    const result = buildSearchRank('bolt', 'p.name')
    expect(result).toContain(`p.name ILIKE '%bolt%'`)
  })

  it('trims whitespace from raw', () => {
    const result = buildSearchRank('  bolt  ', 'p.name')
    expect(result).toContain(`p.name ILIKE 'bolt%'`)
    expect(result).not.toContain(`p.name ILIKE '  bolt  %'`)
  })

  it('escapes single quotes in raw', () => {
    const result = buildSearchRank("bolt's", 'p.name')
    expect(result).toContain(`ILIKE 'bolt''s%'`)
    expect(result).toContain(`ILIKE '%bolt''s%'`)
  })

  it('handles multiple single quotes', () => {
    const result = buildSearchRank("o'neil's", 'p.name')
    expect(result).toContain(`ILIKE 'o''neil''s%'`)
  })

  it('works with empty raw (after trim)', () => {
    const result = buildSearchRank('', 'p.name')
    expect(result).toContain(`p.name ILIKE '%'`)
  })

  it('uses the given primaryColumn', () => {
    const result = buildSearchRank('bolt', 'c.title')
    expect(result).toContain('c.title ILIKE')
    expect(result).not.toContain('p.name')
  })
})

// ---------------------------------------------------------------------------
// buildProductSearchRank — empty tsq fallback ("''")
// ---------------------------------------------------------------------------

describe('buildProductSearchRank – empty tsq fallback', () => {
  const NAME = 'p.name'
  const VEC = 'p.search_vector'

  it('uses "\'\'" as tsq when a word strips to empty (pure punctuation word)', () => {
    // '!!!' → tsQuery strips all non-word chars per word then filters empties → ''
    // (falsy), so the `tsq || "''"` fallback fires and params[4] === "''".
    const result = buildProductSearchRank('!!!', NAME, VEC, 1)
    expect(result.params[4]).toBe("''")
    expect(result.nextIdx).toBe(7)
  })

  it('rank uses "\'\'" when tsq resolves to empty (simulated by passing empty after trim)', () => {
    // buildProductSearchRank trims q; if q becomes '' the early return fires
    const result = buildProductSearchRank('   ', NAME, VEC, 3)
    expect(result).toEqual({ rank: '0', params: [], nextIdx: 3 })
  })
})

// ---------------------------------------------------------------------------
// buildVectorSearchClause — no tsq (all words stripped, parts array still built)
// ---------------------------------------------------------------------------

describe('buildVectorSearchClause – tsq falsy path', () => {
  const VEC = 'c.search_vector'

  it('omits tsq part but still adds trgm parts when tsq is empty', () => {
    // '!!!' → tsQuery strips per-word non-word chars, filters empties → '' (falsy),
    // so the `if (tsq)` vector branch is skipped and only the trgm part is built.
    const result = buildVectorSearchClause('!!!', VEC, ['c.name'], [], 1)
    expect(result.clause).not.toContain('to_tsquery')
    expect(result.clause).toContain('similarity(c.name, $1::text) > 0.3')
    expect(result.params[0]).toBe('!!!')
  })

  it('clause is TRUE when input is whitespace-only (no parts built)', () => {
    const result = buildVectorSearchClause('   ', VEC, ['c.name'], ['c.code'], 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('builds only trgm and exact parts when no vectorCol tsq (empty string input early exit)', () => {
    const result = buildVectorSearchClause('', VEC, ['c.name'], ['c.code'], 1)
    expect(result).toEqual({ clause: 'TRUE', params: [], nextIdx: 1 })
  })

  it('builds clause with only exactCols and no trgmCols', () => {
    const result = buildVectorSearchClause('nut', VEC, [], ['c.code', 'c.slug'], 2)
    expect(result.nextIdx).toBe(5)
    expect(result.params).toEqual(['nut:*', '%nut%', '%nut%'])
    expect(result.clause).toContain('c.code ILIKE $3')
    expect(result.clause).toContain('c.slug ILIKE $4')
  })

  it('builds clause with no vectorCol match (empty trgmCols and exactCols only)', () => {
    // Verify clause is wrapped in parens when parts > 0
    const result = buildVectorSearchClause('hex', VEC, [], ['c.barcode'], 1)
    expect(result.clause.startsWith('(')).toBe(true)
    expect(result.clause.endsWith(')')).toBe(true)
  })
})
