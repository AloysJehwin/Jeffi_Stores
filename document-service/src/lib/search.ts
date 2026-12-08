import { prefixTsQuery as tsQuery, isCodeLike, type SearchClause } from '@jeffi/list-filters'

export type { SearchClause }
// Shared with the controller; the substring part escapes LIKE wildcards.
export { buildSearchClause, buildVectorSearchClause } from '@jeffi/list-filters'

// Same rules as store-core's lib/catalog/search.ts, without the translation matches.

// pg_trgm word_similarity a query word needs to count as a typo of a name word ("screwdrivr"→Screwdriver ≈ 0.8).
const WORD_SIM_THRESHOLD = 0.5
// Whole-query trigram similarity, for a typo the per-word match misses.
const PHRASE_SIM_THRESHOLD = 0.3

const escapeLike = (s: string) => s.replace(/[\\%_]/g, c => `\\${c}`)
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const normalizeCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

// One token with a digit ("TVS-SHCS-12.9-M16-16-50", "M16") is matched as a code, never fuzzily against names.
export { isCodeLike }

function searchWords(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .map(w => w.replace(/^[^\w]+|[^\w]+$/g, ''))
    .filter(Boolean)
}

export function buildProductSearchClause(
  raw: string,
  nameCol: string,
  skuCol: string,
  vectorCol: string,
  startIdx: number
): SearchClause {
  const q = raw.trim()
  if (!q) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const tsq = tsQuery(q)
  if (!tsq) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const params: unknown[] = []
  let i = startIdx
  const bind = (v: unknown) => {
    params.push(v)
    return `$${i++}`
  }
  const code = isCodeLike(q)
  const words = searchWords(q)
  const parts: string[] = [`${skuCol} ILIKE ${bind(`%${escapeLike(q)}%`)}`]

  const nq = normalizeCode(q)
  if (nq.length >= 4 && /\d/.test(nq) && nq !== q.toLowerCase())
    parts.push(`regexp_replace(lower(${skuCol}), '[^a-z0-9]', '', 'g') LIKE ${bind(`%${nq}%`)}`)

  parts.push(`${vectorCol} @@ to_tsquery('english', ${bind(tsq)})`)
  parts.push(`${nameCol} ILIKE ${bind(`%${escapeLike(q)}%`)}`)
  // Every word has to show up: in the name or SKU, as a stemmed name-word prefix, or as a near-miss of a name word.
  if (words.length > 1 || (words.length === 1 && !code)) {
    const each = words.map(w => {
      const alts = [`${nameCol} ILIKE ${bind(`%${escapeLike(w)}%`)}`, `${skuCol} ILIKE ${bind(`%${escapeLike(w)}%`)}`]
      const wt = w.length > 3 ? tsQuery(w) : ''
      if (wt) alts.push(`${vectorCol} @@ to_tsquery('english', ${bind(wt)})`)
      if (w.length >= 4 && !/\d/.test(w)) alts.push(`word_similarity(${bind(w)}::text, ${nameCol}) > ${WORD_SIM_THRESHOLD}`)
      return `(${alts.join(' OR ')})`
    })
    parts.push(`(${each.join(' AND ')})`)
  }
  if (words.length > 1 && !code) parts.push(`similarity(${nameCol}, ${bind(q)}::text) > ${PHRASE_SIM_THRESHOLD}`)

  return { clause: `(${parts.join(' OR ')})`, params, nextIdx: i }
}

/** Relevance, lower = better; with `skuCol` an exact SKU, then a SKU prefix, then a SKU substring beat any name match. */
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
  // plainto_tsquery stems both sides: "lightning" matches "…Lightning…" but not "…Light…".
  const stem = bind(q)
  // \m = start of a word; the share of words that miss.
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
