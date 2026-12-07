import { prefixTsQuery as tsQuery, type SearchClause } from '@jeffi/list-filters'
import { hasNonAsciiWord, translationMatchClause } from '@/lib/i18n/content/search'
import { termMatchClause } from '@/lib/i18n/content/entities/catalog'

export type { SearchClause }
// Shared with document-service; the substring part escapes LIKE wildcards.
export { buildSearchClause, buildVectorSearchClause } from '@jeffi/list-filters'

// Minimum pg_trgm word_similarity for a query word to be considered a fuzzy
// match against the best-matching run of words in a column. Calibrated against
// the live catalogue: genuine typos ("screwdrivr"→Screwdriver, "grindr"→Grinder)
// score 0.7-0.82, while unrelated terms stay well below. word_similarity (unlike
// plain similarity) compares a short query word to the closest substring of a
// long product name, so it tolerates typos that whole-string similarity misses.
const WORD_SIM_THRESHOLD = 0.5

const TRANSLATED_SEARCH_FIELDS = ['name', 'short_description']

const escapeLike = (s: string) => s.replace(/[\\%_]/g, c => `\\${c}`)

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
  opts: { idCol?: string } = {}
): SearchClause {
  const q = raw.trim()
  if (!q) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const tsq = tsQuery(q)
  // The English path keeps ASCII words only; a query in an Indian script searches by substring and translations.
  const nonAscii = hasNonAsciiWord(q)
  if (!tsq && !nonAscii) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const params: unknown[] = []
  let i = startIdx
  const parts: string[] = []

  // Full-text prefix search (fast, index-backed).
  if (tsq) {
    parts.push(`${vectorCol} @@ to_tsquery('english', $${i})`)
    params.push(tsq)
    i++
  }
  if (nonAscii) {
    parts.push(`${nameCol} ILIKE $${i}`)
    params.push(`%${escapeLike(q)}%`)
    i++
  }
  // Whole-query fuzzy fallback.
  parts.push(`similarity(${nameCol}, $${i}::text) > 0.12`)
  params.push(q)
  i++
  // SKU prefix.
  parts.push(`${skuCol} ILIKE $${i}`)
  params.push(`${q}%`)
  i++
  // Per-word fuzzy match — tolerates a typo in any single word (e.g. "screwdrivr").
  for (const w of searchWords(q)) {
    parts.push(`word_similarity($${i}::text, ${nameCol}) > ${WORD_SIM_THRESHOLD}`)
    params.push(w)
    i++
  }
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

  return { clause: `(${parts.join(' OR ')})`, params, nextIdx: i }
}

export function buildProductSearchRank(
  raw: string,
  nameCol: string,
  vectorCol: string,
  startIdx: number
): { rank: string; params: unknown[]; nextIdx: number } {
  const q = raw.trim()
  if (!q) return { rank: '0', params: [], nextIdx: startIdx }

  const tsq = tsQuery(q)
  const words = searchWords(q)
  const params: unknown[] = []
  let i = startIdx

  // Tier A — STEMMED lexeme match (best). `plainto_tsquery` stems BOTH sides with the
  // English dictionary, so a query word that stems to a lexeme the name actually has
  // wins decisively: "lightning" → matches "…Lightning…" (lexeme `lightn`) but NOT
  // "…Light…" (lexeme `light`). This is the reliable discriminator between "lightning"
  // and generic "light" products (the prefix `:*` query can't tell them apart because
  // the stemmer collapses "lightning"→"lightn", which "lightin" doesn't prefix).
  const stemIdx = i
  params.push(q)
  i++

  // Tier B — per-word WORD-BOUNDARY prefix on the raw name (catches partial words that
  // literally prefix a name word, e.g. "arre" → "Arrester", before the stemmer runs).
  const wordTierExprs: string[] = []
  for (const w of words) {
    params.push(`\\m${w}`) // \m = start-of-word boundary; ~* = case-insensitive regex
    wordTierExprs.push(`CASE WHEN ${nameCol} ~* $${i} THEN 0 ELSE 1 END`)
    i++
  }
  const wordTier = wordTierExprs.length ? `LEAST(${wordTierExprs.join(', ')})` : '1'

  // Tier C/D — whole-query substring + prefix FTS rank + trigram word similarity, as
  // finer discriminators so fuzzy/partial hits still order sensibly among ties.
  const subIdx = i
  params.push(`%${q}%`)
  i++
  const tsIdx = i
  params.push(tsq || "''")
  i++
  const simIdx = i
  params.push(q)
  i++

  // Lower = better. A stemmed-lexeme match dominates (weight 4); then word-prefix;
  // then substring; then the continuous FTS/trigram scores break remaining ties.
  const rank = `(
    CASE WHEN ${vectorCol} @@ plainto_tsquery('english', $${stemIdx}) THEN 0 ELSE 4 END
    + ${wordTier}
    + CASE WHEN ${nameCol} ILIKE $${subIdx} THEN 0 ELSE 1 END
    - ts_rank_cd(${vectorCol}, to_tsquery('english', $${tsIdx}))
    - word_similarity($${simIdx}::text, ${nameCol})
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
