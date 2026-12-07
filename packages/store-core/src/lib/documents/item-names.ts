// Line names in a document's language, as document-service does them: the store's translation of exactly the name
// kept on the line, matched on its source hash, so a product renamed since shows only the name it was sold under.
import { queryMany } from '@/lib/shared/db'
import { sourceHash } from '@/lib/i18n/content/source'

export type NameTranslations = ReadonlyMap<string, string>

/** name → its translation in `locale`, for the names the store has one for. Never throws. */
export async function nameTranslations(names: readonly (string | null | undefined)[], locale: string): Promise<NameTranslations> {
  const out = new Map<string, string>()
  if (locale === 'en') return out
  const byHash = new Map<string, string>()
  for (const n of names) if (typeof n === 'string' && n.trim()) byHash.set(sourceHash(n), n)
  if (!byHash.size) return out
  try {
    const rows = await queryMany<{ source_hash: string; text: string | null }>(
      `SELECT DISTINCT ON (source_hash) source_hash, text FROM content_translations
        WHERE entity = 'product' AND field = 'name' AND locale = $1 AND status IN ('ready', 'stale')
          AND text IS NOT NULL AND source_hash = ANY($2::text[])
        ORDER BY source_hash, (origin = 'human') DESC, translated_at DESC NULLS LAST`,
      [locale, [...byHash.keys()]]
    )
    for (const r of rows) {
      const name = byHash.get(r.source_hash)
      const text = r.text?.trim()
      if (name && text && text !== name.trim()) out.set(name, text)
    }
  } catch {}
  return out
}

/** The line's label with the translation of `name` on a second line: the record keeps the words it was sold under. */
export function withLocalName(label: string, name: string | null | undefined, names: NameTranslations): string {
  const local = name ? names.get(name) : undefined
  return local ? `${label}\n${local}` : label
}
