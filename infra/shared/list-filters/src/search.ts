import { escapeLike } from './client'

export interface SearchClause {
  clause: string
  params: unknown[]
  nextIdx: number
}

/** Prefix tsquery of the query's words (`bolt:* & m8:*`); empty when nothing word-like is left. */
export function prefixTsQuery(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map(w => w.replace(/[^\w]/g, ''))
    .filter(Boolean)
    .map(w => `${w}:*`)
    .join(' & ')
}

// Whole-query trigram similarity for a typo in a name. 0.12 let in a large share of rows for any short query.
const PHRASE_SIM_THRESHOLD = 0.3

/** One token with a digit ("INV-2024-0012", "98765"): matched as a code, never fuzzily. */
export const isCodeLike = (raw: string) => !/\s/.test(raw.trim()) && /\d/.test(raw)

/**
 * Full-text prefix match on `vectorCol`, trigram similarity on `trgmCols` (not for a code-like query),
 * substring on `exactCols` (escaped).
 */
export function buildVectorSearchClause(
  raw: string,
  vectorCol: string,
  trgmCols: string[],
  exactCols: string[],
  startIdx: number,
  ftsConfig: 'english' | 'simple' = 'simple'
): SearchClause {
  const q = raw.trim()
  if (!q) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const params: unknown[] = []
  let i = startIdx
  const parts: string[] = []

  const tsq = prefixTsQuery(q)
  if (tsq) {
    parts.push(`${vectorCol} @@ to_tsquery('${ftsConfig}', $${i})`)
    params.push(tsq)
    i++
  }

  if (!isCodeLike(q)) {
    for (const col of trgmCols) {
      parts.push(`similarity(${col}, $${i}::text) > ${PHRASE_SIM_THRESHOLD}`)
      params.push(q)
      i++
    }
  }

  for (const col of exactCols) {
    parts.push(`${col} ILIKE $${i}`)
    params.push(`%${escapeLike(q)}%`)
    i++
  }

  const clause = parts.length ? `(${parts.join(' OR ')})` : 'TRUE'
  return { clause, params, nextIdx: i }
}

// Minimum pg_trgm word_similarity for a query word to fuzzily match the closest run of words in a column.
const WORD_SIM_THRESHOLD = 0.5

const isWordChar = (c: string) => /\w/.test(c)
// Linear trim of leading/trailing non-word characters (a regex for the tail backtracks).
function trimNonWord(w: string): string {
  let s = 0
  let e = w.length
  while (s < e && !isWordChar(w[s])) s++
  while (e > s && !isWordChar(w[e - 1])) e--
  return w.slice(s, e)
}

/**
 * Every word has to match: as an escaped substring of any of `columns`, or, for a word of 4+ letters without
 * digits, as a near-miss of a word in one of them (typos). Words may sit in different columns ("ravi 98765").
 */
export function buildSearchClause(raw: string, columns: string[], startIdx: number = 1): SearchClause {
  const words = raw
    .trim()
    .split(/\s+/)
    .map(trimNonWord)
    .filter(Boolean)
  if (words.length === 0) return { clause: 'TRUE', params: [], nextIdx: startIdx }

  const params: unknown[] = []
  let idx = startIdx
  const wordClauses = words.map(word => {
    params.push(`%${escapeLike(word)}%`)
    const li = idx++
    const alts = columns.map(col => `${col} ILIKE $${li}`)
    if (word.length >= 4 && !/\d/.test(word)) {
      params.push(word)
      const wi = idx++
      for (const col of columns) alts.push(`word_similarity($${wi}::text, COALESCE(${col},'')) > ${WORD_SIM_THRESHOLD}`)
    }
    return `(${alts.join(' OR ')})`
  })
  return { clause: `(${wordClauses.join(' AND ')})`, params, nextIdx: idx }
}
