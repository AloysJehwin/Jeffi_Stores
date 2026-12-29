import { prefixTsQuery as tsQuery, isCodeLike, type SearchClause } from '@jeffi/list-filters'
import { hasNonAsciiWord, translationMatchClause } from '@/lib/i18n/content/search'
import { termMatchClause } from '@/lib/i18n/content/entities/catalog'

export type { SearchClause }
// Shared with document-service; the substring part escapes LIKE wildcards.
export { buildSearchClause, buildVectorSearchClause } from '@jeffi/list-filters'

// pg_trgm word_similarity a query word needs to count as a typo of a name word. Calibrated on the live
// catalogue: "screwdrivr"→Screwdriver and "grindr"→Grinder score 0.7-0.82, unrelated words stay well below.
const WORD_SIM_THRESHOLD = 0.5
// Whole-query trigram similarity, for a typo the per-word match misses ("sokcet head cap screw").
// 0.12 let in a third of the catalogue for any SKU-like query.
const PHRASE_SIM_THRESHOLD = 0.3

const TRANSLATED_SEARCH_FIELDS = ['name', 'short_description']

const escapeLike = (s: string) => s.replace(/[\\%_]/g, c => `\\${c}`)
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const normalizeCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

// One token with a digit ("TVS-SHCS-12.9-M16-16-50", "M16") is matched as a code, never fuzzily against names.
export { isCodeLike }

/** 'name' or 'sku' limits a search to that field (the line-item picker's modes); unset searches both. */
export type SearchField = 'name' | 'sku'

function searchWords(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .map(w => w.replace(/^[^\w]+|[^\w]+$/g, ''))
    .filter(Boolean)
}

/**
 * `idCol` (the product id as text, e.g. 'p.id::text') also matches the product's names in the store's other languages,
 * and its material, finish, colour and spec values by their translations.
 */
export function buildProductSearchClause(
  raw: string,
  nameCol: string,
  skuCol: string,
  vectorCol: string,
  startIdx: number,
  opts: { idCol?: string; field?: SearchField; variantSkusOf?: string } = {}
): SearchClause {
  const q = raw.trim()
  if (!q) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const tsq = tsQuery(q)
  // The English path keeps ASCII words only; a query in an Indian script searches by substring and translations.
  const nonAscii = hasNonAsciiWord(q)
  if (!tsq && !nonAscii) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const params: unknown[] = []
  let i = startIdx
  const bind = (v: unknown) => {
    params.push(v)
    return `$${i++}`
  }
  const code = isCodeLike(q)
  const words = searchWords(q)
  const parts: string[] = []
  const byName = opts.field !== 'sku'
  const bySku = opts.field !== 'name'

  if (bySku) {
    const skuLike = bind(`%${escapeLike(q)}%`)
    parts.push(`${skuCol} ILIKE ${skuLike}`)
    // A product row also matches the SKU of one of its variants or sub-variants (`variantSkusOf` = its id column).
    if (opts.variantSkusOf)
      parts.push(`EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = ${opts.variantSkusOf} AND (sv.sku ILIKE ${skuLike}
        OR EXISTS (SELECT 1 FROM product_sub_variants ss WHERE ss.variant_id = sv.id AND ss.sku ILIKE ${skuLike})))`)
    // Separators ignored: "tvs shcs 12.9 m16" finds TVS-SHCS-12.9-M16-….
    const nq = normalizeCode(q)
    if (nq.length >= 4 && /\d/.test(nq) && nq !== q.toLowerCase())
      parts.push(`regexp_replace(lower(${skuCol}), '[^a-z0-9]', '', 'g') LIKE ${bind(`%${nq}%`)}`)
  }

  if (byName) {
    // Full-text prefix search (index-backed); stop words drop out of the AND.
    if (tsq) parts.push(`${vectorCol} @@ to_tsquery('english', ${bind(tsq)})`)
    parts.push(`${nameCol} ILIKE ${bind(`%${escapeLike(q)}%`)}`)
    // Every word has to show up: in the name or SKU, as a stemmed name-word prefix, or as a near-miss of a name word.
    // A code-like single token skips this; it is matched as a whole above.
    if (words.length > 1 || (words.length === 1 && !code)) {
      const each = words.map(w => {
        const alts = [`${nameCol} ILIKE ${bind(`%${escapeLike(w)}%`)}`]
        const wt = w.length > 3 ? tsQuery(w) : ''
        if (wt) alts.push(`${vectorCol} @@ to_tsquery('english', ${bind(wt)})`)
        if (bySku) alts.push(`${skuCol} ILIKE ${bind(`%${escapeLike(w)}%`)}`)
        if (w.length >= 4 && !/\d/.test(w)) alts.push(`word_similarity(${bind(w)}::text, ${nameCol}) > ${WORD_SIM_THRESHOLD}`)
        return `(${alts.join(' OR ')})`
      })
      parts.push(`(${each.join(' AND ')})`)
    }
    if (words.length > 1 && !code) parts.push(`similarity(${nameCol}, ${bind(q)}::text) > ${PHRASE_SIM_THRESHOLD}`)
    if (opts.idCol) {
      const translated = translationMatchClause('product', TRANSLATED_SEARCH_FIELDS, opts.idCol, q, i)
      if (translated) {
        parts.push(translated.clause)
        params.push(...translated.params)
        i = translated.nextIdx
      }
      const terms = termMatchClause(opts.idCol, q, i)
      if (terms) {
        parts.push(terms.clause)
        params.push(...terms.params)
        i = terms.nextIdx
      }
    }
  }

  return { clause: `(${parts.join(' OR ')})`, params, nextIdx: i }
}

/**
 * Relevance, lower = better. With `skuCol`, an exact SKU beats a SKU prefix beats a SKU substring, and all of them
 * beat any name match; shorter SKUs lead within a tier. Then: exact or leading name, stemmed match, the share of
 * query words that start a name word, substring, and the continuous FTS / trigram scores for ties.
 */
export function buildProductSearchRank(
  raw: string,
  nameCol: string,
  vectorCol: string,
  startIdx: number,
  skuCol?: string
): { rank: string; params: unknown[]; nextIdx: number } {
  const q = raw.trim()
  if (!q) return { rank: '0', params: [], nextIdx: startIdx }

  const tsq = tsQuery(q)
  const words = searchWords(q)
  const params: unknown[] = []
  let i = startIdx
  const bind = (v: unknown) => {
    params.push(v)
    return `$${i++}`
  }

  let skuTier = '0'
  if (skuCol) {
    const exact = bind(q.toLowerCase())
    const prefix = bind(`${escapeLike(q)}%`)
    const sub = bind(`%${escapeLike(q)}%`)
    skuTier = `(CASE WHEN lower(${skuCol}) = ${exact} THEN -40
      WHEN ${skuCol} ILIKE ${prefix} THEN -30 + length(${skuCol}) / 1000.0
      WHEN ${skuCol} ILIKE ${sub} THEN -20 + length(${skuCol}) / 1000.0
      ELSE 0 END)`
  }

  const nameExact = bind(q.toLowerCase())
  const namePrefix = bind(`${escapeLike(q)}%`)
  // plainto_tsquery stems both sides: "lightning" matches "…Lightning…" (lexeme lightn) but not "…Light…".
  const stem = bind(q)
  // \m = start of a word. The share of words that miss, so a name with every word outranks one with a single word.
  const wordExprs = words.map(w => `CASE WHEN ${nameCol} ~* ${bind(`\\m${escapeRegex(w)}`)} THEN 0 ELSE 1 END`)
  const wordTier = wordExprs.length ? `(${wordExprs.join(' + ')})::numeric * 2 / ${wordExprs.length}` : '2'
  const sub = bind(`%${escapeLike(q)}%`)
  const ts = bind(tsq || "''")
  const sim = bind(q)

  const rank = `(
    ${skuTier}
    + CASE WHEN lower(${nameCol}) = ${nameExact} THEN -10 WHEN ${nameCol} ILIKE ${namePrefix} THEN -6 ELSE 0 END
    + CASE WHEN ${vectorCol} @@ plainto_tsquery('english', ${stem}) THEN 0 ELSE 4 END
    + ${wordTier}
    + CASE WHEN ${nameCol} ILIKE ${sub} THEN 0 ELSE 1 END
    - ts_rank_cd(${vectorCol}, to_tsquery('english', ${ts}))
    - word_similarity(${sim}::text, ${nameCol})
  )`
  return { rank, params, nextIdx: i }
}

export function buildSearchRank(raw: string, primaryColumn: string): string {
  const escaped = raw.trim().replace(/'/g, "''")
  // Lower = better. Exact prefix/substring rank first; then subtract the best
  // per-column word_similarity so fuzzy matches still order by relevance.
  return `(CASE
    WHEN ${primaryColumn} ILIKE '${escaped}%' THEN 0
    WHEN ${primaryColumn} ILIKE '%${escaped}%' THEN 1
    ELSE 2
  END - word_similarity('${escaped}', COALESCE(${primaryColumn},'')))`
}
