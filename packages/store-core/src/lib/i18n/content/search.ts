// Search in any of the store's languages: an entity matches when one of its translated fields does.
import type { ContentEntityName } from './registry'

// Letters, combining marks (the vowel signs of Indian scripts) and digits.
const NON_WORD = /[^\p{L}\p{M}\p{N}]/gu

export function unicodeWords(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .map(w => w.replace(NON_WORD, ''))
    .filter(Boolean)
}

/** Prefix tsquery over any script, for the 'simple' configuration. Empty when the query has no words. */
export function unicodePrefixTsQuery(raw: string): string {
  return unicodeWords(raw)
    .map(w => `${w.toLowerCase()}:*`)
    .join(' & ')
}

/** True when the query has a word that is not plain ASCII (the English full-text path drops those). */
export function hasNonAsciiWord(raw: string): boolean {
  return unicodeWords(raw).some(w => /[^\x00-\x7f]/.test(w))
}

export type TranslationClause = { clause: string; params: unknown[]; nextIdx: number }

/**
 * `${idCol}` (an expression giving the entity id as text) is one whose translated `fields` match the query in any
 * language. Uses idx_content_translations_search, so the to_tsvector expression must stay as the index has it.
 */
export function translationMatchClause(
  entity: ContentEntityName,
  fields: readonly string[],
  idCol: string,
  raw: string,
  startIdx: number
): TranslationClause | null {
  const tsq = unicodePrefixTsQuery(raw)
  if (!tsq || !fields.length) return null
  const i = startIdx
  return {
    clause: `${idCol} IN (SELECT ct.entity_id FROM content_translations ct
      WHERE ct.entity = $${i} AND ct.field = ANY($${i + 1}::text[]) AND ct.status IN ('ready', 'stale')
        AND to_tsvector('simple'::regconfig, COALESCE(ct.text, ''::text)) @@ to_tsquery('simple', $${i + 2}))`,
    params: [entity, [...fields], tsq],
    nextIdx: i + 3,
  }
}
